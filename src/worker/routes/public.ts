import { Hono } from "hono";
import { NIGERIAN_BANKS_FALLBACK } from "../../shared/banks";
import { sanitizeReferralCode, shortCity, shortName } from "../../shared/format";
import { type TierId } from "../../shared/tiers";
import { getNextWednesdayWat, getWatWeekKey } from "../../shared/schedule";
import { getNigerianBanksFromDb } from "../lib/banks";
import { getSystemConfig } from "../lib/config";
import { type AppEnv, getPublicBaseUrl, isKorapayPayoutLive, logError } from "../lib/env";
import { getElderSlotsUsed } from "../lib/ledger";

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/config", async (c) => {
  const config = await getSystemConfig(c.env.DB);
  return c.json({
    metaTracking: {
      pixelEnabled: config.metaTracking.pixelEnabled,
      pixelId: config.metaTracking.pixelId,
      domainVerification: config.metaTracking.domainVerification,
      iabBreakoutEnabled: config.metaTracking.iabBreakoutEnabled,
    },
    publicBaseUrl: getPublicBaseUrl(c.env, c.req.url),
  });
});

publicRoutes.get("/overview", async (c) => {
  if (!c.get("member")) {
    return c.json({ error: "Please sign in first." }, 401);
  }
  const db = c.env.DB;
  const now = new Date();
  const weekKey = getWatWeekKey(now);
  const nextWednesdayDate = getNextWednesdayWat(now);
  const sevenDaysAgoIso = new Date(now.getTime() - 7 * 86400000).toISOString();

  const [cfg, elderUsed, activeMembersRow, totalStakesRow, paidBatchesRows, proofRow] =
    await Promise.all([
      getSystemConfig(db),
      getElderSlotsUsed(db),
      db.prepare(`SELECT COUNT(*) AS cnt FROM members WHERE status = 'active'`).first<{ cnt: number }>(),
      db
        .prepare(`SELECT COALESCE(SUM(capital_stake_ngn), 0) AS total FROM members WHERE status = 'active'`)
        .first<{ total: number }>(),
      db
        .prepare(
          `SELECT p.id, p.amount_ngn, p.paid_at, m.full_name, m.city_state, m.tier
           FROM payout_requests p
           JOIN members m ON m.id = p.member_id
           WHERE p.status = 'paid'
           ORDER BY p.paid_at DESC
           LIMIT 10`,
        )
        .all<{
          id: string;
          amount_ngn: number;
          paid_at: string;
          full_name: string;
          city_state: string;
          tier: TierId;
        }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_ngn), 0) AS total_paid, COUNT(DISTINCT member_id) AS members_paid
           FROM payout_requests
           WHERE status = 'paid' AND paid_at >= ?`,
        )
        .bind(sevenDaysAgoIso)
        .first<{ total_paid: number; members_paid: number }>(),
    ]);

  return c.json({
    weeklyProof: {
      weekKey,
      totalPaidNgn: Number(proofRow?.total_paid ?? 0),
      membersPaidCount: Number(proofRow?.members_paid ?? 0),
      nextWednesdayDate,
    },
    elderSlots: {
      used: elderUsed,
      max: cfg.rules.elderMaxSlots,
      remaining: Math.max(0, cfg.rules.elderMaxSlots - elderUsed),
    },
    totals: {
      activeMembers: Number(activeMembersRow?.cnt ?? 0),
      totalStakesNgn: Number(totalStakesRow?.total ?? 0),
      totalDrawPrizesPaidNgn: 0,
    },
    recentPaidBatches: (paidBatchesRows.results ?? []).map((r) => ({
      id: r.id,
      displayName: shortName(r.full_name),
      city: shortCity(r.city_state),
      tier: r.tier,
      amountNgn: r.amount_ngn,
      paidAt: r.paid_at,
    })),
    latestWeeklyWinners: [],
    korapayPayoutLive: isKorapayPayoutLive(c.env),
  });
});

publicRoutes.get("/directory", async (c) => {
  const db = c.env.DB;
  const circle = c.req.query("circle")?.trim();
  const q = c.req.query("q")?.trim();
  const nowIso = new Date().toISOString();

  let sql = `
    SELECT id, full_name, city_state, circle_type, circle_name,
           business_name, business_category, tier, referral_code, directory_boost_until, activated_at
    FROM members
    WHERE status = 'active' AND directory_listed = 1
  `;
  const params: unknown[] = [];

  if (circle && ["church", "market", "retiree", "trade", "community"].includes(circle)) {
    sql += ` AND circle_type = ?`;
    params.push(circle);
  }
  if (q && q.length > 0) {
    const escaped = q.slice(0, 80).replace(/[\\%_]/g, "\\$&");
    const like = `%${escaped}%`;
    sql += ` AND (full_name LIKE ? ESCAPE '\\' OR city_state LIKE ? ESCAPE '\\' OR business_name LIKE ? ESCAPE '\\' OR circle_name LIKE ? ESCAPE '\\' OR business_category LIKE ? ESCAPE '\\')`;
    params.push(like, like, like, like, like);
  }

  sql += `
    ORDER BY
      CASE WHEN directory_boost_until IS NOT NULL AND directory_boost_until > ? THEN 0 ELSE 1 END,
      CASE tier WHEN 'elder' THEN 0 WHEN 'agent' THEN 1 ELSE 2 END,
      activated_at ASC
    LIMIT 100
  `;
  params.push(nowIso);

  const res = await db.prepare(sql).bind(...params).all();
  return c.json({ members: res.results ?? [] });
});

const REFERRAL_MISS_MAX_PER_WINDOW = 30;
const REFERRAL_MISS_WINDOW_MS = 15 * 60 * 1000;

publicRoutes.get("/referral/:code", async (c) => {
  const clientIp = c.req.header("CF-Connecting-IP")?.trim();
  const now = new Date();
  const bucket = Math.floor(now.getTime() / REFERRAL_MISS_WINDOW_MS);
  const rateKey = clientIp ? `ref_miss:${clientIp.slice(0, 64)}:${bucket}` : null;

  // Fixed-window read-only check before lookup (zero D1 writes on valid invite clicks; immune to CGNAT sliding lockouts)
  if (rateKey) {
    const attempt = await c.env.DB.prepare(
      `SELECT failed_count FROM login_attempts WHERE phone_e164 = ?`,
    )
      .bind(rateKey)
      .first<{ failed_count: number }>();
    if (attempt && Number(attempt.failed_count) >= REFERRAL_MISS_MAX_PER_WINDOW) {
      return c.json({ error: "Too many code lookups. Please wait a few minutes and try again." }, 429);
    }
  }

  const recordMiss = async () => {
    if (!rateKey) return;
    const nowIso = now.toISOString();
    const lockedUntil = new Date((bucket + 1) * REFERRAL_MISS_WINDOW_MS).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO login_attempts (phone_e164, failed_count, locked_until, updated_at)
       VALUES (?, 1, ?, ?)
       ON CONFLICT(phone_e164) DO UPDATE SET failed_count = login_attempts.failed_count + 1, updated_at = excluded.updated_at`,
    )
      .bind(rateKey, lockedUntil, nowIso)
      .run();
  };

  const code = sanitizeReferralCode(c.req.param("code"));
  if (code.length < 3) {
    await recordMiss();
    return c.json({ error: "Referral code not found or not yet active." }, 404);
  }

  const referrer = await c.env.DB.prepare(
    `SELECT full_name, city_state, referral_code
     FROM members
     WHERE referral_code = ? COLLATE NOCASE AND status = 'active'`,
  )
    .bind(code)
    .first<{
      full_name: string;
      city_state: string;
      referral_code: string;
    }>();

  if (!referrer) {
    await recordMiss();
    return c.json({ error: "Referral code not found or not yet active." }, 404);
  }

  // Privacy-hardened response: shortened name + city only (never leaks full legal name, tier, or circle group)
  return c.json({
    referralCode: referrer.referral_code,
    displayName: shortName(referrer.full_name),
    city: shortCity(referrer.city_state),
  });
});

publicRoutes.get("/banks", async (c) => {
  try {
    const banks = await getNigerianBanksFromDb(c.env.DB, c.env);
    return c.json({ banks });
  } catch (err) {
    logError("public_banks_route_fallback", err);
    return c.json({ banks: NIGERIAN_BANKS_FALLBACK });
  }
});
