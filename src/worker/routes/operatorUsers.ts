import { Hono } from "hono";
import type { AppEnv } from "../lib/env";
import { getMemberInquiryVoice, getMemberTelemetryDetail } from "../lib/telemetryInsights";

export const operatorUsersRoutes = new Hono<AppEnv>();

const VALID_STATUSES = new Set(["pending_payment", "active", "refunded", "suspended"]);
const VALID_TIERS = new Set(["starter", "agent", "elder"]);
const VALID_ROLES = new Set(["member", "operator"]);
const VALID_CATEGORIES = new Set([
  "page_view",
  "button_click",
  "funnel_step",
  "navigation",
  "form_choice",
  "form_input",
  "verification",
  "form_confirm",
  "engagement",
  "funnel_decision",
  "conversion",
  "lead_question",
  "payment",
  "error",
]);

const ALLOWED_VOICE_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/aac",
]);

const SORT_SQL: Record<string, string> = {
  newest: "m.created_at DESC, m.id DESC",
  oldest: "m.created_at ASC, m.id ASC",
  name_asc: "LOWER(m.full_name) ASC, m.id ASC",
  name_desc: "LOWER(m.full_name) DESC, m.id DESC",
  stake_desc: "m.capital_stake_ngn DESC, m.created_at DESC",
  cash_desc: "m.cash_balance_ngn DESC, m.created_at DESC",
  credits_desc: "m.credit_balance_ngn DESC, m.created_at DESC",
  last_seen_desc: "COALESCE(s.last_seen_at, '') DESC, m.created_at DESC",
  funnel_desc: "COALESCE(s.max_step_depth, -1) DESC, COALESCE(s.last_seen_at, '') DESC",
  referrals_desc: "COALESCE(ref_agg.level1_count, 0) DESC, m.created_at DESC",
};

function isIsoDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function nextIsoDay(dateOnly: string): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return `${dateOnly}T23:59:59.999Z`;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

function parseIntParam(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function normalizeFunnelStageClause(stage: string, where: string[], params: (string | number)[]): void {
  switch (stage) {
    case "none":
      where.push("s.member_id IS NULL");
      break;
    case "started":
      where.push("COALESCE(s.max_step_depth, -1) >= 1");
      break;
    case "bank":
      where.push("COALESCE(s.max_step_depth, -1) BETWEEN 2 AND 4");
      break;
    case "notif":
      where.push("COALESCE(s.max_step_depth, -1) BETWEEN 5 AND 7");
      break;
    case "commitment":
      where.push("COALESCE(s.max_step_depth, -1) BETWEEN 8 AND 9");
      break;
    case "level":
      where.push("COALESCE(s.max_step_depth, -1) = 10");
      break;
    case "checkout":
      where.push("COALESCE(s.max_step_depth, -1) = 11");
      break;
    case "payment_verify":
      where.push("COALESCE(s.max_step_depth, -1) >= 12");
      break;
    default:
      break;
  }
  void params;
}

/**
 * GET /api/operator/users
 * Searchable, richly filterable, sortable, paginated member directory + aggregate KPI summary.
 * Never returns `pin_hash` or sensitive session tokens.
 */
operatorUsersRoutes.get("/", async (c) => {
  const db = c.env.DB;

  const search = (c.req.query("search") ?? "").trim();
  const status = (c.req.query("status") ?? "all").trim();
  const tier = (c.req.query("tier") ?? "all").trim();
  const role = (c.req.query("role") ?? "all").trim();
  const bankVerified = (c.req.query("bankVerified") ?? "all").trim();
  const funnelStage = (c.req.query("funnelStage") ?? "all").trim();
  const selfReferral = (c.req.query("selfReferral") ?? "all").trim();
  const hasInquiries = (c.req.query("hasInquiries") ?? "all").trim();
  const state = (c.req.query("state") ?? "").trim();
  const dateFrom = (c.req.query("dateFrom") ?? "").trim();
  const dateTo = (c.req.query("dateTo") ?? "").trim();
  const minDepthRaw = c.req.query("minDepth");
  const maxDepthRaw = c.req.query("maxDepth");
  const audioQualified = (c.req.query("audioQualified") ?? "all").trim();
  const readerCompleted = (c.req.query("readerCompleted") ?? "all").trim();
  const sortKey = (c.req.query("sort") ?? "newest").trim();
  const page = parseIntParam(c.req.query("page"), 1, 1, 10_000);
  const pageSize = parseIntParam(c.req.query("pageSize"), 25, 1, 100);
  const offset = (page - 1) * pageSize;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (search) {
    const like = `%${search}%`;
    where.push(
      `(m.full_name LIKE ? OR m.member_code LIKE ? OR m.phone_e164 LIKE ? OR COALESCE(m.email, '') LIKE ?
        OR m.referral_code LIKE ? OR COALESCE(m.account_name, '') LIKE ? OR m.city_state LIKE ?
        OR COALESCE(m.state_of_residence, '') LIKE ?)`,
    );
    params.push(like, like, like, like, like, like, like, like);
  }

  if (VALID_STATUSES.has(status)) {
    where.push("m.status = ?");
    params.push(status);
  }
  if (VALID_TIERS.has(tier)) {
    where.push("m.tier = ?");
    params.push(tier);
  }
  if (VALID_ROLES.has(role)) {
    where.push("m.role = ?");
    params.push(role);
  }
  if (bankVerified === "verified") {
    where.push("m.bank_verified = 1");
  } else if (bankVerified === "unverified") {
    where.push("m.bank_verified = 0 AND m.account_number IS NOT NULL AND TRIM(m.account_number) != ''");
  } else if (bankVerified === "missing") {
    where.push("(m.account_number IS NULL OR TRIM(m.account_number) = '')");
  }

  if (funnelStage !== "all") {
    normalizeFunnelStageClause(funnelStage, where, params);
  }
  if (minDepthRaw !== undefined && minDepthRaw !== "") {
    const minDepth = parseIntParam(minDepthRaw, 0, 0, 12);
    where.push("COALESCE(s.max_step_depth, 0) >= ?");
    params.push(minDepth);
  }
  if (maxDepthRaw !== undefined && maxDepthRaw !== "") {
    const maxDepth = parseIntParam(maxDepthRaw, 12, 0, 12);
    where.push("COALESCE(s.max_step_depth, 0) <= ?");
    params.push(maxDepth);
  }

  if (selfReferral === "flagged") {
    where.push("COALESCE(ref_agg.self_ref_count, 0) > 0");
  } else if (selfReferral === "clean") {
    where.push("COALESCE(ref_agg.self_ref_count, 0) = 0");
  }

  if (hasInquiries === "yes") {
    where.push("COALESCE(inq_agg.inquiry_count, 0) > 0");
  } else if (hasInquiries === "no") {
    where.push("COALESCE(inq_agg.inquiry_count, 0) = 0");
  }

  if (audioQualified === "yes") {
    where.push("COALESCE(s.audio_qualified, 0) = 1");
  } else if (audioQualified === "no") {
    where.push("COALESCE(s.audio_qualified, 0) = 0");
  }
  if (readerCompleted === "yes") {
    where.push("COALESCE(s.reader_completed, 0) = 1");
  } else if (readerCompleted === "no") {
    where.push("COALESCE(s.reader_completed, 0) = 0");
  }

  if (state && state !== "all") {
    where.push("m.state_of_residence = ?");
    params.push(state);
  }
  if (dateFrom && isIsoDateOnly(dateFrom)) {
    where.push("m.created_at >= ?");
    params.push(`${dateFrom}T00:00:00.000Z`);
  }
  if (dateTo && isIsoDateOnly(dateTo)) {
    where.push("m.created_at < ?");
    params.push(nextIsoDay(dateTo));
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const orderSql = SORT_SQL[sortKey] ?? SORT_SQL.newest;

  const baseJoins = `
    FROM members m
    LEFT JOIN member_funnel_state s ON s.member_id = m.id
    LEFT JOIN (
      SELECT referrer_id,
             COUNT(*) AS level1_count,
             SUM(CASE WHEN is_self_referral = 1 THEN 1 ELSE 0 END) AS self_ref_count
      FROM referrals
      GROUP BY referrer_id
    ) ref_agg ON ref_agg.referrer_id = m.id
    LEFT JOIN (
      SELECT member_id, COUNT(*) AS inquiry_count
      FROM activation_inquiries
      GROUP BY member_id
    ) inq_agg ON inq_agg.member_id = m.id
  `;

  const [countRow, usersRes, summaryRow, statesRes] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS total ${baseJoins} ${whereSql}`)
      .bind(...params)
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT
           m.id,
           m.member_code,
           m.full_name,
           m.phone_e164,
           m.email,
           m.gender,
           m.birth_year,
           m.birth_month,
           m.age_bracket,
           m.city_state,
           m.state_of_residence,
           m.circle_type,
           m.tier,
           m.status,
           m.role,
           m.capital_stake_ngn,
           m.referral_code,
           m.referred_by_id,
           m.cash_balance_ngn,
           m.locked_cash_ngn,
           m.credit_balance_ngn,
           m.bank_name,
           m.account_name,
           m.bank_verified,
           CASE WHEN m.account_number IS NOT NULL AND LENGTH(m.account_number) >= 4
                THEN SUBSTR(m.account_number, -4)
                ELSE NULL END AS account_last4,
           m.physical_card_status,
           m.payout_preference,
           m.alert_channel,
           m.activated_at,
           m.created_at,
           m.updated_at,
           COALESCE(ref_agg.level1_count, 0) AS level1_referrals_count,
           COALESCE(ref_agg.self_ref_count, 0) AS self_referral_flags_count,
           COALESCE(inq_agg.inquiry_count, 0) AS inquiry_count,
           s.max_step_reached,
           s.max_step_depth,
           s.current_step,
           s.last_event_name,
           s.total_events,
           s.total_sessions,
           s.total_back_navigations,
           s.total_exit_attempts,
           s.bank_verify_failures,
           s.reader_completed,
           s.audio_qualified,
           s.checkout_init_count,
           s.device_class,
           s.total_time_in_flow_ms,
           s.last_seen_at
         ${baseJoins}
         ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .bind(...params, pageSize, offset)
      .all(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_members,
           SUM(CASE WHEN m.status = 'active' THEN 1 ELSE 0 END) AS active_members,
           SUM(CASE WHEN m.status = 'pending_payment' THEN 1 ELSE 0 END) AS pending_payment_members,
           SUM(CASE WHEN m.status = 'suspended' THEN 1 ELSE 0 END) AS suspended_members,
           SUM(CASE WHEN m.status = 'refunded' THEN 1 ELSE 0 END) AS refunded_members,
           SUM(CASE WHEN m.role = 'operator' THEN 1 ELSE 0 END) AS operators_count,
           SUM(CASE WHEN m.bank_verified = 1 THEN 1 ELSE 0 END) AS bank_verified_count,
           SUM(CASE WHEN s.member_id IS NOT NULL THEN 1 ELSE 0 END) AS tracked_telemetry_count,
           SUM(CASE WHEN COALESCE(sr.self_ref_count, 0) > 0 THEN 1 ELSE 0 END) AS flagged_self_referral_members,
           COALESCE(SUM(m.cash_balance_ngn), 0) AS total_cash_balance_ngn,
           COALESCE(SUM(m.credit_balance_ngn), 0) AS total_credit_balance_ngn,
           COALESCE(SUM(CASE WHEN m.status = 'active' THEN m.capital_stake_ngn ELSE 0 END), 0) AS total_stakes_ngn
         FROM members m
         LEFT JOIN member_funnel_state s ON s.member_id = m.id
         LEFT JOIN (
           SELECT referrer_id, COUNT(*) AS self_ref_count
           FROM referrals
           WHERE is_self_referral = 1
           GROUP BY referrer_id
         ) sr ON sr.referrer_id = m.id`,
      )
      .first<Record<string, number>>(),
    db
      .prepare(
        `SELECT DISTINCT state_of_residence AS state
         FROM members
         WHERE state_of_residence IS NOT NULL AND TRIM(state_of_residence) != ''
         ORDER BY state_of_residence ASC`,
      )
      .all<{ state: string }>(),
  ]);

  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return c.json({
    users: usersRes.results ?? [],
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
    },
    summary: {
      totalMembers: Number(summaryRow?.total_members ?? 0),
      activeMembers: Number(summaryRow?.active_members ?? 0),
      pendingPaymentMembers: Number(summaryRow?.pending_payment_members ?? 0),
      suspendedMembers: Number(summaryRow?.suspended_members ?? 0),
      refundedMembers: Number(summaryRow?.refunded_members ?? 0),
      operatorsCount: Number(summaryRow?.operators_count ?? 0),
      bankVerifiedCount: Number(summaryRow?.bank_verified_count ?? 0),
      trackedTelemetryCount: Number(summaryRow?.tracked_telemetry_count ?? 0),
      flaggedSelfReferralMembers: Number(summaryRow?.flagged_self_referral_members ?? 0),
      totalCashBalanceNgn: Number(summaryRow?.total_cash_balance_ngn ?? 0),
      totalCreditBalanceNgn: Number(summaryRow?.total_credit_balance_ngn ?? 0),
      totalStakesNgn: Number(summaryRow?.total_stakes_ngn ?? 0),
    },
    availableStates: (statesRes.results ?? []).map((r) => r.state),
  });
});

/**
 * GET /api/operator/users/:memberId
 * Deep per-member inspection dossier: profile, bank & history, shared bank signals,
 * referral upline/downline & self-referral flags, payments/payouts/locks/refunds/ledgers,
 * contributions, active sessions count, telemetry state + step dwell + events, inquiries,
 * operator notes, and member-targeted audit log.
 */
operatorUsersRoutes.get("/:memberId", async (c) => {
  const db = c.env.DB;
  const memberId = c.req.param("memberId");
  const eventsOrder = c.req.query("eventsOrder") === "asc" ? "ASC" : "DESC";
  const eventsLimit = parseIntParam(c.req.query("eventsLimit"), 200, 1, 500);
  const eventsCategory = (c.req.query("eventsCategory") ?? "").trim();

  const member = await db
    .prepare(
      `SELECT
         id, member_code, phone_e164, phone_verified_at, full_name, email,
         gender, birth_year, birth_month, state_of_residence, age_bracket,
         city_state, circle_type, circle_name, business_name, business_category,
         directory_listed, directory_boost_until, tier, status, role,
         capital_stake_ngn, referral_code, referred_by_id,
         cash_balance_ngn, locked_cash_ngn, credit_balance_ngn,
         payout_preference, alert_channel, alert_contact,
         bank_code, bank_name, account_number, account_name, bank_verified,
         physical_card_status, physical_card_address,
         activated_at, refund_eligible_at, created_at, updated_at,
         meta_fbclid, utm_source, utm_medium, utm_campaign, utm_content
       FROM members
       WHERE id = ?`,
    )
    .bind(memberId)
    .first<Record<string, unknown>>();

  if (!member) {
    return c.json({ error: "Member not found." }, 404);
  }

  const referredById = typeof member.referred_by_id === "string" ? member.referred_by_id : null;
  const eventsWhere = ["member_id = ?"];
  const eventsParams: (string | number)[] = [memberId];
  if (eventsCategory && VALID_CATEGORIES.has(eventsCategory)) {
    eventsWhere.push("category = ?");
    eventsParams.push(eventsCategory);
  }
  eventsParams.push(eventsLimit);

  const nowIso = new Date().toISOString();
  const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    upline,
    level1Res,
    level2Res,
    selfRefFlagsRes,
    teamDripRow,
    bankHistoryRes,
    sharedBankCurrentRes,
    sharedBankHistoryRes,
    paymentsRes,
    payoutsRes,
    growthLocksRes,
    refundsRes,
    cashLedgerRes,
    creditLedgerRes,
    contribCountsRow,
    recentContribRes,
    sessionsRow,
    funnelState,
    stepDwellRes,
    telemetryEventsRes,
    inquiriesRes,
    notesRes,
    auditLogRes,
  ] = await Promise.all([
    referredById
      ? db
          .prepare(
            `SELECT id, member_code, full_name, phone_e164, tier, status, city_state, referral_code
             FROM members WHERE id = ?`,
          )
          .bind(referredById)
          .first()
      : Promise.resolve(null),
    db
      .prepare(
        `SELECT r.id, r.referred_id, r.referrer_tier, r.referred_tier,
                r.is_self_referral, r.self_referral_reason,
                r.instant_amount_ngn, r.instant_paid_as, r.instant_released_at,
                r.activity_bonus_ngn, r.activity_bonus_status,
                r.activity_window_ends_at, r.activity_min_contributions,
                r.created_at,
                m.member_code, m.full_name, m.phone_e164, m.tier, m.status, m.city_state
         FROM referrals r
         JOIN members m ON m.id = r.referred_id
         WHERE r.referrer_id = ?
         ORDER BY r.created_at DESC
         LIMIT 100`,
      )
      .bind(memberId)
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT m.id, m.member_code, m.full_name, m.tier, m.status, m.city_state, m.created_at,
                u.full_name AS upline_name, u.id AS upline_id
         FROM referrals r1
         JOIN referrals r2 ON r2.referrer_id = r1.referred_id
         JOIN members m ON m.id = r2.referred_id
         JOIN members u ON u.id = r1.referred_id
         WHERE r1.referrer_id = ?
         ORDER BY m.created_at DESC
         LIMIT 100`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT r.id, r.referrer_id, r.referred_id, r.self_referral_reason,
                r.instant_amount_ngn, r.instant_paid_as, r.created_at,
                m1.full_name AS referrer_name, m1.member_code AS referrer_code,
                m2.full_name AS referred_name, m2.member_code AS referred_code
         FROM referrals r
         JOIN members m1 ON m1.id = r.referrer_id
         JOIN members m2 ON m2.id = r.referred_id
         WHERE r.is_self_referral = 1 AND (r.referrer_id = ? OR r.referred_id = ?)
         ORDER BY r.created_at DESC`,
      )
      .bind(memberId, memberId)
      .all(),
    db
      .prepare(
        `SELECT COALESCE(SUM(delta_ngn), 0) AS total
         FROM credit_ledger
         WHERE member_id = ? AND entry_type = 'team_drip'`,
      )
      .bind(memberId)
      .first<{ total: number }>(),
    db
      .prepare(
        `SELECT id, bank_code, account_number, account_name, linked_at
         FROM member_bank_history
         WHERE member_id = ?
         ORDER BY linked_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    typeof member.account_number === "string" && member.account_number.trim()
      ? db
          .prepare(
            `SELECT id AS member_id, member_code, full_name, status, bank_name, account_number, account_name
             FROM members
             WHERE id != ? AND account_number = ?
             LIMIT 20`,
          )
          .bind(memberId, member.account_number.trim())
          .all<Record<string, unknown>>()
      : Promise.resolve({ results: [] as Record<string, unknown>[] }),
    db
      .prepare(
        `SELECT DISTINCT m.id AS member_id, m.member_code, m.full_name, m.status,
                m.bank_name, h2.account_number, h2.account_name
         FROM member_bank_history h1
         JOIN member_bank_history h2 ON h2.account_number = h1.account_number AND h2.member_id != h1.member_id
         JOIN members m ON m.id = h2.member_id
         WHERE h1.member_id = ?
         LIMIT 20`,
      )
      .bind(memberId)
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT id, reference, purpose, from_tier, target_tier, amount_ngn, status, verified_at, created_at
         FROM payment_transactions
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, amount_ngn, bank_code, bank_name, account_number, account_name,
                status, requires_manual_review, scheduled_batch_date,
                korapay_reference, reviewed_at, review_note, paid_at, created_at
         FROM payout_requests
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, principal_ngn, bonus_credits_ngn, status, locked_at, unlocks_at, released_at, created_at
         FROM growth_locks
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, amount_ngn, fee_ngn, bank_code, bank_name, account_number,
                account_name, status, korapay_reference, requested_at, paid_at
         FROM capital_refunds
         WHERE member_id = ?
         ORDER BY requested_at DESC
         LIMIT 20`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
         FROM cash_ledger
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
         FROM credit_ledger
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_count,
           SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last_7d_count
         FROM daily_contributions
         WHERE member_id = ?`,
      )
      .bind(sevenDaysAgoIso, memberId)
      .first<{ total_count: number; last_7d_count: number }>(),
    db
      .prepare(
        `SELECT id, action_type, wat_date, wat_week, credits_earned_ngn, note, created_at
         FROM daily_contributions
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 30`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT COUNT(*) AS active_sessions
         FROM sessions
         WHERE member_id = ? AND expires_at > ?`,
      )
      .bind(memberId, nowIso)
      .first<{ active_sessions: number }>(),
    db.prepare(`SELECT * FROM member_funnel_state WHERE member_id = ?`).bind(memberId).first(),
    db
      .prepare(
        `SELECT
           COALESCE(from_step, step_name) AS step_name,
           COUNT(*) AS visits,
           ROUND(AVG(CASE WHEN step_duration_ms IS NOT NULL AND step_duration_ms >= 0 THEN step_duration_ms END)) AS avg_duration_ms,
           COALESCE(SUM(CASE WHEN step_duration_ms IS NOT NULL AND step_duration_ms >= 0 THEN step_duration_ms ELSE 0 END), 0) AS total_duration_ms,
           SUM(CASE WHEN direction = 'back' THEN 1 ELSE 0 END) AS back_exits
         FROM member_telemetry_events
         WHERE member_id = ? AND COALESCE(from_step, step_name) IS NOT NULL
         GROUP BY COALESCE(from_step, step_name)`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT id, flow_session_id, attempt_id, seq, event_name, category, direction,
                step_name, from_step, to_step, step_number, step_duration_ms,
                time_since_open_ms, device_class, viewport, referrer_path,
                metadata_json, client_ts, created_at
         FROM member_telemetry_events
         WHERE ${eventsWhere.join(" AND ")}
         ORDER BY created_at ${eventsOrder}, seq ${eventsOrder}
         LIMIT ?`,
      )
      .bind(...eventsParams)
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
    db
      .prepare(
        `SELECT n.id, n.member_id, n.operator_id, n.category, n.note, n.created_at,
                m.full_name AS operator_name
         FROM operator_member_notes n
         JOIN members m ON m.id = n.operator_id
         WHERE n.member_id = ?
         ORDER BY n.created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
    db
      .prepare(
        `SELECT a.id, a.operator_id, a.action, a.target_id, a.details_json, a.created_at,
                m.full_name AS operator_name
         FROM operator_audit_log a
         JOIN members m ON m.id = a.operator_id
         WHERE a.target_id = ?
         ORDER BY a.created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all(),
  ]);

  const level1 = level1Res.results ?? [];
  const level2 = level2Res.results ?? [];
  const selfReferralFlags = selfRefFlagsRes.results ?? [];
  const instantCashEarnedNgn = level1.reduce((sum, r) => {
    return r.instant_paid_as === "cash" ? sum + Number(r.instant_amount_ngn ?? 0) : sum;
  }, 0);

  // Deduplicate shared bank matches across current & historical links
  const sharedMatchMap = new Map<string, Record<string, unknown>>();
  for (const row of sharedBankCurrentRes.results ?? []) {
    const key = `${String(row.member_id)}:${String(row.account_number)}`;
    sharedMatchMap.set(key, { ...row, match_source: "current" });
  }
  for (const row of sharedBankHistoryRes.results ?? []) {
    const key = `${String(row.member_id)}:${String(row.account_number)}`;
    if (!sharedMatchMap.has(key)) {
      sharedMatchMap.set(key, { ...row, match_source: "history" });
    }
  }

  return c.json({
    member: {
      ...member,
      active_sessions_count: Number(sessionsRow?.active_sessions ?? 0),
    },
    upline: upline ?? null,
    referrals: {
      stats: {
        level1Count: level1.length,
        level2Count: level2.length,
        selfReferralCount: selfReferralFlags.length,
        instantCashEarnedNgn,
        teamDripCreditsNgn: Number(teamDripRow?.total ?? 0),
      },
      level1,
      level2,
      selfReferralFlags,
    },
    bankHistory: bankHistoryRes.results ?? [],
    sharedBankMatches: Array.from(sharedMatchMap.values()),
    finances: {
      payments: paymentsRes.results ?? [],
      payouts: payoutsRes.results ?? [],
      growthLocks: growthLocksRes.results ?? [],
      refunds: refundsRes.results ?? [],
      cashLedger: cashLedgerRes.results ?? [],
      creditLedger: creditLedgerRes.results ?? [],
    },
    activity: {
      totalContributions: Number(contribCountsRow?.total_count ?? 0),
      contributionsLast7d: Number(contribCountsRow?.last_7d_count ?? 0),
      recentContributions: recentContribRes.results ?? [],
    },
    telemetry: {
      funnelState: funnelState ?? null,
      stepDwellBreakdown: stepDwellRes.results ?? [],
      events: telemetryEventsRes.results ?? [],
      inquiries: inquiriesRes.results ?? [],
    },
    notes: notesRes.results ?? [],
    auditLog: auditLogRes.results ?? [],
  });
});

/**
 * GET /api/operator/users/:memberId/telemetry
 * Paginated/filterable telemetry event stream + session summaries & step dwell for a single member.
 */
operatorUsersRoutes.get("/:memberId/telemetry", async (c) => {
  const db = c.env.DB;
  const memberId = c.req.param("memberId");
  const order = c.req.query("order") === "asc" ? "asc" : "desc";
  const limit = parseIntParam(c.req.query("limit"), 250, 1, 500);
  const offset = parseIntParam(c.req.query("offset"), 0, 0, 50_000);
  const category = (c.req.query("category") ?? "").trim();
  const sessionId = (c.req.query("sessionId") ?? "").trim();
  const step = (c.req.query("step") ?? "").trim();

  const detail = await getMemberTelemetryDetail(db, memberId, {
    limit,
    order,
    category: category && VALID_CATEGORIES.has(category) ? category : null,
    sessionId: sessionId || null,
    step: step || null,
  });

  return c.json({
    ...detail,
    total: detail.totalEventCount,
    limit,
    offset,
  });
});

/**
 * GET /api/operator/users/:memberId/inquiries/:inquiryId/voice
 * Streams a recorded activation inquiry voice note securely without bloating detail JSON payloads.
 */
operatorUsersRoutes.get("/:memberId/inquiries/:inquiryId/voice", async (c) => {
  const db = c.env.DB;
  const memberId = c.req.param("memberId");
  const inquiryId = c.req.param("inquiryId");

  const row = await getMemberInquiryVoice(db, memberId, inquiryId);

  if (!row || !row.voice_data_url) {
    return c.json({ error: "Voice note not found." }, 404);
  }

  const match = /^data:([^;,]+);base64,(.+)$/.exec(row.voice_data_url);
  if (!match) {
    return c.json({ error: "Voice note audio format is unavailable." }, 422);
  }

  const rawMime = (row.voice_mime || match[1] || "").toLowerCase().split(";")[0].trim();
  const safeMime = ALLOWED_VOICE_MIMES.has(rawMime) ? rawMime : "audio/webm";

  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": safeMime,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return c.json({ error: "Voice note could not be decoded." }, 422);
  }
});
