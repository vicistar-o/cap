import {
  Activity,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Users,
} from "lucide-react";
import { formatNgn } from "../../../shared/tiers";
import type { AdminUserSummaryStats } from "../../../shared/adminUsers";

export type SummaryQuickFilter =
  | "all"
  | "active"
  | "pending_payment"
  | "suspended"
  | "bank_verified"
  | "self_referral"
  | "tracked"
  | "operators";

interface UserSummaryStripProps {
  summary: AdminUserSummaryStats | null;
  activeQuickFilter: SummaryQuickFilter;
  onQuickFilter: (filter: SummaryQuickFilter) => void;
  loading?: boolean;
}

const EMPTY_SUMMARY: AdminUserSummaryStats = {
  totalMembers: 0,
  activeMembers: 0,
  pendingPaymentMembers: 0,
  suspendedMembers: 0,
  refundedMembers: 0,
  operatorsCount: 0,
  bankVerifiedCount: 0,
  trackedTelemetryCount: 0,
  flaggedSelfReferralMembers: 0,
  totalCashBalanceNgn: 0,
  totalCreditBalanceNgn: 0,
  totalStakesNgn: 0,
};

export function UserSummaryStrip({
  summary,
  activeQuickFilter,
  onQuickFilter,
  loading = false,
}: UserSummaryStripProps) {
  const safe = summary ?? EMPTY_SUMMARY;

  const primaryCards: Array<{
    id: SummaryQuickFilter;
    label: string;
    value: string;
    footnote: string;
    icon: typeof Users;
    tone: "emerald" | "gold" | "crimson" | "default";
  }> = [
    {
      id: "all",
      label: "All Members",
      value: loading ? "—" : safe.totalMembers.toLocaleString("en-NG"),
      footnote: loading
        ? "Loading totals..."
        : `${safe.operatorsCount} operator${safe.operatorsCount === 1 ? "" : "s"} · ${safe.refundedMembers} refunded`,
      icon: Users,
      tone: "emerald",
    },
    {
      id: "active",
      label: "Active Members",
      value: loading ? "—" : safe.activeMembers.toLocaleString("en-NG"),
      footnote: loading ? "Calculating stakes..." : `${formatNgn(safe.totalStakesNgn)} stakes`,
      icon: CheckCircle2,
      tone: "default",
    },
    {
      id: "pending_payment",
      label: "Pending Payment",
      value: loading ? "—" : safe.pendingPaymentMembers.toLocaleString("en-NG"),
      footnote: loading
        ? "Checking funnel..."
        : `${safe.trackedTelemetryCount} tracked in funnel`,
      icon: Clock,
      tone: "gold",
    },
    {
      id: "self_referral",
      label: "Review Flags",
      value: loading ? "—" : safe.flaggedSelfReferralMembers.toLocaleString("en-NG"),
      footnote: loading ? "Checking signals..." : `${safe.suspendedMembers} suspended`,
      icon: AlertTriangle,
      tone: safe.flaggedSelfReferralMembers > 0 ? "crimson" : "default",
    },
  ];

  const secondaryChips: Array<{
    id: SummaryQuickFilter;
    label: string;
    count: number;
    icon: typeof ShieldCheck;
  }> = [
    { id: "bank_verified", label: "Bank Verified", count: safe.bankVerifiedCount, icon: ShieldCheck },
    { id: "tracked", label: "In Funnel", count: safe.trackedTelemetryCount, icon: Activity },
    { id: "operators", label: "Operators", count: safe.operatorsCount, icon: Users },
    { id: "suspended", label: "Suspended", count: safe.suspendedMembers, icon: Banknote },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {primaryCards.map((card) => {
          const Icon = card.icon;
          const isSelected = activeQuickFilter === card.id;
          const baseStyles =
            card.tone === "emerald"
              ? "bg-emerald-deep text-white border-emerald-deep"
              : card.tone === "gold"
                ? "bg-paper-warm text-ink border-border-gold"
                : card.tone === "crimson"
                  ? "bg-crimson-soft text-crimson border-crimson-border"
                  : "bg-paper text-ink border-border-warm";
          const labelStyles =
            card.tone === "emerald"
              ? "text-emerald-soft"
              : card.tone === "gold"
                ? "text-gold-ink"
                : card.tone === "crimson"
                  ? "text-crimson"
                  : "text-ink-muted";
          const footnoteStyles =
            card.tone === "emerald"
              ? "text-emerald-soft/90"
              : card.tone === "crimson"
                ? "text-crimson/85"
                : "text-ink-muted";

          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onQuickFilter(isSelected && card.id !== "all" ? "all" : card.id)}
              aria-pressed={isSelected}
              className={`min-h-[96px] rounded-2xl border p-3.5 sm:p-4 text-left transition-all cursor-pointer active:scale-[0.99] flex flex-col justify-between gap-2 ${baseStyles} ${
                isSelected ? "ring-2 ring-gold ring-offset-2 ring-offset-ivory" : "hover:border-border-strong"
              }`}
              style={{ boxShadow: "var(--shadow-card)" }}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={`text-xs sm:text-sm font-semibold leading-snug break-words ${labelStyles}`}>
                  {card.label}
                </span>
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${labelStyles}`} aria-hidden="true" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="font-display text-2xl sm:text-3xl font-bold num leading-none">
                  {card.value}
                </div>
                <div className={`text-xs leading-snug break-words num ${footnoteStyles}`}>
                  {card.footnote}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Wrapping secondary quick-filter chips (no hidden horizontal scroll) */}
      <div className="flex flex-wrap items-center gap-2">
        {secondaryChips.map((chip) => {
          const Icon = chip.icon;
          const isSelected = activeQuickFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => onQuickFilter(isSelected ? "all" : chip.id)}
              aria-pressed={isSelected}
              className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                isSelected
                  ? "bg-emerald-deep text-white border-emerald-deep"
                  : "bg-paper text-ink-body border-border-warm hover:bg-emerald-soft hover:text-emerald-deep hover:border-border-emerald"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{chip.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold num leading-none ${
                  isSelected ? "bg-white/20 text-white" : "bg-parchment text-ink-muted"
                }`}
              >
                {loading ? "–" : chip.count}
              </span>
            </button>
          );
        })}
        {!loading && summary && (
          <div className="w-full sm:w-auto sm:ml-auto text-xs text-ink-muted num pt-1 sm:pt-0">
            Wallet cash:{" "}
            <strong className="text-ink">{formatNgn(safe.totalCashBalanceNgn)}</strong> · Credits:{" "}
            <strong className="text-ink">{formatNgn(safe.totalCreditBalanceNgn)}</strong>
          </div>
        )}
      </div>
    </div>
  );
}
