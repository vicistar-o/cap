import { Hono } from "hono";
import { z } from "zod";
import { formatValidationError, sanitizeUserErrorMessage } from "../../shared/errors";
import { isLikelySameAccountHolder, normalizeAccountName, shortCity, shortName } from "../../shared/format";
import { normalizeNigerianPhone } from "../../shared/phone";
import { maskAccountLast4 } from "../../shared/telemetry";
import { getNextWednesdayWat, getWatDateString, getWatWeekKey } from "../../shared/schedule";
import { getNigerianBankNameByCode } from "../lib/banks";
import { getSystemConfig } from "../lib/config";
import { type AppEnv, getPublicBaseUrl, logError, logInfo } from "../lib/env";
import { KorapayClient } from "../lib/korapay";
import { ingestMemberTelemetryBatch, recordServerTelemetryEvent, telemetryBatchSchema } from "../lib/telemetry";
import {
  createGrowthLock,
  createPayoutRequest,
  getElderSlotsUsed,
  getGrowthLockEligibility,
  getMemberById,
  recordDailyContribution,
  redeemCredits,
} from "../lib/ledger";
import { safeJsonBody } from "../middleware/security";
import { requireAuth } from "./auth";

export const memberRoutes = new Hono<AppEnv>();
memberRoutes.use("*", requireAuth);

memberRoutes.get("/config", async (c) => {
  const config = await getSystemConfig(c.env.DB);
  return c.json({
    ...config,
    publicBaseUrl: getPublicBaseUrl(c.env, c.req.url),
  });
});

memberRoutes.get("/dashboard", async (c) => {
  const member = c.get("member")!;
  const db = c.env.DB;
  const now = new Date();
  const todayWat = getWatDateString(now);
  const weekKeyWat = getWatWeekKey(now);
  const nextWednesdayWat = getNextWednesdayWat(now);

  // Fast path for unpaid members — only load config & elder slots instead of 10 active-member ledger queries
  if (member.status === "pending_payment") {
    const [cfg, elderUsed] = await Promise.all([getSystemConfig(db), getElderSlotsUsed(db)]);
    return c.json({
      member,
      elderSlotsRemaining: Math.max(0, cfg.rules.elderMaxSlots - elderUsed),
      todayWat,
      weekKeyWat,
      nextWednesdayWat,
      contributions: {
        usedToday: 0,
        baseSlotsToday: cfg.tiers[member.tier].dailySlots,
        boostSlotsToday: 0,
        totalSlotsToday: cfg.tiers[member.tier].dailySlots,
        actionsToday: [],
        thisWeekCount: 0,
        weeklyDrawEligible: false,
        extraDrawTicketsThisWeek: 0,
      },
      referrals: {
        verifiedCount: 0,
        selfReferralCount: 0,
        pendingActivityBonusCount: 0,
        recoveryTarget: cfg.tiers[member.tier].recoveryReferrals,
        totalInstantCashEarnedNgn: 0,
        totalInstantCreditsEarnedNgn: 0,
        totalActivityCreditsEarnedNgn: 0,
        totalTeamDripCreditsNgn: 0,
      },
      drawWinsCount: 0,
      growthLockEligibility: {
        eligible: false,
        reason: "Activate your membership first.",
      },
    });
  }

  const [
    cfg,
    elderUsed,
    actionsTodayRes,
    boostRow,
    weekContribRow,
    refStatsRow,
    selfRefRow,
    instantCashRow,
    instantCreditsRow,
    activityCreditsRow,
    teamDripRow,
    growthLockElig,
  ] = await Promise.all([
    getSystemConfig(db),
    getElderSlotsUsed(db),
    db
      .prepare(
        `SELECT id, action_type, credits_earned_ngn, note, created_at
         FROM daily_contributions
         WHERE member_id = ? AND wat_date = ?
         ORDER BY created_at DESC`,
      )
      .bind(member.id, todayWat)
      .all(),
    db
      .prepare(`SELECT COALESCE(SUM(extra_slots), 0) AS extra FROM daily_slot_boosts WHERE member_id = ? AND wat_date = ?`)
      .bind(member.id, todayWat)
      .first<{ extra: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM daily_contributions WHERE member_id = ? AND wat_week = ?`)
      .bind(member.id, weekKeyWat)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM referrals r
         JOIN members rm ON rm.id = r.referred_id
         WHERE r.referrer_id = ? AND r.is_self_referral = 0 AND rm.status = 'active'`,
      )
      .bind(member.id)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM referrals WHERE referrer_id = ? AND is_self_referral = 1`)
      .bind(member.id)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total FROM cash_ledger WHERE member_id = ? AND entry_type = 'referral_instant'`,
      )
      .bind(member.id)
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total FROM credit_ledger WHERE member_id = ? AND entry_type = 'referral_instant_self_guard'`,
      )
      .bind(member.id)
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total FROM credit_ledger WHERE member_id = ? AND entry_type = 'referral_activity_bonus'`,
      )
      .bind(member.id)
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total FROM credit_ledger WHERE member_id = ? AND entry_type = 'team_drip'`,
      )
      .bind(member.id)
      .first<{ total: number }>(),
    getGrowthLockEligibility(db, member),
  ]);

  const actionsToday = actionsTodayRes.results ?? [];
  const baseSlotsToday = cfg.tiers[member.tier].dailySlots;
  const boostSlotsToday = Number(boostRow?.extra ?? 0);
  const thisWeekCount = Number(weekContribRow?.cnt ?? 0);

  return c.json({
    member,
    elderSlotsRemaining: Math.max(0, cfg.rules.elderMaxSlots - elderUsed),
    todayWat,
    weekKeyWat,
    nextWednesdayWat,
    contributions: {
      usedToday: actionsToday.length,
      baseSlotsToday,
      boostSlotsToday,
      totalSlotsToday: baseSlotsToday + boostSlotsToday,
      actionsToday,
      thisWeekCount,
      weeklyDrawEligible: false,
      extraDrawTicketsThisWeek: 0,
    },
    referrals: {
      verifiedCount: Number(refStatsRow?.cnt ?? 0),
      selfReferralCount: Number(selfRefRow?.cnt ?? 0),
      pendingActivityBonusCount: 0,
      recoveryTarget: cfg.tiers[member.tier].recoveryReferrals,
      totalInstantCashEarnedNgn: Number(instantCashRow?.total ?? 0),
      totalInstantCreditsEarnedNgn: Number(instantCreditsRow?.total ?? 0),
      totalActivityCreditsEarnedNgn: Number(activityCreditsRow?.total ?? 0),
      totalTeamDripCreditsNgn: Number(teamDripRow?.total ?? 0),
    },
    drawWinsCount: 0,
    growthLockEligibility: {
      eligible: growthLockElig.eligible,
      reason: growthLockElig.reason,
    },
  });
});

memberRoutes.post("/contributions", async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      actionType: z.enum(["checkin", "share", "refer_action"]),
      note: z.string().trim().max(200).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Please select a valid daily contribution action." }, 400);
  }
  const result = await recordDailyContribution(c.env.DB, member, parsed.data.actionType, parsed.data.note);
  return c.json({ ok: true, result });
});

memberRoutes.post("/credits/redeem", async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  const parsed = z.object({ itemType: z.enum(["slot_boost", "directory_boost"]) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Select a valid credit store item." }, 400);
  }
  const result = await redeemCredits(c.env.DB, member, parsed.data.itemType);
  return c.json({ ok: true, result });
});

/** Single aggregated LEFT JOIN query with distinct-day activity count, totals, and privacy-masked Level 2 */
memberRoutes.get("/circle", async (c) => {
  const member = c.get("member")!;
  const db = c.env.DB;

  const [level1Res, level1TotalRow, level2Res, level2TotalRow, teamDripRes, teamDripTotalRow] = await Promise.all([
    db
      .prepare(
        `SELECT r.referred_id AS id, m.full_name, m.member_code, m.tier, m.status, m.city_state,
                r.is_self_referral, r.self_referral_reason,
                r.instant_amount_ngn, r.instant_paid_as,
                r.activity_bonus_ngn, r.activity_bonus_status, r.activity_window_ends_at,
                COALESCE(r.activity_min_contributions, 3) AS activity_min_contributions,
                r.created_at,
                COUNT(DISTINCT dc.wat_date) AS contributions_in_window
         FROM referrals r
         JOIN members m ON m.id = r.referred_id
         LEFT JOIN daily_contributions dc
           ON dc.member_id = r.referred_id
           AND dc.created_at >= r.created_at
           AND dc.created_at <= r.activity_window_ends_at
         WHERE r.referrer_id = ?
         GROUP BY r.id
         ORDER BY r.created_at DESC
         LIMIT 100`,
      )
      .bind(member.id)
      .all(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM referrals WHERE referrer_id = ?`)
      .bind(member.id)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT m2.id, m2.full_name, m2.tier, m2.status, m2.city_state,
                m1.full_name AS upline_name, r2.created_at
         FROM referrals r1
         JOIN members m1 ON m1.id = r1.referred_id
         JOIN referrals r2 ON r2.referrer_id = r1.referred_id
         JOIN members m2 ON m2.id = r2.referred_id
         WHERE r1.referrer_id = ?
           AND r1.is_self_referral = 0
           AND r2.is_self_referral = 0
         ORDER BY r2.created_at DESC
         LIMIT 100`,
      )
      .bind(member.id)
      .all<{
        id: string;
        full_name: string;
        tier: string;
        status: string;
        city_state: string;
        upline_name: string;
        created_at: string;
      }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM referrals r1
         JOIN referrals r2 ON r2.referrer_id = r1.referred_id
         WHERE r1.referrer_id = ?
           AND r1.is_self_referral = 0
           AND r2.is_self_referral = 0`,
      )
      .bind(member.id)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT id, delta_ngn, description, created_at
         FROM credit_ledger
         WHERE member_id = ? AND entry_type = 'team_drip'
         ORDER BY created_at DESC
         LIMIT 30`,
      )
      .bind(member.id)
      .all(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total
         FROM credit_ledger
         WHERE member_id = ? AND entry_type = 'team_drip'`,
      )
      .bind(member.id)
      .first<{ total: number }>(),
  ]);

  // Privacy-hardened Level 2: shorten stranger names and cities, never expose member_code
  const maskedLevel2 = (level2Res.results ?? []).map((row) => ({
    id: row.id,
    full_name: shortName(row.full_name),
    tier: row.tier,
    status: row.status,
    city_state: shortCity(row.city_state),
    upline_name: shortName(row.upline_name),
    created_at: row.created_at,
  }));

  return c.json({
    level1Total: Number(level1TotalRow?.cnt ?? 0),
    level2Total: Number(level2TotalRow?.cnt ?? 0),
    teamDripTotalNgn: Number(teamDripTotalRow?.total ?? 0),
    level1: level1Res.results ?? [],
    level2: maskedLevel2,
    teamDripLedger: teamDripRes.results ?? [],
  });
});

memberRoutes.get("/wallet", async (c) => {
  const member = c.get("member")!;
  const db = c.env.DB;
  const [payouts, locks, cashLedger, creditLedger, growthLockElig] = await Promise.all([
    db
      .prepare(
        `SELECT id, amount_ngn, bank_name, account_number, status, requires_manual_review,
                scheduled_batch_date, korapay_reference, created_at, paid_at
         FROM payout_requests WHERE member_id = ? ORDER BY created_at DESC LIMIT 30`,
      )
      .bind(member.id)
      .all(),
    db
      .prepare(
        `SELECT id, principal_ngn, bonus_credits_ngn, status, unlocks_at
         FROM growth_locks WHERE member_id = ? ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(member.id)
      .all(),
    db
      .prepare(
        `SELECT id, delta_ngn, balance_after_ngn, description, created_at
         FROM cash_ledger WHERE member_id = ? ORDER BY created_at DESC LIMIT 40`,
      )
      .bind(member.id)
      .all(),
    db
      .prepare(
        `SELECT id, delta_ngn, balance_after_ngn, description, created_at
         FROM credit_ledger WHERE member_id = ? ORDER BY created_at DESC LIMIT 40`,
      )
      .bind(member.id)
      .all(),
    getGrowthLockEligibility(db, member),
  ]);

  return c.json({
    member,
    nextWednesdayWat: getNextWednesdayWat(),
    growthLockEligibility: {
      eligible: growthLockElig.eligible,
      reason: growthLockElig.reason,
    },
    payouts: payouts.results ?? [],
    growthLocks: locks.results ?? [],
    cashLedger: cashLedger.results ?? [],
    creditLedger: creditLedger.results ?? [],
  });
});

memberRoutes.post("/bank/resolve", async (c) => {
  const member = c.get("member")!;
  if (member.status === "refunded") {
    return c.json({ error: "This membership has been refunded and cannot update payout details." }, 403);
  }
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      bankCode: z.string().trim().min(2).max(12),
      accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter a valid 10-digit bank account number"),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: formatValidationError(parsed.error.issues, "Please enter valid bank details.") }, 400);
  }

  const korapay = new KorapayClient(c.env);
  const inputBankCode = parsed.data.bankCode;
  const inputAccountNumber = parsed.data.accountNumber;
  const fallbackBankName =
    (await getNigerianBankNameByCode(c.env.DB, inputBankCode).catch(() => null)) || `Bank (${inputBankCode})`;

  // Attempt live Korapay NIBSS name enquiry, but NEVER strand the member if NIBSS / network / MFB lookup fails.
  // On any upstream issue, gracefully fall back to the member's registered name so they can confirm and continue.
  let accountName: string;
  let canonicalBankCode = inputBankCode;
  let canonicalAccountNumber = inputAccountNumber;
  let verifiedByNibss = false;
  try {
    const resolved = await korapay.resolveBankAccount(inputBankCode, inputAccountNumber);
    accountName = resolved.accountName.trim();
    if (resolved.bankCode?.trim()) canonicalBankCode = resolved.bankCode.trim();
    if (resolved.accountNumber?.trim()) canonicalAccountNumber = resolved.accountNumber.trim();
    verifiedByNibss = true;
  } catch (err) {
    const reason = sanitizeUserErrorMessage(err, "Bank lookup service temporarily unavailable.");
    accountName = (member.full_name || "Account Holder").trim().toUpperCase();
    logError("bank_resolve_nibss_fallback", err, {
      memberId: member.id,
      bankCode: inputBankCode,
      bankName: fallbackBankName,
    });
    await recordServerTelemetryEvent(c.env.DB, member.id, "server_bank_resolve_fallback", "verification", {
      stepName: "bank_verifying",
      metadata: {
        bank_code: inputBankCode,
        bank_name: fallbackBankName,
        account_number_last4: maskAccountLast4(inputAccountNumber),
        fallback_account_name: accountName,
        reason: reason.slice(0, 160),
      },
    }).catch(() => {});
  }

  const resolvedBankName =
    (await getNigerianBankNameByCode(c.env.DB, canonicalBankCode).catch(() => null)) || fallbackBankName;
  const accountNameNorm = normalizeAccountName(accountName);

  // Anti-fraud guard (indexed, no TRIM() full table scan, no pending_payment NUBAN-squatting DoS,
  // and cross-bank NUBAN match requires verified NIBSS holder name to avoid unrelated NUBAN checksum false positives)
  const [exactCurrentOwner, sameNubanOwners, exactHistoryOwner] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id FROM members
       WHERE id != ? AND status != 'pending_payment'
         AND bank_code = ? AND account_number = ?
       LIMIT 1`,
    )
      .bind(member.id, canonicalBankCode, canonicalAccountNumber)
      .first<{ id: string }>(),
    c.env.DB.prepare(
      `SELECT id, account_name FROM members
       WHERE id != ? AND status != 'pending_payment'
         AND account_number = ?
       LIMIT 5`,
    )
      .bind(member.id, canonicalAccountNumber)
      .all<{ id: string; account_name: string | null }>(),
    c.env.DB.prepare(
      `SELECT h.member_id AS id, h.bank_code, h.account_name
       FROM member_bank_history h
       JOIN members m ON m.id = h.member_id
       WHERE h.member_id != ? AND m.status != 'pending_payment'
         AND h.account_number = ?
       LIMIT 5`,
    )
      .bind(member.id, canonicalAccountNumber)
      .all<{ id: string; bank_code: string; account_name: string | null }>(),
  ]);

  const crossBankCollision =
    (verifiedByNibss &&
      (sameNubanOwners.results ?? []).some((row) => isLikelySameAccountHolder(row.account_name, accountName, true))) ||
    (exactHistoryOwner.results ?? []).some(
      (row) =>
        row.bank_code === canonicalBankCode ||
        (verifiedByNibss && isLikelySameAccountHolder(row.account_name, accountName, true)),
    );

  if (exactCurrentOwner || crossBankCollision) {
    await recordServerTelemetryEvent(c.env.DB, member.id, "server_bank_resolve_failed", "verification", {
      stepName: "bank_verifying",
      metadata: {
        bank_code: canonicalBankCode,
        bank_name: resolvedBankName,
        account_number_last4: maskAccountLast4(canonicalAccountNumber),
        reason: "bank_already_linked_to_another_member",
      },
    }).catch(() => {});
    return c.json(
      {
        error:
          "This bank account is already linked to another Community Agent account. Please enter your own personal bank account.",
      },
      409,
    );
  }

  const nowIso = new Date().toISOString();

  // Save verified bank + append immutable bank history atomically (DB partial UNIQUE index also guards concurrent TOCTOU races)
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE members
         SET bank_code = ?, bank_name = ?, account_number = ?, account_name = ?, bank_verified = 1, updated_at = ?
         WHERE id = ?`,
      ).bind(canonicalBankCode, resolvedBankName, canonicalAccountNumber, accountName, nowIso, member.id),
      c.env.DB.prepare(
        `INSERT INTO member_bank_history (id, member_id, bank_code, account_number, account_name, account_name_norm, linked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        `mbh-${crypto.randomUUID()}`,
        member.id,
        canonicalBankCode,
        canonicalAccountNumber,
        accountName,
        accountNameNorm,
        nowIso,
      ),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("idx_members_active_bank_unique") || msg.includes("UNIQUE constraint failed")) {
      return c.json(
        {
          error:
            "This bank account is already linked to another Community Agent account. Please enter your own personal bank account.",
        },
        409,
      );
    }
    throw err;
  }

  // Bidirectional anti-fraud check on sorted-token NIBSS account name (checks both current members & member_bank_history)
  if (verifiedByNibss) {
    try {
      if (member.referred_by_id) {
        const [refRow, refHist] = await Promise.all([
          c.env.DB.prepare(
            `SELECT account_name, birth_year, state_of_residence FROM members WHERE id = ?`,
          )
            .bind(member.referred_by_id)
            .first<{ account_name: string | null; birth_year: number | null; state_of_residence: string | null }>(),
          c.env.DB.prepare(`SELECT account_name FROM member_bank_history WHERE member_id = ?`)
            .bind(member.referred_by_id)
            .all<{ account_name: string | null }>(),
        ]);
        const hasSecondary = Boolean(
          (refRow?.birth_year && member.birth_year && refRow.birth_year === member.birth_year) ||
            (refRow?.state_of_residence &&
              member.state_of_residence &&
              refRow.state_of_residence.trim().toLowerCase() === member.state_of_residence.trim().toLowerCase()),
        );
        const candidateNames = [refRow?.account_name, ...(refHist.results ?? []).map((h) => h.account_name)];
        if (candidateNames.some((n) => isLikelySameAccountHolder(n, accountName, hasSecondary))) {
          const upd = await c.env.DB.prepare(
            `UPDATE referrals
             SET is_self_referral = 1,
                 self_referral_reason = 'Matching verified bank account name (detected on bank link)',
                 activity_bonus_status = CASE WHEN activity_bonus_status = 'locked' THEN 'expired' ELSE activity_bonus_status END
             WHERE referred_id = ? AND is_self_referral = 0`,
          )
            .bind(member.id)
            .run();
          if ((upd.meta?.changes ?? 0) > 0) {
            logInfo("self_referral_retro_flagged", { direction: "upward", memberId: member.id, referrerId: member.referred_by_id });
          }
        }
      }

      const downlines = await c.env.DB.prepare(
        `SELECT m.id, m.account_name, m.birth_year, m.state_of_residence,
                (SELECT GROUP_CONCAT(h.account_name, '|') FROM member_bank_history h WHERE h.member_id = m.id) AS hist_names
         FROM members m
         WHERE m.referred_by_id = ?`,
      )
        .bind(member.id)
        .all<{
          id: string;
          account_name: string | null;
          birth_year: number | null;
          state_of_residence: string | null;
          hist_names: string | null;
        }>();
      for (const dl of downlines.results ?? []) {
        const hasSecondary = Boolean(
          (dl.birth_year && member.birth_year && dl.birth_year === member.birth_year) ||
            (dl.state_of_residence &&
              member.state_of_residence &&
              dl.state_of_residence.trim().toLowerCase() === member.state_of_residence.trim().toLowerCase()),
        );
        const dlNames = [dl.account_name, ...(dl.hist_names ? dl.hist_names.split("|") : [])];
        if (dlNames.some((n) => isLikelySameAccountHolder(n, accountName, hasSecondary))) {
          const upd = await c.env.DB.prepare(
            `UPDATE referrals
             SET is_self_referral = 1,
                 self_referral_reason = 'Matching verified bank account name (detected on referrer bank link)',
                 activity_bonus_status = CASE WHEN activity_bonus_status = 'locked' THEN 'expired' ELSE activity_bonus_status END
             WHERE referrer_id = ? AND referred_id = ? AND is_self_referral = 0`,
          )
            .bind(member.id, dl.id)
            .run();
          if ((upd.meta?.changes ?? 0) > 0) {
            logInfo("self_referral_retro_flagged", { direction: "downward", referrerId: member.id, referredId: dl.id });
          }
        }
      }
    } catch (err) {
      logError("bank_resolve_retro_check_error", err, { memberId: member.id });
    }
  }

  const updatedMember = await getMemberById(c.env.DB, member.id);
  await recordServerTelemetryEvent(c.env.DB, member.id, "server_bank_resolve_succeeded", "verification", {
    stepName: "bank_confirm",
    metadata: {
      bank_code: canonicalBankCode,
      bank_name: resolvedBankName,
      account_number_last4: maskAccountLast4(canonicalAccountNumber),
      has_verified_account: true,
      verified_by_nibss: verifiedByNibss,
      verified_account_name: accountName,
    },
  }).catch(() => {});
  return c.json({ ok: true, accountName, verifiedByNibss, member: updatedMember });
});

memberRoutes.post("/payouts", async (c) => {
  const member = c.get("member")!;
  const cfg = await getSystemConfig(c.env.DB);
  const body = await safeJsonBody(c);
  const parsed = z.object({ amountNgn: z.number().int().min(cfg.rules.minPayoutNgn) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: `Minimum withdrawal is ₦${cfg.rules.minPayoutNgn.toLocaleString("en-NG")}.` }, 400);
  }
  const payout = await createPayoutRequest(c.env.DB, member, parsed.data.amountNgn);
  return c.json({ ok: true, payout }, 201);
});

memberRoutes.post("/growth-locks", async (c) => {
  const member = c.get("member")!;
  const cfg = await getSystemConfig(c.env.DB);
  const body = await safeJsonBody(c);
  const parsed = z.object({ principalNgn: z.number().int().min(cfg.rules.minGrowthLockNgn) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: `Minimum Growth Lock is ₦${cfg.rules.minGrowthLockNgn.toLocaleString("en-NG")}.` }, 400);
  }
  const lock = await createGrowthLock(c.env.DB, member, parsed.data.principalNgn);
  return c.json({ ok: true, lock }, 201);
});

memberRoutes.put("/physical-card-address", async (c) => {
  const member = c.get("member")!;
  if (member.status !== "active") {
    return c.json({ error: "Your membership must be active before requesting physical card delivery." }, 403);
  }
  if (member.tier !== "elder") {
    return c.json({ error: "Physical membership cards are issued for Elder members." }, 403);
  }
  if (member.physical_card_status === "dispatched" || member.physical_card_status === "delivered") {
    return c.json({ error: "Your physical card has already been sent out. Contact support to update delivery details." }, 409);
  }
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      address: z
        .string()
        .trim()
        .min(10, "Enter a full Nigerian delivery address")
        .max(250, "Please shorten your delivery address slightly."),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Enter a complete delivery address.") },
      400,
    );
  }
  await c.env.DB.prepare(
    `UPDATE members SET physical_card_address = ?, physical_card_status = 'requested', updated_at = ? WHERE id = ?`,
  )
    .bind(parsed.data.address, new Date().toISOString(), member.id)
    .run();

  return c.json({ ok: true, status: "requested", address: parsed.data.address });
});

memberRoutes.put("/profile", async (c) => {
  const member = c.get("member")!;
  if (member.status === "refunded") {
    return c.json({ error: "This membership has been refunded." }, 403);
  }
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      fullName: z
        .string()
        .trim()
        .min(2, "Please enter your name (at least 2 letters).")
        .max(100, "Your name is too long.")
        .optional(),
      cityState: z
        .string()
        .trim()
        .min(2, "Please enter your city and state.")
        .max(100, "Please shorten your city and state.")
        .optional(),
      email: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
      businessName: z.string().trim().max(120).optional().or(z.literal("")),
      businessCategory: z.string().trim().max(80).optional().or(z.literal("")),
      circleName: z.string().trim().max(120).optional().or(z.literal("")),
      directoryListed: z.boolean().optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please check your profile details.") },
      400,
    );
  }

  await c.env.DB.prepare(
    `UPDATE members
     SET full_name = ?, city_state = ?, email = ?, business_name = ?, business_category = ?, circle_name = ?, directory_listed = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      parsed.data.fullName ?? member.full_name,
      parsed.data.cityState ?? member.city_state,
      parsed.data.email === undefined ? member.email : parsed.data.email || null,
      parsed.data.businessName === undefined ? member.business_name : parsed.data.businessName || null,
      parsed.data.businessCategory === undefined ? member.business_category : parsed.data.businessCategory || null,
      parsed.data.circleName === undefined ? member.circle_name : parsed.data.circleName || null,
      parsed.data.directoryListed === undefined ? member.directory_listed : parsed.data.directoryListed ? 1 : 0,
      new Date().toISOString(),
      member.id,
    )
    .run();

  const updated = await getMemberById(c.env.DB, member.id);
  return c.json({ ok: true, member: updated });
});

memberRoutes.post("/activation/preferences", async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      payoutPreference: z.enum(["bank", "wallet"]).optional(),
      alertChannel: z.enum(["whatsapp", "sms", "email"]).optional(),
      alertContact: z.string().trim().max(120).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please check your preference details.") },
      400,
    );
  }

  let canonicalContact: string | null = null;
  if (parsed.data.alertContact !== undefined) {
    const channel = parsed.data.alertChannel;
    if (channel === "email") {
      const trimmedEmail = parsed.data.alertContact.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        return c.json({ error: "Please enter a valid email address." }, 400);
      }
      canonicalContact = trimmedEmail;
    } else if (channel === "whatsapp" || channel === "sms") {
      const normalized = normalizeNigerianPhone(parsed.data.alertContact);
      if (!normalized) {
        return c.json({ error: "Please enter a valid Nigerian mobile number." }, 400);
      }
      canonicalContact = normalized;
    } else {
      canonicalContact = parsed.data.alertContact;
    }
  }

  await c.env.DB.prepare(
    `UPDATE members
     SET payout_preference = COALESCE(?, payout_preference),
         alert_channel = COALESCE(?, alert_channel),
         alert_contact = COALESCE(?, alert_contact),
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      parsed.data.payoutPreference ?? null,
      parsed.data.alertChannel ?? null,
      canonicalContact,
      new Date().toISOString(),
      member.id,
    )
    .run();

  // Bidirectional post-activation alert_contact phone overlap check (MEDIUM-2)
  const alertPhone = canonicalContact ? normalizeNigerianPhone(canonicalContact) : null;
  if (alertPhone) {
    if (member.referred_by_id) {
      const refPhoneRow = await c.env.DB.prepare(`SELECT phone_e164, alert_contact FROM members WHERE id = ?`)
        .bind(member.referred_by_id)
        .first<{ phone_e164: string; alert_contact: string | null }>();
      const refAlert = refPhoneRow?.alert_contact ? normalizeNigerianPhone(refPhoneRow.alert_contact) : null;
      if (refPhoneRow?.phone_e164 === alertPhone || (refAlert && refAlert === alertPhone)) {
        await c.env.DB.prepare(
          `UPDATE referrals
           SET is_self_referral = 1,
               self_referral_reason = 'Matching alert phone number (detected on alert update)',
               activity_bonus_status = CASE WHEN activity_bonus_status = 'locked' THEN 'expired' ELSE activity_bonus_status END
           WHERE referred_id = ? AND is_self_referral = 0`,
        )
          .bind(member.id)
          .run();
      }
    }
    const dlRows = await c.env.DB.prepare(`SELECT id, phone_e164, alert_contact FROM members WHERE referred_by_id = ?`)
      .bind(member.id)
      .all<{ id: string; phone_e164: string; alert_contact: string | null }>();
    for (const dl of dlRows.results ?? []) {
      const dlAlert = dl.alert_contact ? normalizeNigerianPhone(dl.alert_contact) : null;
      if (dl.phone_e164 === alertPhone || (dlAlert && dlAlert === alertPhone)) {
        await c.env.DB.prepare(
          `UPDATE referrals
           SET is_self_referral = 1,
               self_referral_reason = 'Matching alert phone number (detected on referrer alert update)',
               activity_bonus_status = CASE WHEN activity_bonus_status = 'locked' THEN 'expired' ELSE activity_bonus_status END
           WHERE referrer_id = ? AND referred_id = ? AND is_self_referral = 0`,
        )
          .bind(member.id, dl.id)
          .run();
      }
    }
  }

  return c.json({ ok: true });
});

memberRoutes.post("/activation/inquiry", async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      question: z.string().trim().max(1000, "Please keep your message under 1,000 characters.").optional().default(""),
      voiceDurationSec: z.number().int().min(0).max(180).optional().default(0),
      voiceMime: z.string().trim().max(80).optional().nullable(),
      voiceDataUrl: z.string().max(1_500_000).optional().nullable(),
      contactInfo: z.string().trim().max(120).optional().nullable(),
      source: z.string().trim().max(60).optional().default("activation_flow"),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please check your message.") },
      400,
    );
  }

  const hasVoice = Boolean(parsed.data.voiceDataUrl && parsed.data.voiceDataUrl.startsWith("data:audio/"));
  const cleanQuestion = parsed.data.question.trim();
  if (!hasVoice && cleanQuestion.length < 3) {
    return c.json({ error: "Please record a voice note or type a short question." }, 400);
  }

  const inquiryId = `inq-${crypto.randomUUID()}`;
  const storedText =
    cleanQuestion || `Voice note (${parsed.data.voiceDurationSec}s)`;

  await c.env.DB.prepare(
    `INSERT INTO activation_inquiries (
       id, member_id, question, has_voice_note, voice_duration_sec, voice_mime, voice_data_url, contact_info, source, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      inquiryId,
      member.id,
      storedText,
      hasVoice ? 1 : 0,
      hasVoice ? parsed.data.voiceDurationSec : 0,
      hasVoice ? parsed.data.voiceMime || "audio/webm" : null,
      hasVoice ? parsed.data.voiceDataUrl : null,
      parsed.data.contactInfo || member.phone_e164,
      parsed.data.source,
      new Date().toISOString(),
    )
    .run();

  await recordServerTelemetryEvent(c.env.DB, member.id, "server_inquiry_saved", "lead_question", {
    stepName: "payout_method",
    metadata: {
      inquiry_id: inquiryId,
      has_voice_note: hasVoice,
      voice_duration_sec: hasVoice ? parsed.data.voiceDurationSec : 0,
      source: parsed.data.source,
    },
  });

  return c.json({ ok: true, inquiryId }, 201);
});

memberRoutes.post("/telemetry", async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  const parsed = telemetryBatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Invalid telemetry batch.") },
      400,
    );
  }

  const ua = c.req.header("User-Agent") ?? null;
  const result = await ingestMemberTelemetryBatch(c.env.DB, member.id, parsed.data.events, ua);
  return c.json({ ok: true, ...result });
});

/** Recent completed payments (48h lookback) for browser Purchase Pixel reconciliation */
memberRoutes.get("/recent-payments", async (c) => {
  const member = c.get("member")!;
  const sinceIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const res = await c.env.DB.prepare(
    `SELECT id, reference, purpose, target_tier, amount_ngn, verified_at, created_at
     FROM payment_transactions
     WHERE member_id = ?
       AND status = 'success'
       AND COALESCE(verified_at, created_at) >= ?
     ORDER BY COALESCE(verified_at, created_at) DESC
     LIMIT 10`,
  )
    .bind(member.id, sinceIso)
    .all();

  return c.json({ payments: res.results ?? [] });
});
