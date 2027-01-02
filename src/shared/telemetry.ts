export const TELEMETRY_CATEGORIES = [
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
] as const;

export type TelemetryCategory = (typeof TELEMETRY_CATEGORIES)[number];

export const FUNNEL_STEPS = [
  "dashboard_view",
  "payout_method",
  "bank_entry",
  "bank_verifying",
  "bank_confirm",
  "notif_select",
  "notif_input",
  "notif_confirm",
  "commitment_info",
  "final_commitment",
  "level_select",
  "checkout",
  "payment_verify",
] as const;

export type FunnelStepName = (typeof FUNNEL_STEPS)[number];

export const FUNNEL_STEP_DEPTH: Record<string, number> = {
  dashboard_view: 0,
  payout_method: 1,
  bank_entry: 2,
  bank_verifying: 3,
  bank_confirm: 4,
  notif_select: 5,
  notif_input: 6,
  notif_confirm: 7,
  commitment_info: 8,
  final_commitment: 9,
  level_select: 10,
  checkout: 11,
  payment_verify: 12,
};

export const FUNNEL_STEP_LABELS: Record<string, string> = {
  dashboard_view: "Dashboard View",
  payout_method: "Payout Method",
  bank_entry: "Bank Entry",
  bank_verifying: "Bank Verification",
  bank_confirm: "Bank Confirmed",
  notif_select: "Alert Channel",
  notif_input: "Alert Contact",
  notif_confirm: "Alert Confirmed",
  commitment_info: "Program Info",
  final_commitment: "Final Step & Payment",
  level_select: "Level Selection",
  checkout: "Checkout",
  payment_verify: "Payment Verify",
};

export const FUNNEL_STEP_SHORT_LABELS: Record<string, string> = {
  dashboard_view: "Dashboard",
  payout_method: "Method",
  bank_entry: "Bank",
  bank_verifying: "Verify",
  bank_confirm: "Confirm",
  notif_select: "Channel",
  notif_input: "Contact",
  notif_confirm: "Alert OK",
  commitment_info: "Info",
  final_commitment: "Final",
  level_select: "Level",
  checkout: "Checkout",
  payment_verify: "Paid?",
};

export const TELEMETRY_CATEGORY_LABELS: Record<TelemetryCategory, string> = {
  page_view: "Page View",
  button_click: "Button Tap",
  funnel_step: "Funnel Step",
  navigation: "Navigation",
  form_choice: "Choice",
  form_input: "Input",
  verification: "Verification",
  form_confirm: "Confirmed",
  engagement: "Engagement",
  funnel_decision: "Decision",
  conversion: "Conversion",
  lead_question: "Question",
  payment: "Payment",
  error: "Error",
};

export const EVENT_NAME_LABELS: Record<string, string> = {
  viewed_unpaid_dashboard: "Viewed unpaid dashboard",
  clicked_choose_level_and_join_cta: "Tapped choose level CTA",
  activation_flow_opened: "Opened activation flow",
  closed_activation_flow: "Closed activation flow",
  viewed_step_payout_method: "Viewed payout method step",
  selected_payout_method: "Selected payout method",
  viewed_step_bank_entry: "Viewed bank entry step",
  opened_bank_picker: "Opened bank picker",
  searched_bank_list: "Searched bank list",
  selected_destination_bank: "Selected bank",
  completed_10_digit_account_entry: "Entered 10-digit account",
  started_bank_verification_lookup: "Started bank lookup",
  viewed_step_bank_verifying: "Verifying bank account",
  hardware_back_blocked_verifying: "Back press blocked during verify",
  bank_verification_succeeded: "Bank verification succeeded",
  bank_verification_failed: "Bank verification failed",
  server_bank_resolve_succeeded: "Server resolved bank account",
  server_bank_resolve_fallback: "Bank lookup fell back",
  server_bank_resolve_failed: "Server bank lookup failed",
  viewed_step_bank_confirm: "Viewed bank confirmation",
  confirmed_bank_payout_account: "Confirmed bank account",
  clicked_change_bank_account: "Changed bank account",
  viewed_step_notif_select: "Viewed alert channel step",
  chose_alert_channel: "Chose alert channel",
  viewed_step_notif_input: "Viewed alert contact step",
  entered_alert_contact: "Entered alert contact",
  alert_contact_validation_failed: "Alert contact invalid",
  viewed_step_notif_confirm: "Viewed alert confirmation",
  confirmed_alert_contact: "Confirmed alert contact",
  clicked_edit_alert_contact: "Edited alert contact",
  viewed_step_commitment_info: "Viewed program info step",
  compact_reading_gate_unlocked: "Compact reading gate ready",
  clicked_continue_from_compact_info: "Continued from compact info",
  opened_long_explainer_reader: "Opened full explainer reader",
  scrolled_long_explainer: "Scrolled explainer reader",
  long_explainer_gate_unlocked: "Explainer reading gate ready",
  tapped_locked_explainer_button_early: "Tapped continue before reading",
  clicked_continue_from_long_explainer: "Completed explainer reader",
  closed_long_explainer_reader: "Closed explainer reader",
  viewed_step_final_commitment: "Viewed audio briefing step",
  played_explainer_audio: "Played explainer audio",
  paused_explainer_audio: "Paused explainer audio",
  scrubbed_explainer_audio: "Scrubbed explainer audio",
  audio_qualified_98pct: "Audio reached 98% milestone",
  completed_explainer_audio: "Completed explainer audio",
  audio_playback_error: "Audio playback error",
  clicked_join_pay_after_audio: "Tapped pay after audio",
  clicked_join_pay_audio_disabled: "Tapped pay (audio off)",
  tapped_locked_audio_cta_to_play: "Tapped locked CTA to play audio",
  exit_prompt_intercepted_final_step: "Hesitated on final payment step",
  clicked_take_seat_and_join_cta: "Tapped join CTA",
  viewed_step_level_select: "Viewed level selection",
  selected_level_option: "Selected level option",
  clicked_level_card: "Tapped level card",
  viewed_checkout_panel: "Viewed checkout panel",
  stake_checkout_initialized: "Initialized stake checkout",
  stake_checkout_init_failed: "Checkout init failed",
  clicked_pay_korapay_inline: "Opened inline payment",
  clicked_pay_korapay_hosted: "Opened hosted payment",
  clicked_retry_checkout_link: "Retried checkout link",
  korapay_inline_completed: "Inline payment completed",
  korapay_inline_failed: "Inline payment failed",
  korapay_inline_closed: "Closed inline payment modal",
  korapay_inline_error: "Inline payment error",
  clicked_i_have_paid_verify: "Tapped I have paid",
  viewed_payment_verify_page: "Viewed payment verify page",
  payment_verify_result: "Payment verification result",
  clicked_payment_verify_go_dashboard: "Returned to dashboard after verify",
  clicked_payment_verify_view_card: "Opened member card after verify",
  clicked_payment_verify_retry: "Retried payment verification",
  clicked_payment_verify_return_level_select: "Returned to level selection",
  clicked_payment_verify_return_final_step: "Returned to payment step",
  navigated_back_ui: "Went back (UI button)",
  navigated_back_hardware: "Went back (device button)",
  exit_prompt_intercepted_ui: "Exit prompt shown (UI)",
  exit_prompt_intercepted_hardware: "Exit prompt shown (device back)",
  viewed_exit_intent_prompt: "Viewed exit prompt",
  clicked_exit_prompt_continue: "Chose to continue from exit prompt",
  clicked_exit_prompt_help: "Asked for help from exit prompt",
  clicked_exit_prompt_skip: "Skipped activation at exit prompt",
  selected_inquiry_mode: "Selected question format",
  recorded_inquiry_voice_note: "Recorded voice question",
  inquiry_submit_started: "Submitting question",
  inquiry_submitted_successfully: "Submitted question",
  inquiry_submit_failed: "Question submit failed",
  server_inquiry_saved: "Server saved inquiry",
  clicked_continue_from_inquiry: "Continued after question",
  clicked_skip_from_inquiry: "Skipped from question screen",
  navigated_back_from_inquiry: "Went back from question screen",
};

export const HIGH_FRICTION_EVENT_NAMES = [
  "bank_verification_failed",
  "server_bank_resolve_failed",
  "server_bank_resolve_fallback",
  "audio_playback_error",
  "alert_contact_validation_failed",
  "stake_checkout_init_failed",
  "korapay_inline_failed",
  "korapay_inline_error",
  "korapay_inline_closed",
  "inquiry_submit_failed",
  "exit_prompt_intercepted_ui",
  "exit_prompt_intercepted_hardware",
  "clicked_exit_prompt_skip",
  "clicked_skip_from_inquiry",
  "navigated_back_hardware",
  "hardware_back_blocked_verifying",
  "tapped_locked_explainer_button_early",
] as const;

export function getFunnelStepDepth(stepName: string | null | undefined): number {
  if (!stepName) return 0;
  return FUNNEL_STEP_DEPTH[stepName] ?? 0;
}

export function getFunnelStepLabel(stepName: string | null | undefined): string {
  if (!stepName) return "Not started";
  return FUNNEL_STEP_LABELS[stepName] ?? stepName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getFunnelStepShortLabel(stepName: string | null | undefined): string {
  if (!stepName) return "Start";
  return FUNNEL_STEP_SHORT_LABELS[stepName] ?? getFunnelStepLabel(stepName);
}

export function getTelemetryCategoryLabel(category: string | null | undefined): string {
  if (!category) return "Event";
  return TELEMETRY_CATEGORY_LABELS[category as TelemetryCategory] ?? category.replace(/_/g, " ");
}

export function formatTelemetryEventLabel(eventName: string | null | undefined): string {
  if (!eventName) return "Unknown event";
  const mapped = EVENT_NAME_LABELS[eventName];
  if (mapped) return mapped;
  return eventName
    .replace(/^server_/, "Server: ")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

export function maskAccountLast4(accountNumber: string | null | undefined): string | null {
  if (!accountNumber) return null;
  const digits = accountNumber.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

/** Mask phone numbers or emails before storing in telemetry metadata */
export function maskContactPreview(raw: string | null | undefined, channel?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (channel === "email" || trimmed.includes("@")) {
    const [local = "", domain = ""] = trimmed.split("@");
    if (!domain) return `${trimmed.slice(0, 2)}***`;
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length <= 4) return `${digits}***`;
  return `${digits.slice(0, 4)}***${digits.slice(-2)}`;
}

export interface TelemetryEventInput {
  id: string;
  flowSessionId: string;
  attemptId?: string | null;
  seq: number;
  eventName: string;
  category: TelemetryCategory;
  direction?: "forward" | "back" | "neutral";
  stepName?: string | null;
  fromStep?: string | null;
  toStep?: string | null;
  stepNumber?: number | null;
  stepDurationMs?: number | null;
  timeSinceOpenMs?: number | null;
  deviceClass?: "mobile" | "tablet" | "desktop" | null;
  viewport?: string | null;
  referrerPath?: string | null;
  metadata?: Record<string, unknown>;
  clientTs?: string;
}

export interface TelemetryBatchPayload {
  events: TelemetryEventInput[];
}

export interface MemberFunnelStateRow {
  member_id: string;
  last_flow_session_id: string | null;
  last_attempt_id: string | null;
  last_event_name: string | null;
  last_category: string | null;
  current_step: string | null;
  max_step_reached: string | null;
  max_step_depth: number;
  total_events: number;
  total_sessions: number;
  total_flow_opens: number;
  total_back_navigations: number;
  total_hardware_backs: number;
  total_exit_attempts: number;
  total_skips: number;
  total_inquiries_submitted: number;
  payout_method: string | null;
  bank_name: string | null;
  bank_code: string | null;
  account_last4: string | null;
  bank_verified: number;
  verified_account_name: string | null;
  bank_verify_attempts: number;
  bank_verify_failures: number;
  notif_channel: string | null;
  contact_preview: string | null;
  reader_opened_count: number;
  reader_max_scroll_pct: number;
  reader_early_locked_taps: number;
  reader_completed: number;
  audio_play_count: number;
  audio_pause_count: number;
  audio_scrub_count: number;
  audio_max_position_sec: number;
  audio_error_count: number;
  audio_qualified: number;
  last_selected_tier: string | null;
  checkout_init_count: number;
  checkout_open_count: number;
  last_payment_reference: string | null;
  last_payment_status: string | null;
  device_class: string | null;
  last_viewport: string | null;
  total_time_in_flow_ms: number;
  first_seen_at: string;
  last_seen_at: string;
  updated_at: string;
}

export interface TelemetryEventRow {
  id: string;
  flow_session_id: string;
  attempt_id: string | null;
  seq: number;
  event_name: string;
  category: string;
  direction: string | null;
  step_name: string | null;
  from_step: string | null;
  to_step: string | null;
  step_number: number | null;
  step_duration_ms: number | null;
  time_since_open_ms: number | null;
  device_class: string | null;
  viewport: string | null;
  referrer_path: string | null;
  metadata_json: string;
  metadata?: Record<string, unknown>;
  client_ts: string;
  created_at: string;
}

export interface ActivationInquirySummary {
  id: string;
  member_id?: string;
  full_name?: string;
  member_code?: string;
  question: string;
  has_voice_note: number;
  voice_duration_sec: number;
  voice_mime: string | null;
  contact_info: string | null;
  source: string;
  created_at: string;
}

export interface TelemetrySessionSummary {
  flowSessionId: string;
  startedAt: string;
  lastEventAt: string;
  eventCount: number;
  maxStepReached: string | null;
  maxStepDepth: number;
  durationMs: number;
  deviceClass: string | null;
  viewport: string | null;
  errorCount: number;
  backCount: number;
  exitCount: number;
}

export interface TelemetryStepDwell {
  step: FunnelStepName;
  depth: number;
  label: string;
  shortLabel: string;
  reached: boolean;
  visits: number;
  totalDwellMs: number;
  avgDwellMs: number | null;
  maxDwellMs: number | null;
}

export interface MemberTelemetryDetailResponse {
  funnelState: MemberFunnelStateRow | null;
  events: TelemetryEventRow[];
  totalEventCount: number;
  sessions: TelemetrySessionSummary[];
  stepDwell: TelemetryStepDwell[];
  inquiries: ActivationInquirySummary[];
}

export interface TelemetryFunnelBucket {
  step: FunnelStepName;
  depth: number;
  label: string;
  shortLabel: string;
  reachedMembers: number;
  stoppedMembers: number;
  conversionFromStartPct: number;
  conversionFromPrevPct: number;
  dropoffPct: number;
  avgDwellMs: number | null;
  eventCount: number;
}

export interface TelemetryRecentEventItem {
  id: string;
  member_id: string;
  full_name: string;
  member_code: string;
  member_status: string;
  event_name: string;
  category: string;
  direction: string | null;
  step_name: string | null;
  from_step: string | null;
  to_step: string | null;
  step_duration_ms: number | null;
  device_class: string | null;
  created_at: string;
}

export interface TelemetryInsightsResponse {
  windowDays: number | null;
  generatedAt: string;
  totals: {
    trackedMembers: number;
    activeConvertedMembers: number;
    totalEvents: number;
    totalSessions: number;
    totalFlowOpens: number;
    backNavigations: number;
    hardwareBacks: number;
    exitAttempts: number;
    skips: number;
    inquiriesSubmitted: number;
    bankVerifiedMembers: number;
    bankVerifyAttempts: number;
    bankVerifyFailures: number;
    bankVerifyFailureRatePct: number;
    readerOpenedMembers: number;
    readerCompletedMembers: number;
    readerEarlyLockedTaps: number;
    audioPlayCount: number;
    audioQualifiedMembers: number;
    audioErrorCount: number;
    audioScrubCount: number;
    checkoutInitCount: number;
    checkoutOpenCount: number;
    avgTimeInFlowMs: number | null;
  };
  funnel: TelemetryFunnelBucket[];
  deviceBreakdown: Array<{ deviceClass: string; members: number; pct: number }>;
  payoutMethodBreakdown: Array<{ method: string; members: number; pct: number }>;
  notifChannelBreakdown: Array<{ channel: string; members: number; pct: number }>;
  topFrictionEvents: Array<{
    eventName: string;
    category: string;
    label: string;
    count: number;
    uniqueMembers: number;
  }>;
  recentEvents: TelemetryRecentEventItem[];
  recentHighFriction: TelemetryRecentEventItem[];
  recentInquiries: ActivationInquirySummary[];
}
