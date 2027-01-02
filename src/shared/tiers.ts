export type TierId = "starter" | "agent" | "elder";

export interface TierConfig {
  id: TierId;
  name: string;
  tagline: string;
  stakeNgn: number;
  credential: string;
  referralInstantCashNgn: number;
  referralActivityCreditsNgn: number;
  referralTotalNgn: number;
  recoveryReferrals: number;
  dailySlots: number;
  drawWeight: number;
  drawLabel: string;
  growthLockMinReferrals: number;
  growthLockLabel: string;
  teamDripCreditsNgn: number;
  refundDays: number;
  maxSlots: number | null;
  accentColor: string;
  highlights: string[];
}

export const TIERS: Record<TierId, TierConfig> = {
  starter: {
    id: "starter",
    name: "Starter",
    tagline: "Begin your circle with dignity",
    stakeNgn: 11000,
    credential: "Digital card",
    referralInstantCashNgn: 6000,
    referralActivityCreditsNgn: 0,
    referralTotalNgn: 6000,
    recoveryReferrals: 3,
    dailySlots: 1,
    drawWeight: 1,
    drawLabel: "Direct cash payouts",
    growthLockMinReferrals: 3,
    growthLockLabel: "At 3+ referrals",
    teamDripCreditsNgn: 0,
    refundDays: 90,
    maxSlots: null,
    accentColor: "#2D6A57",
    highlights: [
      "₦11,000 working capital stake — clear rules and Wednesday payouts",
      "₦6,000 direct cash reward per verified referral",
      "1 daily contribution slot for credits",
      "Digital Agent Member Card for WhatsApp",
    ],
  },
  agent: {
    id: "agent",
    name: "Agent",
    tagline: "Guide your circle and grow together",
    stakeNgn: 45000,
    credential: "Digital card + certificate",
    referralInstantCashNgn: 12000,
    referralActivityCreditsNgn: 0,
    referralTotalNgn: 12000,
    recoveryReferrals: 4,
    dailySlots: 3,
    drawWeight: 2,
    drawLabel: "Direct cash payouts",
    growthLockMinReferrals: 1,
    growthLockLabel: "At 1+ referral",
    teamDripCreditsNgn: 1000,
    refundDays: 90,
    maxSlots: null,
    accentColor: "#0E4B3A",
    highlights: [
      "Official Digital Card + Printable Certificate",
      "₦12,000 direct cash reward per verified referral",
      "3 daily contribution slots for faster credits",
      "Team bonus: ₦1,000 credits when a friend you invited earns",
    ],
  },
  elder: {
    id: "elder",
    name: "Elder",
    tagline: "Founding honor. Priority rotation. Limited to 200.",
    stakeNgn: 90000,
    credential: "Physical card + certificate",
    referralInstantCashNgn: 18000,
    referralActivityCreditsNgn: 0,
    referralTotalNgn: 18000,
    recoveryReferrals: 5,
    dailySlots: 6,
    drawWeight: 3,
    drawLabel: "Elder seat (direct cash payouts)",
    growthLockMinReferrals: 0,
    growthLockLabel: "Immediate",
    teamDripCreditsNgn: 1000,
    refundDays: 90,
    maxSlots: 200,
    accentColor: "#B6862C",
    highlights: [
      "Physical Elder Card delivered + Official Certificate",
      "₦18,000 direct cash reward per verified referral",
      "6 daily contribution slots — highest daily habit reward",
      "Immediate 30-day Growth Lock (+10% credits) eligibility",
    ],
  },
};

export const TIER_ORDER: TierId[] = ["starter", "agent", "elder"];

export function getTierRank(tier: TierId): number {
  return TIER_ORDER.indexOf(tier);
}

/**
 * Sustainable referral reward tier rule:
 * Always caps referral payout at the lower of the referrer's tier and the joining friend's tier
 * so incoming stakes always cover direct cash referral payouts and payout & stability reserves.
 */
export function getEffectiveReferralTier(referrerTier: TierId, referredTier: TierId): TierId {
  return getTierRank(referrerTier) <= getTierRank(referredTier) ? referrerTier : referredTier;
}

export function getUpgradeCost(fromTier: TierId, toTier: TierId): number {
  if (getTierRank(toTier) <= getTierRank(fromTier)) {
    return 0;
  }
  return TIERS[toTier].stakeNgn - TIERS[fromTier].stakeNgn;
}

export function getAvailableUpgrades(fromTier: TierId): Array<{ tier: TierConfig; costNgn: number }> {
  return TIER_ORDER.filter((t) => getTierRank(t) > getTierRank(fromTier)).map((t) => ({
    tier: TIERS[t],
    costNgn: getUpgradeCost(fromTier, t),
  }));
}

export type ContributionActionType = "checkin" | "share" | "refer_action";

export const CONTRIBUTION_ACTIONS: Record<
  ContributionActionType,
  { id: ContributionActionType; label: string; description: string; creditsNgn: number }
> = {
  checkin: {
    id: "checkin",
    label: "Daily Check-In",
    description: "Mark your presence with the circle today.",
    creditsNgn: 150,
  },
  share: {
    id: "share",
    label: "Share WhatsApp Poster",
    description: "Share your invitation card or weekly proof with your circle.",
    creditsNgn: 200,
  },
  refer_action: {
    id: "refer_action",
    label: "Follow Up With a Friend",
    description: "Introduce a trusted friend, church member, or trader.",
    creditsNgn: 250,
  },
};

export type CreditStoreItemType = "slot_boost" | "directory_boost";

export const CREDIT_STORE_ITEMS: Record<
  CreditStoreItemType,
  {
    id: CreditStoreItemType;
    name: string;
    description: string;
    costCreditsNgn: number;
    effectLabel: string;
  }
> = {
  slot_boost: {
    id: "slot_boost",
    name: "Contribution Slot Boost",
    description: "Adds 2 extra contribution slots for today.",
    costCreditsNgn: 500,
    effectLabel: "+2 slots today",
  },
  directory_boost: {
    id: "directory_boost",
    name: "Directory Shop Boost",
    description: "Features your name or shop at the top of the directory for 7 days.",
    costCreditsNgn: 1000,
    effectLabel: "Featured for 7 days",
  },
};

export const PROGRAM_RULES = {
  ELDER_MAX_SLOTS: 200,
  MIN_PAYOUT_NGN: 2000,
  MANUAL_REVIEW_THRESHOLD_NGN: 20000,
  ACTIVITY_BONUS_WINDOW_DAYS: 7,
  ACTIVITY_BONUS_MIN_CONTRIBUTIONS: 3,
  WEEKLY_DRAW_MIN_CONTRIBUTIONS: 3,
  WEEKLY_DRAW_PRIZES_NGN: [25000, 10000, 5000] as readonly number[],
  MONTHLY_GRAND_PRIZE_NGN: 50000,
  GROWTH_LOCK_DAYS: 30,
  GROWTH_LOCK_BONUS_RATE: 0.1,
  MIN_GROWTH_LOCK_NGN: 2000,
  CAPITAL_REFUND_DAYS: 90,
  CAPITAL_REFUND_FEE_NGN: 0,
  TEAM_DRIP_CREDITS_NGN: 1000,
} as const;

export const CIRCLE_TYPES = [
  { id: "church", label: "Church / Faith Group" },
  { id: "market", label: "Market Association" },
  { id: "retiree", label: "Retirees Circle" },
  { id: "trade", label: "Trade / Artisans Union" },
  { id: "community", label: "Family / Community Group" },
] as const;

export type CircleType = (typeof CIRCLE_TYPES)[number]["id"];

export const AGE_BRACKETS = [
  { id: "51-59", label: "51 – 59 years" },
  { id: "60-69", label: "60 – 69 years" },
  { id: "70+", label: "70+ years (Senior Elder)" },
] as const;

export type AgeBracket = (typeof AGE_BRACKETS)[number]["id"];

export function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₦${safe.toLocaleString("en-NG")}`;
}

export interface StakeFlowConfigSlice {
  stakeNgn: number;
  referralInstantCashNgn: number;
  referralActivityCreditsNgn: number;
  stakeFlowDrawPct?: number;
  stakeFlowReservePct?: number;
  stakeFlowOpsPct?: number;
}

export function getStakeFlowBreakdown(tierId: TierId, liveTier?: StakeFlowConfigSlice) {
  const fallback = TIERS[tierId];
  const stakeNgn = liveTier?.stakeNgn ?? fallback.stakeNgn;
  const instantCash = liveTier?.referralInstantCashNgn ?? fallback.referralInstantCashNgn;
  const activityCredits = liveTier?.referralActivityCreditsNgn ?? fallback.referralActivityCreditsNgn;
  const drawPct = (liveTier?.stakeFlowDrawPct ?? 0) / 100;
  const reservePct = (liveTier?.stakeFlowReservePct ?? 80) / 100;
  const drawPoolAndOps = Math.max(0, stakeNgn - instantCash);
  const drawShare = Math.round(drawPoolAndOps * drawPct);
  const refundReserve = Math.round(drawPoolAndOps * reservePct);
  const operationsAndCards = Math.max(0, drawPoolAndOps - drawShare - refundReserve);
  return {
    stakeNgn,
    instantCash,
    activityCredits,
    drawShare,
    refundReserve,
    operationsAndCards,
    note:
      "Every stake funds direct cash referral payouts, digital/physical credentials, daily habit credits, and a ring-fenced payout & stability reserve.",
  };
}
