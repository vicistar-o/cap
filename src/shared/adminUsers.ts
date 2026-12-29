import type { AgeBracket, CircleType, ContributionActionType, TierId } from "./tiers";
import type { MemberRole, MemberStatus, PhysicalCardStatus } from "./types";
import type { TelemetryCategory } from "./telemetry";

export const ADMIN_USER_STATUSES = [
  "all",
  "active",
  "pending_payment",
  "suspended",
  "refunded",
] as const;
export type AdminUserStatusFilter = (typeof ADMIN_USER_STATUSES)[number];

export const ADMIN_USER_TIERS = ["all", "starter", "agent", "elder"] as const;
export type AdminUserTierFilter = (typeof ADMIN_USER_TIERS)[number];

export const ADMIN_USER_ROLES = ["all", "member", "operator"] as const;
export type AdminUserRoleFilter = (typeof ADMIN_USER_ROLES)[number];

export const ADMIN_BANK_FILTERS = ["all", "verified", "unverified", "missing"] as const;
export type AdminBankFilter = (typeof ADMIN_BANK_FILTERS)[number];

export const ADMIN_FUNNEL_STAGES = [
  "all",
  "none",
  "started",
  "bank",
  "notif",
  "commitment",
  "level",
  "checkout",
  "payment_verify",
] as const;
export type AdminFunnelStageFilter = (typeof ADMIN_FUNNEL_STAGES)[number];

export const ADMIN_SELF_REF_FILTERS = ["all", "flagged", "clean"] as const;
export type AdminSelfRefFilter = (typeof ADMIN_SELF_REF_FILTERS)[number];

export const ADMIN_TRI_STATE_FILTERS = ["all", "yes", "no"] as const;
export type AdminTriStateFilter = (typeof ADMIN_TRI_STATE_FILTERS)[number];

export const ADMIN_USER_SORTS = [
  "newest",
  "oldest",
  "name_asc",
  "name_desc",
  "stake_desc",
  "cash_desc",
  "credits_desc",
  "last_seen_desc",
  "funnel_desc",
  "referrals_desc",
] as const;
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];

export const ADMIN_NOTE_CATEGORIES = [
  "general",
  "support",
  "verification",
  "payout",
  "fraud_review",
] as const;
export type AdminNoteCategory = (typeof ADMIN_NOTE_CATEGORIES)[number];

export interface AdminUserQueryParams {
  search?: string;
  status?: AdminUserStatusFilter;
  tier?: AdminUserTierFilter;
  role?: AdminUserRoleFilter;
  bankVerified?: AdminBankFilter;
  funnelStage?: AdminFunnelStageFilter;
  selfReferral?: AdminSelfRefFilter;
  hasInquiries?: AdminTriStateFilter;
  audioQualified?: AdminTriStateFilter;
  readerCompleted?: AdminTriStateFilter;
  state?: string;
  dateFrom?: string;
  dateTo?: string;
  minDepth?: number;
  maxDepth?: number;
  sort?: AdminUserSort;
  page?: number;
  pageSize?: number;
}

export interface AdminUserSummaryStats {
  totalMembers: number;
  activeMembers: number;
  pendingPaymentMembers: number;
  suspendedMembers: number;
  refundedMembers: number;
  operatorsCount: number;
  bankVerifiedCount: number;
  trackedTelemetryCount: number;
  flaggedSelfReferralMembers: number;
  totalCashBalanceNgn: number;
  totalCreditBalanceNgn: number;
  totalStakesNgn: number;
}

export interface AdminUserPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminUserListItem {
  id: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  email: string | null;
  gender: "female" | "male" | null;
  birth_year: number | null;
  birth_month: number | null;
  age_bracket: AgeBracket;
  city_state: string;
  state_of_residence: string | null;
  circle_type: CircleType;
  tier: TierId;
  status: MemberStatus;
  role: MemberRole;
  capital_stake_ngn: number;
  referral_code: string;
  referred_by_id: string | null;
  cash_balance_ngn: number;
  locked_cash_ngn: number;
  credit_balance_ngn: number;
  bank_name: string | null;
  account_name: string | null;
  bank_verified: number;
  account_last4: string | null;
  physical_card_status: PhysicalCardStatus;
  payout_preference: "bank" | "wallet" | null;
  alert_channel: "whatsapp" | "sms" | "email" | null;
  activated_at: string | null;
  created_at: string;
  updated_at: string;
  level1_referrals_count: number;
  self_referral_flags_count: number;
  inquiry_count: number;
  max_step_reached: string | null;
  max_step_depth: number | null;
  current_step: string | null;
  last_event_name: string | null;
  total_events: number | null;
  total_sessions: number | null;
  total_back_navigations: number | null;
  total_exit_attempts: number | null;
  bank_verify_failures: number | null;
  reader_completed: number | null;
  audio_qualified: number | null;
  checkout_init_count: number | null;
  device_class: string | null;
  total_time_in_flow_ms: number | null;
  last_seen_at: string | null;
}

export interface AdminUserListResponse {
  users: AdminUserListItem[];
  pagination: AdminUserPagination;
  summary: AdminUserSummaryStats;
  availableStates: string[];
}

export interface AdminUserFunnelSnapshot {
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

export interface AdminMemberDetailProfile {
  id: string;
  member_code: string;
  phone_e164: string;
  phone_verified_at: string | null;
  full_name: string;
  email: string | null;
  gender: "female" | "male" | null;
  birth_year: number | null;
  birth_month: number | null;
  state_of_residence: string | null;
  age_bracket: AgeBracket;
  city_state: string;
  circle_type: CircleType;
  circle_name: string | null;
  business_name: string | null;
  business_category: string | null;
  directory_listed: number;
  directory_boost_until: string | null;
  tier: TierId;
  status: MemberStatus;
  role: MemberRole;
  capital_stake_ngn: number;
  referral_code: string;
  referred_by_id: string | null;
  cash_balance_ngn: number;
  locked_cash_ngn: number;
  credit_balance_ngn: number;
  payout_preference: "bank" | "wallet" | null;
  alert_channel: "whatsapp" | "sms" | "email" | null;
  alert_contact: string | null;
  bank_code: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  bank_verified: number;
  physical_card_status: PhysicalCardStatus;
  physical_card_address: string | null;
  activated_at: string | null;
  refund_eligible_at: string | null;
  created_at: string;
  updated_at: string;
  active_sessions_count: number;
  meta_fbclid?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
}

export interface AdminReferralPersonRef {
  id: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
  referral_code: string;
}

export interface AdminDownlineItem {
  id: string;
  referred_id: string;
  referrer_tier: TierId;
  referred_tier: TierId;
  is_self_referral: number;
  self_referral_reason: string | null;
  instant_amount_ngn: number;
  instant_paid_as: "cash" | "credits";
  instant_released_at: string | null;
  activity_bonus_ngn: number;
  activity_bonus_status: "locked" | "released" | "expired";
  activity_window_ends_at: string;
  activity_min_contributions: number;
  created_at: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
}

export interface AdminLevel2DownlineItem {
  id: string;
  member_code: string;
  full_name: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
  created_at: string;
  upline_name: string;
  upline_id: string;
}

export interface AdminSelfReferralFlagItem {
  id: string;
  referrer_id: string;
  referred_id: string;
  self_referral_reason: string | null;
  instant_amount_ngn: number;
  instant_paid_as: "cash" | "credits";
  created_at: string;
  referrer_name: string;
  referrer_code: string;
  referred_name: string;
  referred_code: string;
}

export interface AdminMemberBankHistoryItem {
  id: string;
  bank_code: string;
  account_number: string;
  account_name: string | null;
  linked_at: string;
}

export interface AdminSharedBankMatchItem {
  member_id: string;
  member_code: string;
  full_name: string;
  status: MemberStatus;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  match_source: "current" | "history";
}

export interface AdminPaymentTransactionItem {
  id: string;
  reference: string;
  purpose: "initial_stake" | "tier_upgrade";
  from_tier: string | null;
  target_tier: TierId;
  amount_ngn: number;
  status: "initialized" | "success" | "failed" | "needs_reconciliation";
  verified_at: string | null;
  created_at: string;
}

export interface AdminPayoutRequestItem {
  id: string;
  amount_ngn: number;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  status:
    | "queued_wednesday"
    | "pending_review"
    | "approved"
    | "processing"
    | "paid"
    | "failed"
    | "rejected";
  requires_manual_review: number;
  scheduled_batch_date: string;
  korapay_reference: string;
  reviewed_at: string | null;
  review_note: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface AdminGrowthLockItem {
  id: string;
  principal_ngn: number;
  bonus_credits_ngn: number;
  status: "active" | "matured";
  locked_at: string;
  unlocks_at: string;
  released_at: string | null;
  created_at: string;
}

export interface AdminCapitalRefundItem {
  id: string;
  amount_ngn: number;
  fee_ngn: number;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: "requested" | "processing" | "paid" | "failed";
  korapay_reference: string;
  requested_at: string;
  paid_at: string | null;
}

export interface AdminLedgerEntryItem {
  id: string;
  delta_ngn: number;
  balance_after_ngn: number;
  entry_type: string;
  reference_id: string | null;
  description: string;
  created_at: string;
}

export interface AdminContributionItem {
  id: string;
  action_type: ContributionActionType;
  wat_date: string;
  wat_week: string;
  credits_earned_ngn: number;
  note: string | null;
  created_at: string;
}

export interface AdminStepDwellItem {
  step_name: string;
  visits: number;
  avg_duration_ms: number | null;
  total_duration_ms: number;
  back_exits: number;
}

export interface AdminActivationInquiryItem {
  id: string;
  question: string;
  has_voice_note: number;
  voice_duration_sec: number;
  voice_mime: string | null;
  contact_info: string | null;
  source: string;
  created_at: string;
}

export interface AdminTelemetryEventItem {
  id: string;
  flow_session_id: string;
  attempt_id: string | null;
  seq: number;
  event_name: string;
  category: TelemetryCategory;
  direction: "forward" | "back" | "neutral" | null;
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
  client_ts: string;
  created_at: string;
}

export interface AdminOperatorNoteItem {
  id: string;
  member_id: string;
  operator_id: string;
  operator_name: string;
  category: AdminNoteCategory;
  note: string;
  created_at: string;
}

export interface AdminAuditLogItem {
  id: string;
  operator_id: string;
  operator_name: string;
  action: string;
  target_id: string | null;
  details_json: string | null;
  created_at: string;
}

export interface AdminUserDetailResponse {
  member: AdminMemberDetailProfile;
  upline: AdminReferralPersonRef | null;
  referrals: {
    stats: {
      level1Count: number;
      level2Count: number;
      selfReferralCount: number;
      instantCashEarnedNgn: number;
      teamDripCreditsNgn: number;
    };
    level1: AdminDownlineItem[];
    level2: AdminLevel2DownlineItem[];
    selfReferralFlags: AdminSelfReferralFlagItem[];
  };
  bankHistory: AdminMemberBankHistoryItem[];
  sharedBankMatches: AdminSharedBankMatchItem[];
  finances: {
    payments: AdminPaymentTransactionItem[];
    payouts: AdminPayoutRequestItem[];
    growthLocks: AdminGrowthLockItem[];
    refunds: AdminCapitalRefundItem[];
    cashLedger: AdminLedgerEntryItem[];
    creditLedger: AdminLedgerEntryItem[];
  };
  activity: {
    totalContributions: number;
    contributionsLast7d: number;
    recentContributions: AdminContributionItem[];
  };
  telemetry: {
    funnelState: AdminUserFunnelSnapshot | null;
    stepDwellBreakdown: AdminStepDwellItem[];
    events: AdminTelemetryEventItem[];
    inquiries: AdminActivationInquiryItem[];
  };
  notes: AdminOperatorNoteItem[];
  auditLog: AdminAuditLogItem[];
}

export interface AdminMemberTelemetryPageResponse {
  events: AdminTelemetryEventItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminActionStatusPayload {
  status: "active" | "suspended";
  note?: string;
}

export interface AdminActionRolePayload {
  role: MemberRole;
  note?: string;
}

export interface AdminActionBankPayload {
  action: "verify" | "unverify" | "reset";
  reason?: string;
  note?: string;
}

export interface AdminActionNotePayload {
  note: string;
  category?: AdminNoteCategory;
}

export interface AdminActionProfilePayload {
  cityState?: string;
  stateOfResidence?: string | null;
  directoryListed?: boolean;
  physicalCardStatus?: PhysicalCardStatus;
  physicalCardAddress?: string | null;
  note?: string;
}

export const FUNNEL_STAGE_OPTIONS: Array<{ value: AdminFunnelStageFilter; label: string }> = [
  { value: "all", label: "All Stages" },
  { value: "none", label: "Not Started" },
  { value: "started", label: "Started Flow" },
  { value: "bank", label: "Bank Setup" },
  { value: "notif", label: "Alerts Setup" },
  { value: "commitment", label: "Info & Audio" },
  { value: "level", label: "Level Select" },
  { value: "checkout", label: "Checkout" },
  { value: "payment_verify", label: "Payment Verify" },
];

export const ADMIN_SORT_OPTIONS: Array<{ value: AdminUserSort; label: string }> = [
  { value: "newest", label: "Newest Joined" },
  { value: "oldest", label: "Oldest Joined" },
  { value: "last_seen_desc", label: "Recently Active (Funnel)" },
  { value: "funnel_desc", label: "Deepest Funnel Step" },
  { value: "cash_desc", label: "Highest Cash Balance" },
  { value: "credits_desc", label: "Highest Credits" },
  { value: "stake_desc", label: "Highest Stake" },
  { value: "referrals_desc", label: "Most Referrals" },
  { value: "name_asc", label: "Name (A–Z)" },
  { value: "name_desc", label: "Name (Z–A)" },
];

const MEMBER_STATUS_LABELS: Record<MemberStatus, { label: string; tone: "emerald" | "gold" | "neutral" | "crimson" }> = {
  active: { label: "Active", tone: "emerald" },
  pending_payment: { label: "Pending Payment", tone: "gold" },
  suspended: { label: "Suspended", tone: "crimson" },
  refunded: { label: "Refunded", tone: "neutral" },
};

export function getMemberStatusLabel(status: MemberStatus | string) {
  return (
    MEMBER_STATUS_LABELS[status as MemberStatus] ?? {
      label: status.replace(/_/g, " "),
      tone: "neutral" as const,
    }
  );
}

export function getNoteCategoryLabel(category: AdminNoteCategory | string): {
  label: string;
  tone: "emerald" | "gold" | "neutral" | "crimson";
} {
  switch (category) {
    case "support":
      return { label: "Support", tone: "emerald" };
    case "verification":
      return { label: "Verification", tone: "gold" };
    case "payout":
      return { label: "Payout", tone: "gold" };
    case "fraud_review":
      return { label: "Fraud Review", tone: "crimson" };
    default:
      return { label: "General", tone: "neutral" };
  }
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  payout_approved: "Approved withdrawal",
  payout_rejected: "Declined withdrawal",
  payout_reconciled_paid: "Reconciled transfer (paid)",
  payout_reconciled_failed: "Reconciled transfer (failed)",
  job_run_maturity: "Ran lock maturity job",
  job_run_wednesday_batch: "Ran Wednesday payout batch",
  card_status_updated: "Updated physical card status",
  banks_directory_synced: "Synced bank directory",
  member_status_updated: "Updated member status",
  member_role_updated: "Updated member role",
  member_bank_reset: "Reset bank verification",
  member_bank_verified: "Verified member bank",
  member_bank_unverified: "Marked bank unverified",
  member_profile_updated: "Updated member profile",
  member_sessions_revoked: "Signed out all member sessions",
  member_note_added: "Added operator note",
  member_note_deleted: "Deleted operator note",
  system_config_updated: "Updated system config",
};

export function getAuditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action.replace(/_/g, " ");
}

export function formatLedgerEntryType(entryType: string): string {
  const map: Record<string, string> = {
    referral_instant: "Referral Cash Reward",
    referral_instant_self_guard: "Referral Credit (Review Guard)",
    referral_activity_bonus: "Referral Activity Credits",
    team_drip: "Team Circle Bonus",
    daily_contribution: "Daily Check-In Credits",
    slot_boost: "Extra Daily Slot",
    directory_boost: "Shop Spotlight Boost",
    growth_lock_principal: "Growth Lock Transfer",
    growth_lock_bonus: "Growth Lock Bonus Credits",
    growth_lock_matured: "Growth Lock Returned",
    payout_request: "Withdrawal Request",
    payout_refund: "Withdrawal Returned",
  };
  return map[entryType] ?? entryType.replace(/_/g, " ");
}
