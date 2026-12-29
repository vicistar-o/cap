import { useEffect, useState } from "react";
import { ArrowUpDown, Filter, RotateCcw, Search, X } from "lucide-react";
import {
  ADMIN_BANK_FILTERS,
  ADMIN_FUNNEL_STAGES,
  ADMIN_SELF_REF_FILTERS,
  ADMIN_TRI_STATE_FILTERS,
  ADMIN_USER_ROLES,
  ADMIN_USER_SORTS,
  ADMIN_USER_STATUSES,
  ADMIN_USER_TIERS,
  type AdminBankFilter,
  type AdminFunnelStageFilter,
  type AdminSelfRefFilter,
  type AdminTriStateFilter,
  type AdminUserRoleFilter,
  type AdminUserSort,
  type AdminUserStatusFilter,
  type AdminUserTierFilter,
} from "../../../shared/adminUsers";
import { NIGERIAN_STATES } from "../../../shared/nigeria";
import { FUNNEL_STEPS, FUNNEL_STEP_DEPTH, getFunnelStepLabel } from "../../../shared/telemetry";

export interface UserFiltersState {
  search: string;
  status: AdminUserStatusFilter;
  tier: AdminUserTierFilter;
  role: AdminUserRoleFilter;
  bankVerified: AdminBankFilter;
  funnelStage: AdminFunnelStageFilter;
  selfReferral: AdminSelfRefFilter;
  hasInquiries: AdminTriStateFilter;
  audioQualified: AdminTriStateFilter;
  readerCompleted: AdminTriStateFilter;
  state: string;
  minDepth: string;
  maxDepth: string;
  dateFrom: string;
  dateTo: string;
  sort: AdminUserSort;
}

export const DEFAULT_USER_FILTERS: UserFiltersState = {
  search: "",
  status: "all",
  tier: "all",
  role: "all",
  bankVerified: "all",
  funnelStage: "all",
  selfReferral: "all",
  hasInquiries: "all",
  audioQualified: "all",
  readerCompleted: "all",
  state: "",
  minDepth: "",
  maxDepth: "",
  dateFrom: "",
  dateTo: "",
  sort: "newest",
};

const STATUS_OPTION_LABELS: Record<AdminUserStatusFilter, string> = {
  all: "All Statuses",
  active: "Active",
  pending_payment: "Pending Payment",
  suspended: "Suspended",
  refunded: "Refunded",
};

const TIER_OPTION_LABELS: Record<AdminUserTierFilter, string> = {
  all: "All Tiers",
  starter: "Starter",
  agent: "Agent",
  elder: "Elder",
};

const ROLE_OPTION_LABELS: Record<AdminUserRoleFilter, string> = {
  all: "All Roles",
  member: "Members",
  operator: "Operators",
};

const BANK_OPTION_LABELS: Record<AdminBankFilter, string> = {
  all: "Any Bank Status",
  verified: "Bank Verified",
  unverified: "Not Verified",
  missing: "No Bank Linked",
};

const FUNNEL_STAGE_LABELS: Record<AdminFunnelStageFilter, string> = {
  all: "Any Funnel Stage",
  none: "No Funnel Activity",
  started: "Opened Flow (Step 1+)",
  bank: "Bank Steps (2–4)",
  notif: "Alert Steps (5–7)",
  commitment: "Explainer / Audio (8–9)",
  level: "Level Selection (10)",
  checkout: "Checkout (11)",
  payment_verify: "Payment Verify (12)",
};

const SELF_REF_LABELS: Record<AdminSelfRefFilter, string> = {
  all: "Any Referral Standing",
  flagged: "Self-Ref Flagged",
  clean: "Clean (No Flags)",
};

const INQUIRY_LABELS: Record<AdminTriStateFilter, string> = {
  all: "Any Questions Status",
  yes: "Has Questions",
  no: "No Questions",
};

const AUDIO_LABELS: Record<AdminTriStateFilter, string> = {
  all: "Any Audio Status",
  yes: "Audio Qualified",
  no: "Not Qualified",
};

const READER_LABELS: Record<AdminTriStateFilter, string> = {
  all: "Any Reader Status",
  yes: "Explainer Completed",
  no: "Not Completed",
};

const SORT_OPTION_LABELS: Record<AdminUserSort, string> = {
  newest: "Newest Joined",
  oldest: "Oldest Joined",
  last_seen_desc: "Recently Active in Funnel",
  funnel_desc: "Deepest Funnel Step",
  cash_desc: "Highest Cash Balance",
  credits_desc: "Highest Credits",
  stake_desc: "Highest Stake",
  referrals_desc: "Most Referrals",
  name_asc: "Name (A–Z)",
  name_desc: "Name (Z–A)",
};

export function countActiveFilters(filters: UserFiltersState): number {
  let count = 0;
  if (filters.status !== "all") count++;
  if (filters.tier !== "all") count++;
  if (filters.role !== "all") count++;
  if (filters.bankVerified !== "all") count++;
  if (filters.funnelStage !== "all") count++;
  if (filters.selfReferral !== "all") count++;
  if (filters.hasInquiries !== "all") count++;
  if (filters.audioQualified !== "all") count++;
  if (filters.readerCompleted !== "all") count++;
  if (filters.state) count++;
  if (filters.minDepth !== "") count++;
  if (filters.maxDepth !== "") count++;
  if (filters.dateFrom) count++;
  if (filters.dateTo) count++;
  return count;
}

interface UserFilterBarProps {
  filters: UserFiltersState;
  searchInput: string;
  onSearchInputChange: (val: string) => void;
  onUpdate: (patch: Partial<UserFiltersState>) => void;
  onResetAll: () => void;
  availableStates: string[];
  totalResults: number;
}

export function UserFilterBar({
  filters,
  searchInput,
  onSearchInputChange,
  onUpdate,
  onResetAll,
  availableStates,
  totalResults,
}: UserFilterBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(false);
  const activeCount = countActiveFilters(filters);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const mergedStates = Array.from(
    new Set([...availableStates.filter(Boolean), ...NIGERIAN_STATES]),
  ).sort((a, b) => a.localeCompare(b));

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (filters.status !== "all") {
    activeChips.push({
      key: "status",
      label: `Status: ${STATUS_OPTION_LABELS[filters.status]}`,
      onClear: () => onUpdate({ status: "all" }),
    });
  }
  if (filters.tier !== "all") {
    activeChips.push({
      key: "tier",
      label: `Tier: ${TIER_OPTION_LABELS[filters.tier]}`,
      onClear: () => onUpdate({ tier: "all" }),
    });
  }
  if (filters.role !== "all") {
    activeChips.push({
      key: "role",
      label: `Role: ${ROLE_OPTION_LABELS[filters.role]}`,
      onClear: () => onUpdate({ role: "all" }),
    });
  }
  if (filters.bankVerified !== "all") {
    activeChips.push({
      key: "bank",
      label: BANK_OPTION_LABELS[filters.bankVerified],
      onClear: () => onUpdate({ bankVerified: "all" }),
    });
  }
  if (filters.funnelStage !== "all") {
    activeChips.push({
      key: "funnelStage",
      label: FUNNEL_STAGE_LABELS[filters.funnelStage],
      onClear: () => onUpdate({ funnelStage: "all" }),
    });
  }
  if (filters.selfReferral !== "all") {
    activeChips.push({
      key: "selfRef",
      label: SELF_REF_LABELS[filters.selfReferral],
      onClear: () => onUpdate({ selfReferral: "all" }),
    });
  }
  if (filters.hasInquiries !== "all") {
    activeChips.push({
      key: "hasInquiries",
      label: INQUIRY_LABELS[filters.hasInquiries],
      onClear: () => onUpdate({ hasInquiries: "all" }),
    });
  }
  if (filters.audioQualified !== "all") {
    activeChips.push({
      key: "audio",
      label: AUDIO_LABELS[filters.audioQualified],
      onClear: () => onUpdate({ audioQualified: "all" }),
    });
  }
  if (filters.readerCompleted !== "all") {
    activeChips.push({
      key: "reader",
      label: READER_LABELS[filters.readerCompleted],
      onClear: () => onUpdate({ readerCompleted: "all" }),
    });
  }
  if (filters.state) {
    activeChips.push({
      key: "state",
      label: `State: ${filters.state}`,
      onClear: () => onUpdate({ state: "" }),
    });
  }
  if (filters.minDepth !== "") {
    const match = FUNNEL_STEPS.find((s) => String(FUNNEL_STEP_DEPTH[s]) === filters.minDepth);
    activeChips.push({
      key: "minDepth",
      label: `From step ${filters.minDepth}${match ? ` (${getFunnelStepLabel(match)})` : ""}`,
      onClear: () => onUpdate({ minDepth: "" }),
    });
  }
  if (filters.maxDepth !== "") {
    const match = FUNNEL_STEPS.find((s) => String(FUNNEL_STEP_DEPTH[s]) === filters.maxDepth);
    activeChips.push({
      key: "maxDepth",
      label: `Up to step ${filters.maxDepth}${match ? ` (${getFunnelStepLabel(match)})` : ""}`,
      onClear: () => onUpdate({ maxDepth: "" }),
    });
  }
  if (filters.dateFrom) {
    activeChips.push({
      key: "dateFrom",
      label: `Joined from ${filters.dateFrom}`,
      onClear: () => onUpdate({ dateFrom: "" }),
    });
  }
  if (filters.dateTo) {
    activeChips.push({
      key: "dateTo",
      label: `Joined to ${filters.dateTo}`,
      onClear: () => onUpdate({ dateTo: "" }),
    });
  }

  const primaryFilterGrid = (
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Status</span>
        <select
          value={filters.status}
          onChange={(e) => onUpdate({ status: e.target.value as AdminUserStatusFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_USER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_OPTION_LABELS[s]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Tier</span>
        <select
          value={filters.tier}
          onChange={(e) => onUpdate({ tier: e.target.value as AdminUserTierFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_USER_TIERS.map((t) => (
            <option key={t} value={t}>
              {TIER_OPTION_LABELS[t]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Bank Status</span>
        <select
          value={filters.bankVerified}
          onChange={(e) => onUpdate({ bankVerified: e.target.value as AdminBankFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_BANK_FILTERS.map((b) => (
            <option key={b} value={b}>
              {BANK_OPTION_LABELS[b]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Funnel Stage</span>
        <select
          value={filters.funnelStage}
          onChange={(e) => onUpdate({ funnelStage: e.target.value as AdminFunnelStageFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_FUNNEL_STAGES.map((st) => (
            <option key={st} value={st}>
              {FUNNEL_STAGE_LABELS[st]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const advancedFilterGrid = (
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Role</span>
        <select
          value={filters.role}
          onChange={(e) => onUpdate({ role: e.target.value as AdminUserRoleFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_OPTION_LABELS[r]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
          Referral Flags
        </span>
        <select
          value={filters.selfReferral}
          onChange={(e) => onUpdate({ selfReferral: e.target.value as AdminSelfRefFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_SELF_REF_FILTERS.map((sr) => (
            <option key={sr} value={sr}>
              {SELF_REF_LABELS[sr]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
          Member Questions
        </span>
        <select
          value={filters.hasInquiries}
          onChange={(e) => onUpdate({ hasInquiries: e.target.value as AdminTriStateFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_TRI_STATE_FILTERS.map((v) => (
            <option key={v} value={v}>
              {INQUIRY_LABELS[v]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">State</span>
        <select
          value={filters.state}
          onChange={(e) => onUpdate({ state: e.target.value })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          <option value="">All States</option>
          {mergedStates.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Audio Gate</span>
        <select
          value={filters.audioQualified}
          onChange={(e) => onUpdate({ audioQualified: e.target.value as AdminTriStateFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_TRI_STATE_FILTERS.map((v) => (
            <option key={v} value={v}>
              {AUDIO_LABELS[v]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
          Explainer Read
        </span>
        <select
          value={filters.readerCompleted}
          onChange={(e) => onUpdate({ readerCompleted: e.target.value as AdminTriStateFilter })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          {ADMIN_TRI_STATE_FILTERS.map((v) => (
            <option key={v} value={v}>
              {READER_LABELS[v]}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
          Funnel From Step
        </span>
        <select
          value={filters.minDepth}
          onChange={(e) => onUpdate({ minDepth: e.target.value })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          <option value="">Any step</option>
          {FUNNEL_STEPS.map((step) => (
            <option key={step} value={String(FUNNEL_STEP_DEPTH[step])}>
              {FUNNEL_STEP_DEPTH[step]}. {getFunnelStepLabel(step)}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
          Funnel Up To Step
        </span>
        <select
          value={filters.maxDepth}
          onChange={(e) => onUpdate({ maxDepth: e.target.value })}
          className="input-field !min-h-[44px] text-sm font-medium"
        >
          <option value="">Any step</option>
          {FUNNEL_STEPS.map((step) => (
            <option key={step} value={String(FUNNEL_STEP_DEPTH[step])}>
              {FUNNEL_STEP_DEPTH[step]}. {getFunnelStepLabel(step)}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
            Joined From
          </span>
          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onUpdate({ dateFrom: e.target.value })}
            className="input-field !min-h-[44px] text-xs !px-2.5"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">Joined To</span>
          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => onUpdate({ dateTo: e.target.value })}
            className="input-field !min-h-[44px] text-xs !px-2.5"
          />
        </label>
      </div>
    </div>
  );

  const hasAdvancedActive =
    filters.role !== "all" ||
    filters.selfReferral !== "all" ||
    filters.hasInquiries !== "all" ||
    filters.state !== "" ||
    filters.audioQualified !== "all" ||
    filters.readerCompleted !== "all" ||
    filters.minDepth !== "" ||
    filters.maxDepth !== "" ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "";

  return (
    <div className="card-surface p-4 sm:p-5 space-y-4">
      {/* Top row: Search + Sort + Filters toggle */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            placeholder="Search name, member code, phone, email, city, or bank..."
            aria-label="Search members"
            className="input-field !min-h-[46px] !pl-10 !pr-10 text-sm sm:text-base"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInputChange("")}
              aria-label="Clear search"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-ink-muted hover:bg-parchment absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="relative flex-1 lg:flex-initial lg:min-w-[235px]">
            <ArrowUpDown
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <select
              value={filters.sort}
              onChange={(e) => onUpdate({ sort: e.target.value as AdminUserSort })}
              aria-label="Sort members"
              className="input-field !min-h-[46px] !pl-9 text-sm font-semibold"
            >
              {ADMIN_USER_SORTS.map((s) => (
                <option key={s} value={s}>
                  {SORT_OPTION_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={`lg:hidden min-h-[46px] px-4 rounded-xl border font-semibold text-sm inline-flex items-center gap-2 shrink-0 cursor-pointer ${
              activeCount > 0
                ? "bg-emerald-deep text-white border-emerald-deep"
                : "bg-paper text-emerald-deep border-emerald-deep"
            }`}
          >
            <Filter className="w-4 h-4" aria-hidden="true" />
            <span>Filters</span>
            {activeCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white text-xs font-bold num leading-none">
                {activeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDesktopExpanded((v) => !v)}
            aria-expanded={desktopExpanded || hasAdvancedActive}
            className={`hidden lg:inline-flex min-h-[46px] px-4 rounded-xl border font-semibold text-sm items-center gap-2 shrink-0 cursor-pointer ${
              desktopExpanded || hasAdvancedActive
                ? "bg-emerald-soft text-emerald-deep border-border-emerald"
                : "bg-paper text-ink-body border-border-warm hover:border-border-emerald"
            }`}
          >
            <Filter className="w-4 h-4" aria-hidden="true" />
            <span>More filters</span>
          </button>
        </div>
      </div>

      {/* Desktop Inline Filters */}
      <div className="hidden lg:block space-y-3 pt-3 border-t border-sand">
        {primaryFilterGrid}
        {(desktopExpanded || hasAdvancedActive) && (
          <div className="pt-3 border-t border-sand">{advancedFilterGrid}</div>
        )}
      </div>

      {/* Active Filter Chips */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onClear}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-soft text-emerald-deep border border-border-emerald text-xs font-semibold hover:bg-emerald-deep hover:text-white transition-colors cursor-pointer"
            >
              <span className="break-words text-left">{chip.label}</span>
              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={onResetAll}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-crimson hover:bg-crimson-soft border border-crimson-border transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Clear all
          </button>
        </div>
      )}

      {/* Mobile Slide-Up Filter Sheet */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-filters-title"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-h-[86dvh] bg-paper rounded-t-3xl border-t border-border-warm shadow-2xl flex flex-col animate-step-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-4 pb-3 border-b border-border-warm flex items-center justify-between gap-3">
              <div>
                <h2
                  id="user-filters-title"
                  className="font-display text-xl font-semibold text-emerald-deep"
                >
                  Filter Members
                </h2>
                <p className="text-xs text-ink-muted num">
                  {totalResults.toLocaleString("en-NG")} matching member
                  {totalResults === 1 ? "" : "s"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close filters"
                className="w-11 h-11 inline-flex items-center justify-center rounded-xl bg-parchment text-ink cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {primaryFilterGrid}
              <div className="pt-4 border-t border-sand">{advancedFilterGrid}</div>
            </div>
            <div className="p-4 border-t border-border-warm bg-ivory pb-safe flex items-center gap-3">
              <button type="button" onClick={onResetAll} className="btn-secondary btn-sm flex-1">
                Reset
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="btn-primary btn-sm flex-[2]"
              >
                Show {totalResults.toLocaleString("en-NG")} Result
                {totalResults === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
