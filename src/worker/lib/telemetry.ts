import { z } from "zod";
import {
  TELEMETRY_CATEGORIES,
  getFunnelStepDepth,
  maskAccountLast4,
  maskContactPreview,
  type TelemetryEventInput,
} from "../../shared/telemetry";

export const telemetryEventInputSchema = z.object({
  id: z.string().min(4).max(80),
  flowSessionId: z.string().min(4).max(80),
  attemptId: z.string().max(80).nullable().optional(),
  seq: z.number().int().min(0).max(1_000_000),
  eventName: z.string().min(1).max(100).regex(/^[a-z0-9_]+$/),
  category: z.enum(TELEMETRY_CATEGORIES),
  direction: z.enum(["forward", "back", "neutral"]).optional().default("neutral"),
  stepName: z.string().max(60).nullable().optional(),
  fromStep: z.string().max(60).nullable().optional(),
  toStep: z.string().max(60).nullable().optional(),
  stepNumber: z.number().int().min(0).max(30).nullable().optional(),
  stepDurationMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  timeSinceOpenMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  deviceClass: z.enum(["mobile", "tablet", "desktop"]).nullable().optional(),
  viewport: z.string().max(24).nullable().optional(),
  referrerPath: z.string().max(120).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  clientTs: z.string().max(40).optional(),
});

export const telemetryBatchSchema = z.object({
  events: z.array(telemetryEventInputSchema).min(1).max(50),
});

const FORBIDDEN_META_KEYS = new Set([
  "password",
  "pin",
  "pin_hash",
  "token",
  "secret",
  "authorization",
  "cookie",
  "accountnumber",
  "account_number",
  "phone",
  "phone_e164",
  "email",
  "voicedataurl",
  "voice_data_url",
  "alertcontact",
  "alert_contact",
  "notifcontact",
  "notif_contact",
]);

function sanitizeMetaValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return undefined;
  if (value === null || value === undefined) return value;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.slice(0, 240);
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeMetaValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      if (FORBIDDEN_META_KEYS.has(k.toLowerCase())) continue;
      const cleaned = sanitizeMetaValue(v, depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return String(value).slice(0, 120);
}

export function sanitizeTelemetryMetadata(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const sanitized = sanitizeMetaValue(raw) as Record<string, unknown>;
  try {
    const serialized = JSON.stringify(sanitized);
    if (serialized.length <= 4096) return sanitized;
  } catch {
    return {};
  }
  return { truncated: true };
}

function asString(value: unknown, maxLen = 120): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.round(value));
}

function sanitizeLocalPath(path: string | null | undefined): string | null {
  if (!path) return null;
  const clean = path.split("?")[0].split("#")[0].trim();
  return clean.startsWith("/") ? clean.slice(0, 120) : null;
}

/**
 * Ingest a batch of member telemetry events idempotently into D1 and update the
 * member's live materialized `member_funnel_state` snapshot atomically.
 */
export async function ingestMemberTelemetryBatch(
  db: D1Database,
  memberId: string,
  events: TelemetryEventInput[],
  userAgent?: string | null,
): Promise<{ accepted: number; skippedDuplicates: number }> {
  if (events.length === 0) return { accepted: 0, skippedDuplicates: 0 };

  const nowIso = new Date().toISOString();
  const ua = userAgent ? userAgent.slice(0, 220) : null;

  // Deduplicate within the incoming batch itself first
  const uniqueMap = new Map<string, TelemetryEventInput>();
  for (const evt of events) {
    if (!uniqueMap.has(evt.id)) uniqueMap.set(evt.id, evt);
  }
  const uniqueEvents = Array.from(uniqueMap.values()).sort((a, b) => a.seq - b.seq);

  // Check which event IDs already exist so retries never double-count state metrics
  const ids = uniqueEvents.map((e) => e.id);
  const placeholders = ids.map(() => "?").join(",");
  const existingRes = await db
    .prepare(`SELECT id FROM member_telemetry_events WHERE id IN (${placeholders})`)
    .bind(...ids)
    .all<{ id: string }>();
  const existingSet = new Set((existingRes.results ?? []).map((r) => r.id));
  const freshEvents = uniqueEvents.filter((e) => !existingSet.has(e.id));

  if (freshEvents.length === 0) {
    return { accepted: 0, skippedDuplicates: events.length };
  }

  // Read current materialized state so we preserve max_step_depth and session count accurately
  const prevState = await db
    .prepare(
      `SELECT last_flow_session_id, max_step_reached, max_step_depth,
              reader_max_scroll_pct, audio_max_position_sec,
              bank_verified, reader_completed, audio_qualified
       FROM member_funnel_state WHERE member_id = ?`,
    )
    .bind(memberId)
    .first<{
      last_flow_session_id: string | null;
      max_step_reached: string | null;
      max_step_depth: number;
      reader_max_scroll_pct: number;
      audio_max_position_sec: number;
      bank_verified: number;
      reader_completed: number;
      audio_qualified: number;
    }>();

  let lastFlowSessionId = prevState?.last_flow_session_id ?? null;
  let lastAttemptId: string | null = null;
  let lastEventName: string | null = null;
  let lastCategory: string | null = null;
  let currentStep: string | null = null;
  let maxStepReached = prevState?.max_step_reached ?? null;
  let maxStepDepth = Number(prevState?.max_step_depth ?? 0);

  let sessionsDelta = 0;
  let flowOpensDelta = 0;
  let backNavDelta = 0;
  let hardwareBackDelta = 0;
  let exitAttemptDelta = 0;
  let skipDelta = 0;
  let inquiryDelta = 0;
  let bankVerifyAttemptsDelta = 0;
  let bankVerifyFailuresDelta = 0;
  let readerOpenedDelta = 0;
  let readerMaxScrollPct = Number(prevState?.reader_max_scroll_pct ?? 0);
  let readerEarlyLockedDelta = 0;
  let readerCompleted = Number(prevState?.reader_completed ?? 0);
  let audioPlayDelta = 0;
  let audioPauseDelta = 0;
  let audioScrubDelta = 0;
  let audioMaxPosSec = Number(prevState?.audio_max_position_sec ?? 0);
  let audioErrorDelta = 0;
  let audioQualified = Number(prevState?.audio_qualified ?? 0);
  let checkoutInitDelta = 0;
  let checkoutOpenDelta = 0;
  let timeInFlowDelta = 0;

  let payoutMethod: string | null = null;
  let bankName: string | null = null;
  let bankCode: string | null = null;
  let accountLast4: string | null = null;
  let bankVerified = Number(prevState?.bank_verified ?? 0);
  let verifiedAccountName: string | null = null;
  let notifChannel: string | null = null;
  let contactPreview: string | null = null;
  let lastSelectedTier: string | null = null;
  let lastPaymentRef: string | null = null;
  let lastPaymentStatus: string | null = null;
  let deviceClass: string | null = null;
  let lastViewport: string | null = null;

  const stmts: D1PreparedStatement[] = [];

  for (const evt of freshEvents) {
    const meta = sanitizeTelemetryMetadata(evt.metadata);
    const clientTs = evt.clientTs || nowIso;
    const stepName = evt.stepName ?? evt.toStep ?? null;
    const refPath = sanitizeLocalPath(evt.referrerPath);
    const stepDepth = getFunnelStepDepth(stepName);

    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO member_telemetry_events (
            id, member_id, flow_session_id, attempt_id, seq, event_name, category,
            direction, step_name, from_step, to_step, step_number,
            step_duration_ms, time_since_open_ms, device_class, viewport,
            referrer_path, user_agent, metadata_json, client_ts, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          evt.id,
          memberId,
          evt.flowSessionId,
          evt.attemptId ?? null,
          evt.seq,
          evt.eventName,
          evt.category,
          evt.direction ?? "neutral",
          stepName,
          evt.fromStep ?? null,
          evt.toStep ?? null,
          evt.stepNumber ?? (stepDepth > 0 ? stepDepth : null),
          evt.stepDurationMs ?? null,
          evt.timeSinceOpenMs ?? null,
          evt.deviceClass ?? null,
          evt.viewport ?? null,
          refPath,
          ua,
          JSON.stringify(meta),
          clientTs,
          nowIso,
        ),
    );

    if (evt.flowSessionId !== lastFlowSessionId) {
      sessionsDelta++;
      lastFlowSessionId = evt.flowSessionId;
    }
    if (evt.attemptId) lastAttemptId = evt.attemptId;
    lastEventName = evt.eventName;
    lastCategory = evt.category;
    if (stepName) {
      currentStep = stepName;
      if (stepDepth >= maxStepDepth && stepDepth > 0) {
        maxStepDepth = stepDepth;
        maxStepReached = stepName;
      } else if (!maxStepReached) {
        maxStepReached = stepName;
      }
    }
    if (evt.deviceClass) deviceClass = evt.deviceClass;
    if (evt.viewport) lastViewport = evt.viewport;
    if (evt.stepDurationMs && evt.stepDurationMs > 0 && evt.fromStep && evt.fromStep !== "dashboard_view") {
      timeInFlowDelta += Math.min(evt.stepDurationMs, 30 * 60 * 1000);
    }

    // Aggregate counters & latest known field snapshots from safe metadata
    switch (evt.eventName) {
      case "activation_flow_opened":
        flowOpensDelta++;
        break;
      case "navigated_back_ui":
        backNavDelta++;
        break;
      case "navigated_back_hardware":
        backNavDelta++;
        hardwareBackDelta++;
        break;
      case "exit_prompt_intercepted_ui":
      case "exit_prompt_intercepted_hardware":
        exitAttemptDelta++;
        break;
      case "clicked_exit_prompt_skip":
      case "clicked_skip_from_inquiry":
        skipDelta++;
        break;
      case "inquiry_submitted_successfully":
        inquiryDelta++;
        break;
      case "started_bank_verification_lookup":
        bankVerifyAttemptsDelta++;
        break;
      case "bank_verification_failed":
        bankVerifyFailuresDelta++;
        break;
      case "bank_verification_succeeded":
        bankVerified = 1;
        break;
      case "opened_long_explainer_reader":
        readerOpenedDelta++;
        break;
      case "tapped_locked_explainer_button_early":
        readerEarlyLockedDelta++;
        break;
      case "clicked_continue_from_compact_info":
      case "clicked_continue_from_long_explainer":
        readerCompleted = 1;
        break;
      case "played_explainer_audio":
        audioPlayDelta++;
        break;
      case "paused_explainer_audio":
        audioPauseDelta++;
        break;
      case "scrubbed_explainer_audio":
        audioScrubDelta++;
        break;
      case "audio_playback_error":
        audioErrorDelta++;
        break;
      case "audio_qualified_98pct":
      case "completed_explainer_audio":
        audioQualified = 1;
        break;
      case "stake_checkout_initialized":
        checkoutInitDelta++;
        break;
      case "clicked_pay_korapay_inline":
      case "clicked_pay_korapay_hosted":
        checkoutOpenDelta++;
        break;
      default:
        break;
    }

    const mPayout = asString(meta.payout_method, 20);
    if (mPayout === "bank" || mPayout === "wallet") payoutMethod = mPayout;

    const mBankName = asString(meta.bank_name, 100);
    if (mBankName) bankName = mBankName;

    const mBankCode = asString(meta.bank_code, 20);
    if (mBankCode) bankCode = mBankCode;

    const mLast4 = asString(meta.account_number_last4, 4);
    if (mLast4) accountLast4 = maskAccountLast4(mLast4) ?? mLast4;

    if (meta.has_verified_account === true) bankVerified = 1;
    const mAccName = asString(meta.verified_account_name, 140);
    if (mAccName) verifiedAccountName = mAccName;

    const mNotif = asString(meta.notif_channel, 20);
    if (mNotif === "whatsapp" || mNotif === "sms" || mNotif === "email") notifChannel = mNotif;

    const mContact = asString(meta.contact_preview, 80);
    if (mContact) contactPreview = mContact;

    const mScroll = asNumber(meta.scroll_percent);
    if (mScroll !== null && mScroll > readerMaxScrollPct) {
      readerMaxScrollPct = Math.min(100, mScroll);
    }

    const mAudioPos = asNumber(meta.position_seconds) ?? asNumber(meta.seek_position_seconds);
    if (mAudioPos !== null && mAudioPos > audioMaxPosSec) {
      audioMaxPosSec = mAudioPos;
    }

    const mTier = asString(meta.selected_tier, 20) ?? asString(meta.target_tier, 20);
    if (mTier === "starter" || mTier === "agent" || mTier === "elder") lastSelectedTier = mTier;

    const mRef = asString(meta.reference, 80);
    if (mRef) lastPaymentRef = mRef;

    const mPayStatus = asString(meta.payment_status, 30);
    if (mPayStatus) lastPaymentStatus = mPayStatus;
  }

  // Upsert live member funnel state atomically in the same batch
  stmts.push(
    db
      .prepare(
        `INSERT INTO member_funnel_state (
          member_id, last_flow_session_id, last_attempt_id, last_event_name, last_category,
          current_step, max_step_reached, max_step_depth,
          total_events, total_sessions, total_flow_opens,
          total_back_navigations, total_hardware_backs, total_exit_attempts,
          total_skips, total_inquiries_submitted,
          payout_method, bank_name, bank_code, account_last4, bank_verified, verified_account_name,
          bank_verify_attempts, bank_verify_failures,
          notif_channel, contact_preview,
          reader_opened_count, reader_max_scroll_pct, reader_early_locked_taps, reader_completed,
          audio_play_count, audio_pause_count, audio_scrub_count, audio_max_position_sec,
          audio_error_count, audio_qualified,
          last_selected_tier, checkout_init_count, checkout_open_count,
          last_payment_reference, last_payment_status,
          device_class, last_viewport, total_time_in_flow_ms,
          first_seen_at, last_seen_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?,
          ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?,
          ?, ?, ?,
          ?, ?,
          ?, ?, ?,
          ?, ?, ?
        )
        ON CONFLICT(member_id) DO UPDATE SET
          last_flow_session_id = excluded.last_flow_session_id,
          last_attempt_id = COALESCE(excluded.last_attempt_id, member_funnel_state.last_attempt_id),
          last_event_name = excluded.last_event_name,
          last_category = excluded.last_category,
          current_step = COALESCE(excluded.current_step, member_funnel_state.current_step),
          max_step_reached = CASE
            WHEN excluded.max_step_depth >= member_funnel_state.max_step_depth THEN excluded.max_step_reached
            ELSE member_funnel_state.max_step_reached
          END,
          max_step_depth = MAX(member_funnel_state.max_step_depth, excluded.max_step_depth),
          total_events = member_funnel_state.total_events + excluded.total_events,
          total_sessions = member_funnel_state.total_sessions + excluded.total_sessions,
          total_flow_opens = member_funnel_state.total_flow_opens + excluded.total_flow_opens,
          total_back_navigations = member_funnel_state.total_back_navigations + excluded.total_back_navigations,
          total_hardware_backs = member_funnel_state.total_hardware_backs + excluded.total_hardware_backs,
          total_exit_attempts = member_funnel_state.total_exit_attempts + excluded.total_exit_attempts,
          total_skips = member_funnel_state.total_skips + excluded.total_skips,
          total_inquiries_submitted = member_funnel_state.total_inquiries_submitted + excluded.total_inquiries_submitted,
          payout_method = COALESCE(excluded.payout_method, member_funnel_state.payout_method),
          bank_name = COALESCE(excluded.bank_name, member_funnel_state.bank_name),
          bank_code = COALESCE(excluded.bank_code, member_funnel_state.bank_code),
          account_last4 = COALESCE(excluded.account_last4, member_funnel_state.account_last4),
          bank_verified = MAX(member_funnel_state.bank_verified, excluded.bank_verified),
          verified_account_name = COALESCE(excluded.verified_account_name, member_funnel_state.verified_account_name),
          bank_verify_attempts = member_funnel_state.bank_verify_attempts + excluded.bank_verify_attempts,
          bank_verify_failures = member_funnel_state.bank_verify_failures + excluded.bank_verify_failures,
          notif_channel = COALESCE(excluded.notif_channel, member_funnel_state.notif_channel),
          contact_preview = COALESCE(excluded.contact_preview, member_funnel_state.contact_preview),
          reader_opened_count = member_funnel_state.reader_opened_count + excluded.reader_opened_count,
          reader_max_scroll_pct = MAX(member_funnel_state.reader_max_scroll_pct, excluded.reader_max_scroll_pct),
          reader_early_locked_taps = member_funnel_state.reader_early_locked_taps + excluded.reader_early_locked_taps,
          reader_completed = MAX(member_funnel_state.reader_completed, excluded.reader_completed),
          audio_play_count = member_funnel_state.audio_play_count + excluded.audio_play_count,
          audio_pause_count = member_funnel_state.audio_pause_count + excluded.audio_pause_count,
          audio_scrub_count = member_funnel_state.audio_scrub_count + excluded.audio_scrub_count,
          audio_max_position_sec = MAX(member_funnel_state.audio_max_position_sec, excluded.audio_max_position_sec),
          audio_error_count = member_funnel_state.audio_error_count + excluded.audio_error_count,
          audio_qualified = MAX(member_funnel_state.audio_qualified, excluded.audio_qualified),
          last_selected_tier = COALESCE(excluded.last_selected_tier, member_funnel_state.last_selected_tier),
          checkout_init_count = member_funnel_state.checkout_init_count + excluded.checkout_init_count,
          checkout_open_count = member_funnel_state.checkout_open_count + excluded.checkout_open_count,
          last_payment_reference = COALESCE(excluded.last_payment_reference, member_funnel_state.last_payment_reference),
          last_payment_status = COALESCE(excluded.last_payment_status, member_funnel_state.last_payment_status),
          device_class = COALESCE(excluded.device_class, member_funnel_state.device_class),
          last_viewport = COALESCE(excluded.last_viewport, member_funnel_state.last_viewport),
          total_time_in_flow_ms = member_funnel_state.total_time_in_flow_ms + excluded.total_time_in_flow_ms,
          last_seen_at = excluded.last_seen_at,
          updated_at = excluded.updated_at`,
      )
      .bind(
        memberId,
        lastFlowSessionId,
        lastAttemptId,
        lastEventName,
        lastCategory,
        currentStep,
        maxStepReached,
        maxStepDepth,
        freshEvents.length,
        Math.max(0, sessionsDelta),
        flowOpensDelta,
        backNavDelta,
        hardwareBackDelta,
        exitAttemptDelta,
        skipDelta,
        inquiryDelta,
        payoutMethod,
        bankName,
        bankCode,
        accountLast4,
        bankVerified,
        verifiedAccountName,
        bankVerifyAttemptsDelta,
        bankVerifyFailuresDelta,
        notifChannel,
        contactPreview,
        readerOpenedDelta,
        readerMaxScrollPct,
        readerEarlyLockedDelta,
        readerCompleted,
        audioPlayDelta,
        audioPauseDelta,
        audioScrubDelta,
        audioMaxPosSec,
        audioErrorDelta,
        audioQualified,
        lastSelectedTier,
        checkoutInitDelta,
        checkoutOpenDelta,
        lastPaymentRef,
        lastPaymentStatus,
        deviceClass,
        lastViewport,
        timeInFlowDelta,
        nowIso,
        nowIso,
        nowIso,
      ),
  );

  await db.batch(stmts);

  return {
    accepted: freshEvents.length,
    skippedDuplicates: events.length - freshEvents.length,
  };
}

/** Authoritative server-side telemetry helper (non-blocking, safe on critical endpoints) */
export async function recordServerTelemetryEvent(
  db: D1Database,
  memberId: string,
  eventName: string,
  category: TelemetryEventInput["category"],
  opts: {
    stepName?: string;
    direction?: "forward" | "back" | "neutral";
    metadata?: Record<string, unknown>;
  } = {},
): Promise<void> {
  try {
    await ingestMemberTelemetryBatch(db, memberId, [
      {
        id: `srv-${crypto.randomUUID()}`,
        flowSessionId: `server-${memberId.slice(0, 8)}`,
        seq: 0,
        eventName,
        category,
        direction: opts.direction ?? "neutral",
        stepName: opts.stepName ?? null,
        metadata: opts.metadata,
        clientTs: new Date().toISOString(),
      },
    ]);
  } catch {
    // Telemetry must never break a live member action
  }
}

export { maskContactPreview };
