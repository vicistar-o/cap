import { Hono } from "hono";
import { z } from "zod";
import { formatValidationError } from "../../shared/errors";
import { maskSecretToken, type MetaTrackingAdminConfig } from "../../shared/meta";
import { syncNigerianBanksToDb } from "../lib/banks";
import {
  getMetaTrackingServerConfig,
  getSystemConfig,
  updateSystemConfig,
  updateSystemConfigSchema,
} from "../lib/config";
import { type AppEnv, getPublicBaseUrl, isKorapayPayoutLive } from "../lib/env";
import { runDailyMaturityJob, runWednesdayPayoutBatch } from "../lib/jobs";
import { KorapayClient } from "../lib/korapay";
import { buildCreditCashStmts, getElderSlotsUsed } from "../lib/ledger";
import { extractClientIp, parseCookieValue, sendMetaCapiEvent } from "../lib/metaCapi";
import { getMemberTelemetryDetail, getTelemetryInsights } from "../lib/telemetryInsights";
import { safeJsonBody } from "../middleware/security";
import { requireOperator } from "./auth";
import { operatorUserActionsRoutes } from "./operatorUserActions";
import { operatorUsersRoutes } from "./operatorUsers";

export const operatorRoutes = new Hono<AppEnv>();
operatorRoutes.use("*", requireOperator);
operatorRoutes.route("/users", operatorUsersRoutes);
operatorRoutes.route("/users", operatorUserActionsRoutes);

async function buildMetaAdminConfig(db: D1Database, env: Env): Promise<MetaTrackingAdminConfig> {
  const serverCfg = await getMetaTrackingServerConfig(db, env);
  return {
    pixelEnabled: serverCfg.pixelEnabled,
    pixelId: serverCfg.pixelId,
    domainVerification: serverCfg.domainVerification,
    iabBreakoutEnabled: serverCfg.iabBreakoutEnabled,
    capiEnabled: serverCfg.capiEnabled,
    hasCapiAccessToken: Boolean(serverCfg.accessToken),
    capiAccessTokenMasked: maskSecretToken(serverCfg.accessToken),
    capiTokenSource: serverCfg.tokenSource,
    testEventCode: serverCfg.testEventCode,
  };
}

operatorRoutes.get("/config", async (c) => {
  const [config, metaTrackingAdmin] = await Promise.all([
    getSystemConfig(c.env.DB),
    buildMetaAdminConfig(c.env.DB, c.env),
  ]);
  return c.json({ ...config, metaTrackingAdmin });
});

operatorRoutes.put("/config", async (c) => {
  const operator = c.get("member")!;
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = updateSystemConfigSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: formatValidationError(
          parsed.error.issues,
          "Please check your config values — make sure all numbers and labels are valid.",
        ),
      },
      400,
    );
  }

  const updated = await updateSystemConfig(c.env.DB, parsed.data, operator.id);
  const metaTrackingAdmin = await buildMetaAdminConfig(c.env.DB, c.env);
  return c.json({ ok: true, config: { ...updated, metaTrackingAdmin } });
});

operatorRoutes.get("/meta/logs", async (c) => {
  const [logsRes, metaTrackingAdmin] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, event_id, event_name, member_id, pixel_id, value_ngn,
              status, http_status, response_summary, is_test, created_at
       FROM meta_capi_logs
       ORDER BY created_at DESC
       LIMIT 30`,
    ).all(),
    buildMetaAdminConfig(c.env.DB, c.env),
  ]);
  return c.json({
    logs: logsRes.results ?? [],
    metaTrackingAdmin,
  });
});

const testCapiSchema = z.object({
  eventName: z.enum(["PageView", "ViewContent", "Lead", "CompleteRegistration", "InitiateCheckout", "Purchase"]),
  valueNgn: z.number().int().min(0).max(50_000_000).optional(),
  testEventCode: z.string().trim().max(64).optional(),
});

operatorRoutes.post("/meta/test-capi", async (c) => {
  const operator = c.get("member")!;
  const body = (await safeJsonBody(c)) ?? {};
  const parsed = testCapiSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Choose a valid Meta event to test." }, 400);
  }
  const cookieHeader = c.req.header("Cookie");
  const testEventId = `test_${parsed.data.eventName.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}`;
  const valueNgn =
    parsed.data.valueNgn ??
    (parsed.data.eventName === "Purchase" || parsed.data.eventName === "InitiateCheckout" ? 15000 : undefined);

  const result = await sendMetaCapiEvent(c.env.DB, c.env, {
    eventId: testEventId,
    eventName: parsed.data.eventName,
    eventSourceUrl: `${getPublicBaseUrl(c.env, c.req.url)}/operator/config`,
    valueNgn,
    currency: "NGN",
    testEventCodeOverride: parsed.data.testEventCode !== undefined ? parsed.data.testEventCode : undefined,
    forceTest: true,
    user: {
      memberId: operator.id,
      phoneE164: operator.phone_e164,
      fullName: operator.full_name,
      email: operator.email,
      gender: operator.gender ?? null,
      state: operator.state_of_residence ?? operator.city_state,
      city: operator.city_state,
      fbc: parseCookieValue(cookieHeader, "_fbc"),
      fbp: parseCookieValue(cookieHeader, "_fbp"),
      clientIp: extractClientIp(c.req.raw.headers),
      userAgent: c.req.header("User-Agent") ?? null,
    },
    customData: {
      content_name: `CAP Admin Test (${parsed.data.eventName})`,
      ...(parsed.data.eventName === "CompleteRegistration" ? { status: true } : {}),
    },
  });

  return c.json({ ok: result.ok, result }, result.ok ? 200 : 400);
});

async function logAudit(
  db: D1Database,
  operatorId: string,
  action: string,
  targetId: string | null,
  details: Record<string, unknown>,
) {
  await db
    .prepare(
      `INSERT INTO operator_audit_log (id, operator_id, action, target_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(`aud-${crypto.randomUUID()}`, operatorId, action, targetId, JSON.stringify(details), new Date().toISOString())
    .run();
}

const CARD_TRANSITIONS: Record<string, string[]> = {
  eligible: ["requested", "dispatched", "delivered"],
  requested: ["dispatched", "delivered"],
  dispatched: ["delivered"],
  delivered: [],
};

operatorRoutes.get("/overview", async (c) => {
  const db = c.env.DB;
  const [
    cfg,
    elderUsed,
    stakesRow,
    paidRow,
    queuedRow,
    pendingReviewsRes,
    processingPayoutsRes,
    cardsRes,
    selfRefRes,
    memberCountRow,
    activeLocksRow,
    auditRes,
  ] = await Promise.all([
    getSystemConfig(db),
    getElderSlotsUsed(db),
    db
      .prepare(`SELECT COALESCE(SUM(capital_stake_ngn), 0) AS total FROM members WHERE status = 'active'`)
      .first<{ total: number }>(),
    db
      .prepare(`SELECT COALESCE(SUM(amount_ngn), 0) AS total, COUNT(*) AS cnt FROM payout_requests WHERE status = 'paid'`)
      .first<{ total: number; cnt: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_ngn), 0) AS total, COUNT(*) AS cnt
         FROM payout_requests WHERE status IN ('queued_wednesday', 'approved')`,
      )
      .first<{ total: number; cnt: number }>(),
    db
      .prepare(
        `SELECT p.id, p.member_id, p.amount_ngn, p.bank_name, p.account_number, p.korapay_reference, p.created_at,
                m.full_name, m.member_code, m.tier
         FROM payout_requests p
         JOIN members m ON m.id = p.member_id
         WHERE p.status = 'pending_review'
         ORDER BY p.created_at ASC
         LIMIT 50`,
      )
      .all(),
    db
      .prepare(
        `SELECT p.id, p.member_id, p.amount_ngn, p.bank_name, p.account_number, p.korapay_reference, p.created_at,
                m.full_name
         FROM payout_requests p
         JOIN members m ON m.id = p.member_id
         WHERE p.status = 'processing'
         ORDER BY p.created_at ASC
         LIMIT 50`,
      )
      .all(),
    db
      .prepare(
        `SELECT id, member_code, full_name, city_state, physical_card_status, physical_card_address
         FROM members
         WHERE tier = 'elder' AND status = 'active'
         ORDER BY activated_at DESC
         LIMIT 100`,
      )
      .all(),
    db
      .prepare(
        `SELECT r.id, r.referrer_id, r.referred_id, r.self_referral_reason, r.instant_amount_ngn, r.instant_paid_as, r.created_at,
                m1.full_name AS referrer_name, m2.full_name AS referred_name
         FROM referrals r
         JOIN members m1 ON m1.id = r.referrer_id
         JOIN members m2 ON m2.id = r.referred_id
         WHERE r.is_self_referral = 1
         ORDER BY r.created_at DESC
         LIMIT 25`,
      )
      .all(),
    db.prepare(`SELECT COUNT(*) AS cnt FROM members WHERE status = 'active'`).first<{ cnt: number }>(),
    db
      .prepare(`SELECT COALESCE(SUM(principal_ngn), 0) AS total, COUNT(*) AS cnt FROM growth_locks WHERE status = 'active'`)
      .first<{ total: number; cnt: number }>(),
    db
      .prepare(
        `SELECT a.id, a.action, a.target_id, a.details_json, a.created_at, m.full_name AS operator_name
         FROM operator_audit_log a
         JOIN members m ON m.id = a.operator_id
         ORDER BY a.created_at DESC
         LIMIT 30`,
      )
      .all(),
  ]);

  const totalStakesNgn = Number(stakesRow?.total ?? 0);
  const totalPaidNgn = Number(paidRow?.total ?? 0);
  const queuedNgn = Number(queuedRow?.total ?? 0);

  return c.json({
    metrics: {
      activeMembers: Number(memberCountRow?.cnt ?? 0),
      elderSlotsUsed: elderUsed,
      elderSlotsMax: cfg.rules.elderMaxSlots,
      totalStakesNgn,
      totalPaidNgn,
      totalPaidCount: Number(paidRow?.cnt ?? 0),
      queuedPayoutsNgn: queuedNgn,
      queuedPayoutsCount: Number(queuedRow?.cnt ?? 0),
      activeGrowthLocksNgn: Number(activeLocksRow?.total ?? 0),
      activeGrowthLocksCount: Number(activeLocksRow?.cnt ?? 0),
      netReserveEstimateNgn: Math.max(0, totalStakesNgn - totalPaidNgn - queuedNgn),
    },
    pendingReviews: pendingReviewsRes.results ?? [],
    processingPayouts: processingPayoutsRes.results ?? [],
    elderCards: cardsRes.results ?? [],
    selfReferralAudit: selfRefRes.results ?? [],
    recentAuditLog: auditRes.results ?? [],
  });
});

operatorRoutes.get("/korapay-status", async (c) => {
  const korapay = new KorapayClient(c.env);
  const [health, webhookCountRow] = await Promise.all([
    korapay.checkGatewayHealth(),
    c.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM webhook_events WHERE provider = 'korapay'`).first<{ cnt: number }>(),
  ]);
  const baseUrl = getPublicBaseUrl(c.env, c.req.url);
  return c.json({
    ...health,
    hasPublicKey: korapay.hasPublicKey(),
    hasSecretKey: korapay.hasSecretKey(),
    korapayPayoutLive: isKorapayPayoutLive(c.env),
    webhookUrl: `${baseUrl}/api/webhooks/korapay`,
    verifiedWebhooksCount: Number(webhookCountRow?.cnt ?? 0),
  });
});

operatorRoutes.post("/payouts/:id/review", async (c) => {
  const operator = c.get("member")!;
  const payoutId = c.req.param("id");
  const body = await safeJsonBody(c);
  const parsed = z
    .object({
      decision: z.enum(["approve", "reject"]),
      note: z.string().trim().max(240).optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Select approve or reject." }, 400);
  }

  const nowIso = new Date().toISOString();
  if (parsed.data.decision === "approve") {
    const claim = await c.env.DB.prepare(
      `UPDATE payout_requests
       SET status = 'approved', reviewed_by = ?, reviewed_at = ?, review_note = ?
       WHERE id = ? AND status = 'pending_review'`,
    )
      .bind(operator.id, nowIso, parsed.data.note || "Approved for Wednesday batch", payoutId)
      .run();
    if ((claim.meta?.changes ?? 0) === 0) {
      return c.json({ error: "This payout is no longer waiting for review." }, 409);
    }
    await logAudit(c.env.DB, operator.id, "payout_approved", payoutId, { note: parsed.data.note || "" });
    return c.json({ ok: true, status: "approved" });
  }

  const payout = await c.env.DB.prepare(
    `SELECT id, member_id, amount_ngn, korapay_reference FROM payout_requests WHERE id = ?`,
  )
    .bind(payoutId)
    .first<{ id: string; member_id: string; amount_ngn: number; korapay_reference: string }>();
  if (!payout) return c.json({ error: "Payout request not found." }, 404);

  const note = parsed.data.note || "Declined during operator review";
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE payout_requests
       SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?
       WHERE id = ? AND status = 'pending_review'`,
    ).bind(operator.id, nowIso, note, payout.id),
    c.env.DB.prepare(
      `UPDATE members SET cash_balance_ngn = cash_balance_ngn + ?, updated_at = ?
       WHERE id = ? AND (SELECT changes()) = 1`,
    ).bind(payout.amount_ngn, nowIso, payout.member_id),
    ...buildCreditCashStmts(
      c.env.DB,
      payout.member_id,
      payout.amount_ngn,
      "payout_refund",
      payout.id,
      `Withdrawal declined — returned to cash balance (${note})`,
      nowIso,
    ).slice(1),
  ]);

  if ((results[0]?.meta?.changes ?? 0) === 0) {
    return c.json({ error: "This payout was already reviewed." }, 409);
  }
  await logAudit(c.env.DB, operator.id, "payout_rejected", payout.id, { amountNgn: payout.amount_ngn, note });
  return c.json({ ok: true, status: "rejected" });
});

operatorRoutes.post("/payouts/:id/reconcile", async (c) => {
  const operator = c.get("member")!;
  const payoutId = c.req.param("id");
  const payout = await c.env.DB.prepare(
    `SELECT id, member_id, amount_ngn, korapay_reference, status FROM payout_requests WHERE id = ?`,
  )
    .bind(payoutId)
    .first<{ id: string; member_id: string; amount_ngn: number; korapay_reference: string; status: string }>();

  if (!payout || payout.status !== "processing") {
    return c.json({ error: "Only processing transfers can be reconciled." }, 400);
  }

  const korapay = new KorapayClient(c.env);
  const result = await korapay.verifyTransfer(payout.korapay_reference);
  const nowIso = new Date().toISOString();

  if (result.status === "success") {
    await c.env.DB.prepare(
      `UPDATE payout_requests SET status = 'paid', paid_at = ?, korapay_response = ?
       WHERE id = ? AND status = 'processing'`,
    )
      .bind(nowIso, JSON.stringify(result.raw), payout.id)
      .run();
    await logAudit(c.env.DB, operator.id, "payout_reconciled_paid", payout.id, { ref: payout.korapay_reference });
    return c.json({ ok: true, status: "paid" });
  }

  if (result.status === "failed") {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE payout_requests SET status = 'failed', korapay_response = ?
         WHERE id = ? AND status = 'processing'`,
      ).bind(JSON.stringify(result.raw), payout.id),
      c.env.DB.prepare(
        `UPDATE members SET cash_balance_ngn = cash_balance_ngn + ?, updated_at = ?
         WHERE id = ? AND (SELECT changes()) = 1`,
      ).bind(payout.amount_ngn, nowIso, payout.member_id),
      ...buildCreditCashStmts(
        c.env.DB,
        payout.member_id,
        payout.amount_ngn,
        "payout_refund",
        payout.id,
        `Transfer failed (reconciled) — returned to cash balance (${payout.korapay_reference})`,
        nowIso,
      ).slice(1),
    ]);
    await logAudit(c.env.DB, operator.id, "payout_reconciled_failed", payout.id, { ref: payout.korapay_reference });
    return c.json({ ok: true, status: "failed" });
  }

  return c.json({ ok: true, status: result.status, message: "Transfer is still settling at Korapay." });
});

operatorRoutes.post("/jobs/run-maturity", async (c) => {
  const operator = c.get("member")!;
  const result = await runDailyMaturityJob(c.env.DB);
  await logAudit(c.env.DB, operator.id, "job_run_maturity", null, result);
  return c.json({ ok: true, result });
});

operatorRoutes.post("/jobs/run-wednesday-batch", async (c) => {
  const operator = c.get("member")!;
  const body = (await safeJsonBody(c)) ?? {};
  const forceAll = Boolean((body as { forceAllQueued?: boolean })?.forceAllQueued);
  const result = await runWednesdayPayoutBatch(c.env.DB, c.env, { forceAllQueued: forceAll });
  await logAudit(c.env.DB, operator.id, "job_run_wednesday_batch", null, result);
  return c.json({ ok: true, result });
});

operatorRoutes.put("/cards/:memberId", async (c) => {
  const operator = c.get("member")!;
  const targetId = c.req.param("memberId");
  const body = await safeJsonBody(c);
  const parsed = z
    .object({ status: z.enum(["eligible", "requested", "dispatched", "delivered"]) })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid card status" }, 400);
  }

  const current = await c.env.DB.prepare(
    `SELECT physical_card_status FROM members WHERE id = ? AND tier = 'elder'`,
  )
    .bind(targetId)
    .first<{ physical_card_status: string }>();

  if (!current) {
    return c.json({ error: "Elder member not found." }, 404);
  }

  const allowed = CARD_TRANSITIONS[current.physical_card_status] ?? [];
  if (!allowed.includes(parsed.data.status)) {
    return c.json(
      { error: `Cannot change card status from "${current.physical_card_status}" to "${parsed.data.status}".` },
      400,
    );
  }

  await c.env.DB.prepare(
    `UPDATE members SET physical_card_status = ?, updated_at = ? WHERE id = ? AND tier = 'elder'`,
  )
    .bind(parsed.data.status, new Date().toISOString(), targetId)
    .run();

  await logAudit(c.env.DB, operator.id, "card_status_updated", targetId, {
    from: current.physical_card_status,
    to: parsed.data.status,
  });
  return c.json({ ok: true, status: parsed.data.status });
});

operatorRoutes.post("/banks/sync", async (c) => {
  const operator = c.get("member")!;
  const result = await syncNigerianBanksToDb(c.env.DB, c.env);
  await logAudit(c.env.DB, operator.id, "banks_directory_synced", null, result);
  return c.json({ ok: true, ...result });
});

operatorRoutes.get("/telemetry/insights", async (c) => {
  const daysRaw = c.req.query("days");
  const days =
    daysRaw && daysRaw !== "all" && Number.isFinite(Number(daysRaw)) ? Number(daysRaw) : null;
  const recentLimitRaw = Number(c.req.query("recentLimit") || 40);
  const recentLimit = Number.isFinite(recentLimitRaw) ? recentLimitRaw : 40;
  const insights = await getTelemetryInsights(c.env.DB, { days, recentLimit });
  return c.json(insights);
});

operatorRoutes.get("/telemetry/summary", async (c) => {
  const db = c.env.DB;
  const [totalsRow, byStepRes, recentEventsRes] = await Promise.all([
    db
      .prepare(
        `SELECT
           COUNT(*) AS tracked_members,
           COALESCE(SUM(total_events), 0) AS total_events,
           COALESCE(SUM(total_sessions), 0) AS total_sessions,
           COALESCE(SUM(total_flow_opens), 0) AS total_flow_opens,
           COALESCE(SUM(total_back_navigations), 0) AS total_back_navigations,
           COALESCE(SUM(total_hardware_backs), 0) AS total_hardware_backs,
           COALESCE(SUM(total_exit_attempts), 0) AS total_exit_attempts,
           COALESCE(SUM(total_skips), 0) AS total_skips,
           COALESCE(SUM(total_inquiries_submitted), 0) AS total_inquiries_submitted,
           COALESCE(SUM(bank_verified), 0) AS members_bank_verified,
           COALESCE(SUM(bank_verify_attempts), 0) AS bank_verify_attempts,
           COALESCE(SUM(bank_verify_failures), 0) AS bank_verify_failures,
           COALESCE(SUM(reader_completed), 0) AS members_reader_completed,
           COALESCE(SUM(audio_qualified), 0) AS members_audio_qualified,
           COALESCE(SUM(audio_error_count), 0) AS audio_error_count,
           COALESCE(SUM(checkout_init_count), 0) AS checkout_init_count,
           COALESCE(SUM(checkout_open_count), 0) AS checkout_open_count
         FROM member_funnel_state`,
      )
      .first<Record<string, number>>(),
    db
      .prepare(
        `SELECT COALESCE(max_step_reached, 'unknown') AS step_name,
                max_step_depth AS step_depth,
                COUNT(*) AS member_count
         FROM member_funnel_state
         GROUP BY max_step_reached, max_step_depth
         ORDER BY max_step_depth ASC`,
      )
      .all<{ step_name: string; step_depth: number; member_count: number }>(),
    db
      .prepare(
        `SELECT e.id, e.member_id, m.full_name, m.member_code, m.status AS member_status,
                e.event_name, e.category, e.direction, e.step_name, e.from_step, e.to_step,
                e.step_duration_ms, e.device_class, e.created_at
         FROM member_telemetry_events e
         JOIN members m ON m.id = e.member_id
         ORDER BY e.created_at DESC, e.seq DESC
         LIMIT 40`,
      )
      .all(),
  ]);

  return c.json({
    totals: totalsRow ?? {},
    byMaxStep: byStepRes.results ?? [],
    recentEvents: recentEventsRes.results ?? [],
  });
});

operatorRoutes.get("/telemetry/members", async (c) => {
  const db = c.env.DB;
  const limitRaw = Number(c.req.query("limit") || 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.round(limitRaw)), 200) : 50;
  const minDepthRaw = c.req.query("minDepth");
  const minDepth = minDepthRaw !== undefined ? Math.max(0, Number(minDepthRaw) || 0) : 0;
  const statusFilter = c.req.query("status") || "";
  const search = (c.req.query("search") || "").trim();

  const whereParts: string[] = ["s.max_step_depth >= ?"];
  const params: (string | number)[] = [minDepth];

  if (statusFilter && ["pending_payment", "active", "refunded", "suspended"].includes(statusFilter)) {
    whereParts.push("m.status = ?");
    params.push(statusFilter);
  }
  if (search) {
    whereParts.push("(m.full_name LIKE ? OR m.member_code LIKE ? OR m.phone_e164 LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  params.push(limit);
  const rows = await db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.phone_e164, m.status AS member_status, m.tier,
              m.state_of_residence, m.created_at AS joined_at, s.*
       FROM member_funnel_state s
       JOIN members m ON m.id = s.member_id
       WHERE ${whereParts.join(" AND ")}
       ORDER BY s.last_seen_at DESC
       LIMIT ?`,
    )
    .bind(...params)
    .all();

  return c.json({ members: rows.results ?? [] });
});

operatorRoutes.get("/telemetry/members/:memberId", async (c) => {
  const db = c.env.DB;
  const memberId = c.req.param("memberId");
  const order = c.req.query("order") === "asc" ? "ASC" : "DESC";
  const limitRaw = Number(c.req.query("limit") || 200);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.round(limitRaw)), 500) : 200;

  const [memberRow, stateRow, eventsRes, inquiriesRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, member_code, full_name, phone_e164, status, tier, state_of_residence,
                payout_preference, alert_channel, bank_name, account_name, bank_verified, created_at
         FROM members WHERE id = ?`,
      )
      .bind(memberId)
      .first(),
    db.prepare(`SELECT * FROM member_funnel_state WHERE member_id = ?`).bind(memberId).first(),
    db
      .prepare(
        `SELECT id, flow_session_id, attempt_id, seq, event_name, category, direction,
                step_name, from_step, to_step, step_number, step_duration_ms,
                time_since_open_ms, device_class, viewport, referrer_path,
                metadata_json, client_ts, created_at
         FROM member_telemetry_events
         WHERE member_id = ?
         ORDER BY created_at ${order}, seq ${order}
         LIMIT ?`,
      )
      .bind(memberId, limit)
      .all(),
    db
      .prepare(
        `SELECT id, question, has_voice_note, voice_duration_sec, voice_mime,
                contact_info, source, created_at
         FROM activation_inquiries
         WHERE member_id = ?
         ORDER BY created_at DESC`,
      )
      .bind(memberId)
      .all(),
  ]);

  if (!memberRow) {
    return c.json({ error: "Member not found." }, 404);
  }

  return c.json({
    member: memberRow,
    funnelState: stateRow ?? null,
    events: eventsRes.results ?? [],
    inquiries: inquiriesRes.results ?? [],
  });
});

operatorRoutes.get("/telemetry/members/:memberId/detail", async (c) => {
  const memberId = c.req.param("memberId");
  const order = c.req.query("order") === "asc" ? "asc" : "desc";
  const limitRaw = Number(c.req.query("limit") || 250);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.round(limitRaw)), 500) : 250;
  const detail = await getMemberTelemetryDetail(c.env.DB, memberId, {
    limit,
    order,
    category: c.req.query("category") || null,
    step: c.req.query("step") || null,
    sessionId: c.req.query("sessionId") || null,
  });
  return c.json(detail);
});
