import { PROGRAM_RULES, TIERS, formatNgn, type TierId } from "./tiers";
import type { SystemConfigBundle } from "./types";

export type StatusTone = "emerald" | "gold" | "neutral" | "crimson";

export interface HumanStatus {
  label: string;
  tone: StatusTone;
}

const PAYOUT_STATUS_MAP: Record<string, HumanStatus> = {
  queued_wednesday: { label: "Scheduled for Wednesday", tone: "gold" },
  pending_review: { label: "Under Review (24–48 hrs)", tone: "gold" },
  approved: { label: "Approved for Wednesday", tone: "emerald" },
  processing: { label: "Sending to Bank", tone: "gold" },
  paid: { label: "Paid to Bank", tone: "emerald" },
  failed: { label: "Transfer Failed (Returned)", tone: "crimson" },
  rejected: { label: "Declined (Returned)", tone: "crimson" },
};

const CARD_STATUS_MAP: Record<string, HumanStatus> = {
  not_applicable: { label: "Digital Card", tone: "neutral" },
  eligible: { label: "Ready to Order", tone: "gold" },
  requested: { label: "Delivery Requested", tone: "gold" },
  dispatched: { label: "On the Way", tone: "emerald" },
  delivered: { label: "Delivered", tone: "emerald" },
};

const REFUND_STATUS_MAP: Record<string, HumanStatus> = {
  requested: { label: "Requested", tone: "gold" },
  processing: { label: "Sending to Bank", tone: "gold" },
  paid: { label: "Refund Paid", tone: "emerald" },
  failed: { label: "Failed (Retry Needed)", tone: "crimson" },
};

export function getPayoutStatusLabel(status: string): HumanStatus {
  return PAYOUT_STATUS_MAP[status] ?? { label: status.replace(/_/g, " "), tone: "neutral" };
}

export function getBonusStatusLabel(
  status: string,
  _opts?: { windowDays?: number; minContributions?: number },
): HumanStatus {
  if (status === "released") return { label: "Paid Directly in Cash", tone: "emerald" };
  if (status === "locked") return { label: "Processing", tone: "gold" };
  if (status === "expired") return { label: "Not Eligible", tone: "neutral" };
  return { label: status, tone: "neutral" };
}

export function getCardStatusLabel(status: string): HumanStatus {
  return CARD_STATUS_MAP[status] ?? { label: status, tone: "neutral" };
}

export function getLockStatusLabel(status: string, lockDays: number = PROGRAM_RULES.GROWTH_LOCK_DAYS): HumanStatus {
  if (status === "active") return { label: `Active (${lockDays}-Day)`, tone: "gold" };
  if (status === "matured") return { label: "Returned to Cash", tone: "emerald" };
  return { label: status, tone: "neutral" };
}

export function getRefundStatusLabel(status: string): HumanStatus {
  return REFUND_STATUS_MAP[status] ?? { label: status, tone: "neutral" };
}

export function buildWhatsAppUrl(message: string, phoneE164?: string): string {
  const digits = phoneE164 ? phoneE164.replace(/\D/g, "") : "";
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

function getLiveTierNumbers(tier: TierId, config?: SystemConfigBundle | null) {
  const live = config?.tiers[tier];
  const fallback = TIERS[tier];
  const stakeNgn = live?.stakeNgn ?? fallback.stakeNgn;
  const instantCash = live?.referralInstantCashNgn ?? fallback.referralInstantCashNgn;
  const activityCredits = live?.referralActivityCreditsNgn ?? fallback.referralActivityCreditsNgn;
  return {
    name: live?.name ?? fallback.name,
    stakeNgn,
    instantCash,
    activityCredits,
    totalReward: instantCash + activityCredits,
    recoveryReferrals: live?.recoveryReferrals ?? fallback.recoveryReferrals,
    teamDripCreditsNgn: live?.teamDripCreditsNgn ?? fallback.teamDripCreditsNgn,
  };
}

/** Tier-accurate personal invitation message for WhatsApp (live DB config aware; zero Starter duplication) */
export function buildInviteMessage(params: {
  fullName: string;
  tier: TierId;
  referralCode: string;
  inviteUrl: string;
  config?: SystemConfigBundle | null;
}): string {
  const starter = getLiveTierNumbers("starter", params.config);
  const t = getLiveTierNumbers(params.tier, params.config);
  const recoveryTotal = formatNgn(t.recoveryReferrals * t.totalReward);

  const lines = [
    `Greetings! I joined the Community Agent Program as ${t.name} — a dignified cooperation circle for Nigerians aged 51 and above.`,
    "One hand washes the other. Yours never leaves empty.",
    "",
  ];

  if (params.tier === "starter") {
    lines.push(
      `Join at ${t.name} (${formatNgn(t.stakeNgn)}) and earn ${formatNgn(t.totalReward)} direct cash per verified friend (${recoveryTotal} total across ${t.recoveryReferrals} referrals).`,
    );
  } else {
    lines.push(
      `Join from ${formatNgn(starter.stakeNgn)} and earn ${formatNgn(starter.totalReward)} direct cash for every person you guide in.`,
      `Or join my ${t.name} level (${formatNgn(t.stakeNgn)}) and earn up to ${formatNgn(t.totalReward)} direct cash per verified ${t.name} member (${recoveryTotal} total across ${t.recoveryReferrals} referrals).`,
    );
  }

  lines.push("", `My referral code: ${params.referralCode}`, `Join here: ${params.inviteUrl}`);
  return lines.join("\n");
}

export function buildPosterMessage(params: {
  fullName: string;
  referralCode: string;
  inviteUrl: string;
  config?: SystemConfigBundle | null;
}): string {
  const s = getLiveTierNumbers("starter", params.config);
  const a = getLiveTierNumbers("agent", params.config);
  const e = getLiveTierNumbers("elder", params.config);
  const elderMax = params.config?.rules.elderMaxSlots ?? PROGRAM_RULES.ELDER_MAX_SLOTS;

  const agentDrip = a.teamDripCreditsNgn > 0 ? ` + ${formatNgn(a.teamDripCreditsNgn)} team bonus` : "";
  const elderDrip = e.teamDripCreditsNgn > 0 ? ` + ${formatNgn(e.teamDripCreditsNgn)} team bonus` : "";

  return [
    "COMMUNITY AGENT PROGRAM",
    '"The hand that works. The hand that earns."',
    "",
    "One hand washes the other. Yours never leaves empty.",
    "",
    `• ${s.name}: ${formatNgn(s.stakeNgn)} working stake → ${formatNgn(s.totalReward)} direct cash per referral`,
    `• ${a.name}: ${formatNgn(a.stakeNgn)} working stake → up to ${formatNgn(a.totalReward)} direct cash${agentDrip}`,
    `• ${e.name}: ${formatNgn(e.stakeNgn)} working stake → up to ${formatNgn(e.totalReward)} direct cash${elderDrip} (limited to ${elderMax})`,
    "",
    "Real Wednesday money · Open numbers anyone can check",
    `Invited by ${params.fullName} (${params.referralCode})`,
    params.inviteUrl,
  ].join("\n");
}

export function buildIntroScript(params: {
  tier: TierId;
  referralCode: string;
  config?: SystemConfigBundle | null;
}): string {
  const s = getLiveTierNumbers("starter", params.config);
  const t = getLiveTierNumbers(params.tier, params.config);
  return `Good day my friend. I want to share something respectful and straightforward with you called the Community Agent Program. It is built for people our age — traders, retirees, church and market leaders. One hand washes the other, and yours never leaves empty. You can join from ${formatNgn(s.stakeNgn)} and earn real Wednesday money — ${formatNgn(s.totalReward)} direct cash — for every verified person you guide in. I chose ${t.name} myself (${formatNgn(t.stakeNgn)}). Use my code ${params.referralCode} when you check it out.`;
}

export function buildProofScript(params: {
  tier: TierId;
  referralCode: string;
  inviteUrl: string;
  config?: SystemConfigBundle | null;
  verifiedCount?: number;
  totalInstantCashEarnedNgn?: number;
}): string {
  const t = getLiveTierNumbers(params.tier, params.config);
  const count = params.verifiedCount ?? 0;
  const cashEarned = params.totalInstantCashEarnedNgn ?? 0;

  if (count >= 1 && cashEarned > 0) {
    const friendWord = count === 1 ? "1 verified friend" : `${count} verified friends`;
    return `I joined as ${t.name} (${formatNgn(t.stakeNgn)}). I guided ${friendWord} in and earned ${formatNgn(cashEarned)} direct cash. Come join me with code ${params.referralCode}: ${params.inviteUrl}`;
  }

  return `I just joined the Community Agent Program as ${t.name} (${formatNgn(t.stakeNgn)}). Clear rules, real Wednesday payouts, and open numbers anyone can check. Join my circle with code ${params.referralCode}: ${params.inviteUrl}`;
}

export function buildDownlineReminderMessage(params: {
  friendName: string;
  doneCount: number;
  origin: string;
  minContributions?: number;
  windowDays?: number;
}): string {
  return [
    `Good day ${params.friendName}!`,
    "Just a warm reminder — check in today in the Community Agent Program to keep building your daily credits and circle presence.",
    `Open your dashboard here: ${params.origin}/dashboard`,
  ].join("\n");
}
