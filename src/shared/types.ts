import type { MetaTrackingAdminConfig, MetaTrackingPublicConfig } from "./meta";
import type { AgeBracket, CircleType, ContributionActionType, CreditStoreItemType, TierId } from "./tiers";

export type MemberStatus = "pending_payment" | "active" | "refunded" | "suspended";
export type MemberRole = "member" | "operator";
export type PhysicalCardStatus = "not_applicable" | "eligible" | "requested" | "dispatched" | "delivered";

export interface MemberPublicProfile {
  id: string;
  member_code: string;
  full_name: string;
  age_bracket: AgeBracket;
  city_state: string;
  circle_type: CircleType;
  circle_name: string | null;
  business_name: string | null;
  business_category: string | null;
  tier: TierId;
  referral_code: string;
  directory_boost_until: string | null;
  activated_at: string | null;
}

export interface MemberMe {
  id: string;
  member_code: string;
  phone_e164: string;
  phone_verified_at: string | null;
  full_name: string;
  email: string | null;
  gender?: "female" | "male" | null;
  birth_year?: number | null;
  birth_month?: number | null;
  state_of_residence?: string | null;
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
}

export interface PublicOverviewResponse {
  weeklyProof: {
    weekKey: string;
    totalPaidNgn: number;
    membersPaidCount: number;
    nextWednesdayDate: string;
  };
  elderSlots: {
    used: number;
    max: number;
    remaining: number;
  };
  totals: {
    activeMembers: number;
    totalStakesNgn: number;
    totalDrawPrizesPaidNgn?: number;
  };
  recentPaidBatches: Array<{
    id: string;
    displayName: string;
    city: string;
    tier: TierId;
    amountNgn: number;
    paidAt: string;
  }>;
  latestWeeklyWinners?: DrawWinnerItem[];
  korapayPayoutLive: boolean;
}

export interface DrawWinnerItem {
  id: string;
  draw_id: string;
  member_display_name: string;
  member_tier: TierId;
  member_city: string;
  rank: number;
  prize_ngn: number;
  payout_note: string | null;
  created_at: string;
}

export interface DrawItem {
  id: string;
  draw_type: "weekly" | "monthly_grand";
  period_key: string;
  title: string;
  prize_pool_ngn: number;
  status: "open" | "completed";
  executed_at: string | null;
  created_at: string;
  winners: DrawWinnerItem[];
}

export interface DashboardSummary {
  member: MemberMe;
  elderSlotsRemaining: number;
  todayWat: string;
  weekKeyWat: string;
  nextWednesdayWat: string;
  contributions: {
    usedToday: number;
    baseSlotsToday: number;
    boostSlotsToday: number;
    totalSlotsToday: number;
    actionsToday: Array<{
      id: string;
      action_type: ContributionActionType;
      credits_earned_ngn: number;
      note: string | null;
      created_at: string;
    }>;
    thisWeekCount: number;
    weeklyDrawEligible?: boolean;
    extraDrawTicketsThisWeek?: number;
  };
  referrals: {
    verifiedCount: number;
    selfReferralCount: number;
    pendingActivityBonusCount?: number;
    recoveryTarget: number;
    totalInstantCashEarnedNgn: number;
    totalInstantCreditsEarnedNgn: number;
    totalActivityCreditsEarnedNgn?: number;
    totalTeamDripCreditsNgn: number;
  };
  drawWinsCount?: number;
  growthLockEligibility: {
    eligible: boolean;
    reason: string;
  };
  refund?: {
    daysRemaining: number;
    eligible: boolean;
    eligibleDate: string | null;
    feeNgn: number;
    pendingRefund: {
      id: string;
      amount_ngn: number;
      status: string;
      requested_at: string;
    } | null;
  };
}

export interface CircleTreeResponse {
  level1Total: number;
  level2Total: number;
  teamDripTotalNgn: number;
  level1: Array<{
    id: string;
    full_name: string;
    member_code: string;
    tier: TierId;
    status: MemberStatus;
    city_state: string;
    is_self_referral: number;
    self_referral_reason: string | null;
    instant_amount_ngn: number;
    instant_paid_as: "cash" | "credits";
    activity_bonus_ngn?: number;
    activity_bonus_status?: "locked" | "released" | "expired";
    activity_window_ends_at?: string;
    activity_min_contributions?: number;
    contributions_in_window?: number;
    created_at: string;
  }>;
  level2: Array<{
    id: string;
    full_name: string;
    tier: TierId;
    status: MemberStatus;
    city_state: string;
    upline_name: string;
    created_at: string;
  }>;
  teamDripLedger: Array<{
    id: string;
    delta_ngn: number;
    description: string;
    created_at: string;
  }>;
}

export interface WalletResponse {
  member: MemberMe;
  nextWednesdayWat: string;
  growthLockEligibility: { eligible: boolean; reason: string };
  refund?: { daysRemaining: number; eligible: boolean; eligibleDate: string | null; feeNgn: number };
  payouts: Array<{
    id: string;
    amount_ngn: number;
    bank_name: string;
    account_number: string;
    status: string;
    requires_manual_review: number;
    scheduled_batch_date: string;
    korapay_reference: string;
    created_at: string;
    paid_at: string | null;
  }>;
  growthLocks: Array<{
    id: string;
    principal_ngn: number;
    bonus_credits_ngn: number;
    status: string;
    unlocks_at: string;
  }>;
  cashLedger: Array<{ id: string; delta_ngn: number; balance_after_ngn: number; description: string; created_at: string }>;
  creditLedger: Array<{ id: string; delta_ngn: number; balance_after_ngn: number; description: string; created_at: string }>;
  refunds?: Array<{ id: string; amount_ngn: number; fee_ngn: number; status: string; requested_at: string }>;
}

export interface DrawsResponse {
  currentWeekKey: string;
  weeklyPrizesNgn: number[];
  monthlyGrandPrizeNgn: number;
  minContributionsRequired: number;
  draws: DrawItem[];
}

export interface OperatorOverview {
  metrics: {
    activeMembers: number;
    elderSlotsUsed: number;
    elderSlotsMax: number;
    totalStakesNgn: number;
    totalPaidNgn: number;
    totalPaidCount: number;
    queuedPayoutsNgn: number;
    queuedPayoutsCount: number;
    activeGrowthLocksNgn: number;
    activeGrowthLocksCount: number;
    netReserveEstimateNgn: number;
  };
  pendingReviews: Array<{
    id: string;
    full_name: string;
    member_code: string;
    tier: TierId;
    amount_ngn: number;
    bank_name: string;
    account_number: string;
    korapay_reference: string;
    created_at: string;
  }>;
  processingPayouts: Array<{
    id: string;
    full_name: string;
    amount_ngn: number;
    bank_name: string;
    account_number: string;
    korapay_reference: string;
    created_at: string;
  }>;
  pendingRefunds?: Array<{
    id: string;
    full_name: string;
    member_code: string;
    amount_ngn: number;
    bank_name: string;
    account_number: string;
    status: string;
    requested_at: string;
  }>;
  elderCards: Array<{
    id: string;
    member_code: string;
    full_name: string;
    city_state: string;
    physical_card_status: PhysicalCardStatus;
    physical_card_address: string | null;
  }>;
  selfReferralAudit: Array<{
    id: string;
    referrer_name: string;
    referred_name: string;
    self_referral_reason: string;
    instant_amount_ngn: number;
    instant_paid_as: "cash" | "credits";
    created_at: string;
  }>;
  recentAuditLog: Array<{
    id: string;
    action: string;
    target_id: string | null;
    details_json: string | null;
    operator_name: string;
    created_at: string;
  }>;
}

export interface InlineCheckoutPayload {
  publicKey: string;
  reference: string;
  amountNgn: number;
  currency: "NGN";
  customerName: string;
  customerEmail: string;
  narration: string;
  notificationUrl: string;
  metadata: Record<string, string>;
}

export interface KorapayStatus {
  ok: boolean;
  httpStatus: number;
  message: string;
  publicKeyOk: boolean;
  publicKeyMessage: string;
  secretKeyOk: boolean;
  ngnAvailable?: number;
  ngnPending?: number;
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  korapayPayoutLive: boolean;
  webhookUrl: string;
  verifiedWebhooksCount: number;
}

export interface TierConfigEditable {
  id: TierId;
  name: string;
  tagline: string;
  credential: string;
  stakeNgn: number;
  referralInstantCashNgn: number;
  referralActivityCreditsNgn: number;
  recoveryReferrals: number;
  dailySlots: number;
  drawWeight?: number;
  drawLabel?: string;
  growthLockMinReferrals: number;
  growthLockLabel: string;
  teamDripCreditsNgn: number;
  maxSlots: number | null;
  stakeFlowDrawPct?: number;
  stakeFlowReservePct: number;
  stakeFlowOpsPct: number;
}

export interface ContributionActionConfigEditable {
  id: ContributionActionType;
  label: string;
  description: string;
  creditsNgn: number;
}

export interface CreditStoreConfigEditable {
  id: CreditStoreItemType;
  name: string;
  description: string;
  effectLabel: string;
  costCreditsNgn: number;
}

export interface SystemRulesConfig {
  elderMaxSlots: number;
  minPayoutNgn: number;
  manualReviewThresholdNgn: number;
  activityBonusWindowDays?: number;
  activityBonusMinContributions?: number;
  weeklyDrawMinContributions?: number;
  weeklyDrawPrizesNgn?: [number, number, number];
  monthlyGrandPrizeNgn?: number;
  growthLockDays: number;
  growthLockBonusRate: number;
  minGrowthLockNgn: number;
  capitalRefundDays: number;
  capitalRefundFeeNgn: number;
}

export interface ActivationFlowConfig {
  textEnabled: boolean;
  compactTextEnabled: boolean;
  audioEnabled: boolean;
  audioUrl: string;
  anchorPriceNgn: number;
}

export interface RecentMemberPaymentItem {
  id: string;
  reference: string;
  purpose: "initial_stake" | "tier_upgrade";
  target_tier: TierId;
  amount_ngn: number;
  verified_at: string | null;
  created_at: string;
}

export interface SystemConfigBundle {
  rules: SystemRulesConfig;
  tiers: Record<TierId, TierConfigEditable>;
  contributionActions: Record<ContributionActionType, ContributionActionConfigEditable>;
  creditStore: Record<CreditStoreItemType, CreditStoreConfigEditable>;
  activationFlow: ActivationFlowConfig;
  metaTracking: MetaTrackingPublicConfig;
  metaTrackingAdmin?: MetaTrackingAdminConfig;
  publicBaseUrl?: string;
  updatedAt: string | null;
}
