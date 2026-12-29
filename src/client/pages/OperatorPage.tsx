import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Users,
  XCircle,
} from "lucide-react";
import { getAuditActionLabel } from "../../shared/adminUsers";
import { sanitizeUserErrorMessage } from "../../shared/errors";
import { getCardStatusLabel } from "../../shared/labels";
import { formatReadableDate } from "../../shared/schedule";
import { formatNgn } from "../../shared/tiers";
import type { KorapayStatus, OperatorOverview } from "../../shared/types";
import { TierBadge } from "../components/SealMark";
import { AlertBanner, ToastBanner } from "../components/ui/AlertBanner";
import { EmptyState, ErrorRetryState, PageLoadingSkeleton } from "../components/ui/AsyncState";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { CopyButton } from "../components/ui/CopyButton";
import { PageHeader, StatTile, StatusBadge, Tabs } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { AdminLayout } from "../layouts/AdminLayout";
import { ApiError, apiFetch } from "../lib/api";
import { triggerHaptic } from "../lib/haptics";

type AdminTab = "overview" | "approvals" | "cards" | "audit";

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  tone: "emerald" | "gold" | "danger";
  run: () => Promise<void>;
}

/** Widen overview rows cleanly so optional deep-link IDs work whether or not backend sends them yet */
type OverviewWithIds = Omit<OperatorOverview, "pendingReviews" | "processingPayouts" | "selfReferralAudit"> & {
  pendingReviews: Array<OperatorOverview["pendingReviews"][number] & { member_id?: string }>;
  processingPayouts: Array<
    OperatorOverview["processingPayouts"][number] & { member_id?: string; member_code?: string }
  >;
  selfReferralAudit: Array<
    OperatorOverview["selfReferralAudit"][number] & { referrer_id?: string; referred_id?: string }
  >;
};

function getMemberHref(id: string | undefined, fallbackQuery: string): string {
  if (id) return `/operator/users/${encodeURIComponent(id)}`;
  return `/operator/users?search=${encodeURIComponent(fallbackQuery)}`;
}

function summarizeAuditDetails(detailsJson: string | null): string | null {
  if (!detailsJson) return null;
  try {
    const parsed = JSON.parse(detailsJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const parts: string[] = [];
    for (const [k, v] of Object.entries(parsed)) {
      if (v === null || v === undefined || v === "") continue;
      if (typeof v === "object") continue;
      const label = k.replace(/_/g, " ");
      if (k === "amountNgn" && typeof v === "number") {
        parts.push(`Amount: ${formatNgn(v)}`);
      } else {
        parts.push(`${label}: ${String(v)}`);
      }
      if (parts.length >= 4) break;
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  } catch {
    return null;
  }
}

export function OperatorPage() {
  const { member } = useAuth();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [data, setData] = useState<OverviewWithIds | null>(null);
  const [koraStatus, setKoraStatus] = useState<KorapayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectTarget, setRejectTarget] = useState<{ id: string; fullName: string; amountNgn: number } | null>(
    null,
  );

  const load = useCallback(async (isManualRefresh = false) => {
    setLoadError(null);
    if (isManualRefresh) setRefreshing(true);
    try {
      const [ov, ks] = await Promise.all([
        apiFetch<OverviewWithIds>("/api/operator/overview"),
        apiFetch<KorapayStatus>("/api/operator/korapay-status").catch(() => null),
      ]);
      setData(ov);
      setKoraStatus(ks);
    } catch (err) {
      setLoadError(
        sanitizeUserErrorMessage(err, "Could not load program operations right now. Please try again."),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const isOperator = member?.role === "operator";
  useEffect(() => {
    if (!isOperator) return;
    let cancelled = false;
    void Promise.all([
      apiFetch<OverviewWithIds>("/api/operator/overview"),
      apiFetch<KorapayStatus>("/api/operator/korapay-status").catch(() => null),
    ])
      .then(([ov, ks]) => {
        if (!cancelled) {
          setData(ov);
          setKoraStatus(ks);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            sanitizeUserErrorMessage(err, "Could not load program operations right now. Please try again."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOperator]);

  const mobileRefreshButton = isOperator ? (
    <button
      type="button"
      disabled={busy || refreshing}
      onClick={() => {
        triggerHaptic("light");
        void load(true);
      }}
      aria-label="Refresh operations data"
      className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep hover:bg-emerald-soft disabled:opacity-50 cursor-pointer shrink-0"
    >
      <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
    </button>
  ) : undefined;

  if (!isOperator) {
    return (
      <AdminLayout pageTitle="Operations" activeRoute="overview">
        <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
          <ShieldAlert className="w-12 h-12 text-crimson mx-auto" />
          <h1 className="font-display text-3xl font-semibold text-crimson">Operator Access Required</h1>
          <p className="text-ink-muted">This area is restricted to Community Agent Program operators.</p>
        </div>
      </AdminLayout>
    );
  }

  if (loading) {
    return (
      <AdminLayout pageTitle="Operations" activeRoute="overview" headerRight={mobileRefreshButton}>
        <PageLoadingSkeleton message="Loading operations console..." />
      </AdminLayout>
    );
  }

  if (loadError || !data) {
    return (
      <AdminLayout pageTitle="Operations" activeRoute="overview" headerRight={mobileRefreshButton}>
        <ErrorRetryState
          message={loadError || "Could not load operations data right now."}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      </AdminLayout>
    );
  }

  const execute = async (
    path: string,
    body: unknown,
    formatResult: (res: Record<string, unknown>) => string,
    method = "POST",
  ) => {
    setBusy(true);
    try {
      const res = await apiFetch<Record<string, unknown>>(path, { method, body });
      setConfirm(null);
      setRejectTarget(null);
      setRejectNote("");
      triggerHaptic("success");
      setToast({ tone: "success", text: formatResult(res) });
      await load();
    } catch (err) {
      setConfirm(null);
      triggerHaptic("error");
      setToast({
        tone: "error",
        text: sanitizeUserErrorMessage(
          err instanceof ApiError ? err.message : err,
          "That action could not be completed right now. Please try again.",
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const { metrics } = data;
  const approvalsCount = data.pendingReviews.length + data.processingPayouts.length;

  return (
    <AdminLayout pageTitle="Operations" activeRoute="overview" headerRight={mobileRefreshButton}>
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title || ""}
        description={confirm?.description || ""}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone}
        busy={busy}
        onConfirm={() => confirm && void confirm.run()}
        onCancel={() => setConfirm(null)}
      />

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title="Decline Withdrawal?"
        description={
          rejectTarget
            ? `Decline ${rejectTarget.fullName}'s ${formatNgn(rejectTarget.amountNgn)} withdrawal? The full amount will be returned to their withdrawable cash balance.`
            : "The full amount will be returned to the member's withdrawable cash balance."
        }
        confirmLabel="Decline & Return Cash"
        tone="danger"
        busy={busy}
        onConfirm={() =>
          rejectTarget &&
          void execute(
            `/api/operator/payouts/${rejectTarget.id}/review`,
            { decision: "reject", note: rejectNote.trim() || "Declined during operator review" },
            () => "Withdrawal declined and cash returned to member balance.",
          )
        }
        onCancel={() => {
          setRejectTarget(null);
          setRejectNote("");
        }}
      >
        <label className="block space-y-1.5">
          <span className="block text-sm font-semibold text-ink">Reason shown to member (optional)</span>
          <input
            type="text"
            maxLength={240}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="e.g., Please confirm your bank account details"
            className="input-field"
          />
        </label>
      </ConfirmDialog>

      <div className="space-y-6 sm:space-y-7">
        <PageHeader
          eyebrow="Admin Console"
          title="Program Reserves & Operations"
          subtitle="Manage payout reviews, Elder physical cards, audit records, and live Korapay health."
          actions={
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                disabled={busy || refreshing}
                onClick={() => {
                  triggerHaptic("light");
                  void load(true);
                }}
                className="btn-secondary btn-sm"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                {refreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          }
        />

        {/* Quick Navigation Bridges to Members, Telemetry & System Config */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            to="/operator/users"
            onClick={() => triggerHaptic("light")}
            className="card-surface p-4 flex items-center justify-between gap-3 hover:border-emerald-deep/40 hover:bg-emerald-soft/30 transition-colors min-h-[60px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm text-ink leading-snug">Members Directory</div>
                <div className="text-xs text-ink-muted num leading-snug">
                  {metrics.activeMembers} active members
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-ink-muted shrink-0" />
          </Link>

          <Link
            to="/operator/telemetry"
            onClick={() => triggerHaptic("light")}
            className="card-surface p-4 flex items-center justify-between gap-3 hover:border-emerald-deep/40 hover:bg-emerald-soft/30 transition-colors min-h-[60px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gold-soft text-gold-ink flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm text-ink leading-snug">Funnel &amp; Telemetry</div>
                <div className="text-xs text-ink-muted leading-snug">Drop-off &amp; dwell insights</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-ink-muted shrink-0" />
          </Link>

          <Link
            to="/operator/config"
            onClick={() => triggerHaptic("light")}
            className="card-surface p-4 flex items-center justify-between gap-3 hover:border-emerald-deep/40 hover:bg-emerald-soft/30 transition-colors min-h-[60px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-parchment text-emerald-deep flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm text-ink leading-snug">System Config</div>
                <div className="text-xs text-ink-muted leading-snug">Stakes, tiers &amp; payouts</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-ink-muted shrink-0" />
          </Link>
        </div>

        <Tabs<AdminTab>
          active={tab}
          onChange={(next) => {
            triggerHaptic("light");
            setTab(next);
          }}
          tabs={[
            { id: "overview", label: "Overview" },
            { id: "approvals", label: "Approvals", count: approvalsCount },
            { id: "cards", label: "Physical Cards", count: data.elderCards.length },
            {
              id: "audit",
              label: "Audit Log",
              count: data.selfReferralAudit.length > 0 ? data.selfReferralAudit.length : undefined,
            },
          ]}
        />

        {/* TAB 1: Overview */}
        {tab === "overview" && (
          <div className="space-y-6 animate-step-in">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <StatTile
                tone="emerald"
                label="Total Active Stakes"
                value={formatNgn(metrics.totalStakesNgn)}
                footnote={`${metrics.activeMembers} active members`}
              />
              <StatTile
                label="Net Reserve Estimate"
                value={formatNgn(metrics.netReserveEstimateNgn)}
                footnote="After paid & queued payouts"
              />
              <StatTile
                label="Paid / Queued"
                value={formatNgn(metrics.totalPaidNgn)}
                footnote={`Queued: ${formatNgn(metrics.queuedPayoutsNgn)} (${metrics.queuedPayoutsCount})`}
              />
              <StatTile
                tone="gold"
                label="Elder Slots Used"
                value={`${metrics.elderSlotsUsed} / ${metrics.elderSlotsMax}`}
                footnote={`Active locks: ${formatNgn(metrics.activeGrowthLocksNgn)}`}
              />
            </div>

            {approvalsCount > 0 && (
              <AlertBanner tone="warning">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="leading-snug">
                    <strong>{approvalsCount}</strong> withdrawal{approvalsCount === 1 ? "" : "s"} need review or
                    transfer reconciliation.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setTab("approvals");
                    }}
                    className="btn-gold btn-sm shrink-0 w-full sm:w-auto"
                  >
                    Open Approvals
                  </button>
                </div>
              </AlertBanner>
            )}

            {koraStatus && (
              <section
                className={`card-surface p-5 sm:p-6 space-y-4 border ${
                  koraStatus.ok ? "border-border-emerald bg-emerald-soft/40" : "border-border-gold bg-paper-warm"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <CreditCard
                      className={`w-6 h-6 shrink-0 mt-0.5 ${koraStatus.ok ? "text-emerald-deep" : "text-gold-ink"}`}
                    />
                    <div className="min-w-0 space-y-1">
                      <h2 className="font-display text-xl font-semibold text-ink break-words leading-snug">
                        Korapay Gateway —{" "}
                        {koraStatus.ok
                          ? "Fully Connected"
                          : koraStatus.publicKeyOk
                            ? "Checkout Ready · Payout API Needs IP Allowlist"
                            : `Attention Needed (HTTP ${koraStatus.httpStatus})`}
                      </h2>
                      <p className="text-sm text-ink-muted break-words">{koraStatus.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || refreshing}
                    onClick={() => {
                      triggerHaptic("light");
                      void load(true);
                    }}
                    className="btn-secondary btn-sm shrink-0 w-full sm:w-auto"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} /> Re-check
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3.5 text-sm border-t border-border-warm">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
                      Inline Checkout &amp; Banks
                    </div>
                    <div className={`font-semibold ${koraStatus.publicKeyOk ? "text-emerald-deep" : "text-crimson"}`}>
                      {koraStatus.publicKeyOk ? "Live (Public Key Ready)" : "Not Ready"}
                    </div>
                    <div className="text-xs text-ink-muted break-words">{koraStatus.publicKeyMessage}</div>
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">Webhook URL</div>
                    <div className="font-mono text-xs text-ink break-all leading-relaxed">
                      {koraStatus.webhookUrl}
                    </div>
                    <CopyButton
                      text={koraStatus.webhookUrl}
                      label="Copy URL"
                      copiedLabel="Copied"
                      className="btn-secondary !min-h-[44px] !py-1.5 !px-3 !text-xs w-full sm:w-auto"
                    />
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
                      Auto-Payouts (Secret Key)
                    </div>
                    <div
                      className={`font-semibold break-words ${koraStatus.secretKeyOk ? "text-emerald-deep" : "text-gold-ink"}`}
                    >
                      {koraStatus.secretKeyOk
                        ? "Live NGN Connected"
                        : koraStatus.korapayPayoutLive
                          ? `Blocked (HTTP ${koraStatus.httpStatus})`
                          : "Ledger Test Mode"}
                    </div>
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">Verified Webhooks</div>
                    <div className="font-semibold text-ink num break-words">
                      {koraStatus.verifiedWebhooksCount}
                      {koraStatus.ngnAvailable !== undefined
                        ? ` · Balance: ${formatNgn(koraStatus.ngnAvailable)}`
                        : ""}
                    </div>
                  </div>
                </div>
              </section>
            )}

            <section className="card-surface p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">Manual Rhythm Triggers</h2>
                <p className="text-sm text-ink-muted mt-0.5">
                  Run scheduled settlement jobs or refresh the Nigerian bank directory when needed.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setConfirm({
                      title: "Run Lock Maturity?",
                      description: "Returns matured 30-day Growth Locks to members' withdrawable cash balances.",
                      confirmLabel: "Run Maturity Job",
                      tone: "emerald",
                      run: () =>
                        execute("/api/operator/jobs/run-maturity", {}, (res) => {
                          const r = (res.result ?? {}) as { maturedLocks?: number };
                          return `Done: ${r.maturedLocks ?? 0} locks returned.`;
                        }),
                    })
                  }
                  className="btn-secondary btn-sm w-full"
                >
                  <CalendarCheck className="w-4 h-4 shrink-0" />
                  <span>Growth Locks</span>
                </button>

                <button
                  type="button"
                  disabled={busy || metrics.queuedPayoutsCount === 0}
                  onClick={() =>
                    setConfirm({
                      title: "Run Wednesday Payout Batch?",
                      description: `This will process ${metrics.queuedPayoutsCount} queued or approved withdrawal${metrics.queuedPayoutsCount === 1 ? "" : "s"} totaling ${formatNgn(metrics.queuedPayoutsNgn)}.`,
                      confirmLabel: "Run Payout Batch",
                      tone: "emerald",
                      run: () =>
                        execute("/api/operator/jobs/run-wednesday-batch", { forceAllQueued: true }, (res) => {
                          const r = (res.result ?? {}) as {
                            paidCount?: number;
                            processingCount?: number;
                            failedCount?: number;
                          };
                          return `Batch complete: ${r.paidCount ?? 0} paid, ${r.processingCount ?? 0} processing, ${r.failedCount ?? 0} need check.`;
                        }),
                    })
                  }
                  className="btn-primary btn-sm w-full"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Run Batch ({metrics.queuedPayoutsCount})</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setConfirm({
                      title: "Sync Nigerian Bank Directory?",
                      description:
                        "Refreshes the bank list stored in the database from Korapay (with fallback support if unavailable).",
                      confirmLabel: "Sync Banks",
                      tone: "gold",
                      run: () =>
                        execute("/api/operator/banks/sync", {}, (res) => {
                          const count = Number(res.count ?? 0);
                          return `Bank directory synced (${count} banks ready).`;
                        }),
                    })
                  }
                  className="btn-secondary btn-sm w-full"
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>Sync Banks</span>
                </button>
              </div>
            </section>

            <section className="bg-emerald-band text-white rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 text-gold-highlight">
                <ShieldCheck className="w-5 h-5 shrink-0" />
                <h2 className="font-display text-2xl font-semibold">Sacred Guardrails</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                {[
                  "Margin is sacred. Growth comes from real introductions, never inflation.",
                  "Pay on schedule. Slow batches gently under pressure; never close the door.",
                  "Every rule is open and visible. Show how money moves with honest ledgers.",
                  "Rewards release for action, never for extra payment.",
                  "Contributions are real. Never fabricate activity.",
                  "The engine outlives the name.",
                ].map((rule) => (
                  <div
                    key={rule}
                    className="rounded-xl bg-white/10 border border-white/15 p-3.5 text-[#E9EFEA] leading-relaxed"
                  >
                    {rule}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: Approvals & Processing Reconciliation */}
        {tab === "approvals" && (
          <div className="space-y-6 animate-step-in">
            <section className="card-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                  Withdrawals Awaiting Review ({data.pendingReviews.length})
                </h2>
                <Link
                  to="/operator/config"
                  className="text-sm font-semibold text-emerald-deep hover:underline inline-flex items-center gap-1 min-h-[44px]"
                >
                  Review threshold rules
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </div>
              {data.pendingReviews.length === 0 ? (
                <EmptyState title="All caught up" description="No large withdrawals awaiting review." />
              ) : (
                <div className="space-y-3">
                  {data.pendingReviews.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-ivory border border-border-warm p-4 space-y-3.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={getMemberHref(p.member_id, p.member_code || p.full_name)}
                              className="font-semibold text-base text-emerald-deep hover:underline break-words"
                            >
                              {p.full_name}
                            </Link>
                            <TierBadge tier={p.tier} />
                          </div>
                          <div className="font-display text-xl font-bold text-ink num">
                            {formatNgn(p.amount_ngn)}
                          </div>
                          <div className="text-xs sm:text-sm text-ink-muted num break-words">
                            {p.bank_name} · {p.account_number} · {p.member_code} ·{" "}
                            {formatReadableDate(p.created_at)}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <span className="text-xs font-mono text-ink-muted break-all">
                              {p.korapay_reference}
                            </span>
                            <CopyButton
                              text={p.korapay_reference}
                              label="Copy Ref"
                              copiedLabel="Copied"
                              className="btn-secondary !min-h-[44px] !py-1 !px-2.5 !text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2 shrink-0 w-full sm:w-auto">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirm({
                                title: `Approve ${formatNgn(p.amount_ngn)}?`,
                                description: `Approve ${p.full_name}'s withdrawal for the Wednesday payout batch.`,
                                confirmLabel: "Approve Withdrawal",
                                tone: "emerald",
                                run: () =>
                                  execute(
                                    `/api/operator/payouts/${p.id}/review`,
                                    { decision: "approve" },
                                    () => "Withdrawal approved for Wednesday.",
                                  ),
                              })
                            }
                            className="btn-primary btn-sm w-full sm:w-auto"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setRejectTarget({ id: p.id, fullName: p.full_name, amountNgn: p.amount_ngn })
                            }
                            className="btn-danger w-full sm:w-auto"
                          >
                            <XCircle className="w-4 h-4 shrink-0" />
                            <span>Decline</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {data.processingPayouts.length > 0 && (
              <section className="card-surface p-5 sm:p-6 space-y-4 border-border-gold bg-paper-warm">
                <h2 className="font-display text-2xl font-semibold text-gold-ink">
                  In-Flight Transfers ({data.processingPayouts.length})
                </h2>
                <div className="space-y-3">
                  {data.processingPayouts.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-paper border border-border-warm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <Link
                            to={getMemberHref(p.member_id, p.member_code || p.full_name)}
                            className="font-semibold text-emerald-deep hover:underline break-words"
                          >
                            {p.full_name}
                          </Link>
                          <span className="font-bold text-ink num">{formatNgn(p.amount_ngn)}</span>
                        </div>
                        <div className="text-xs text-ink-muted num break-words">
                          {p.bank_name} · {p.account_number} · {formatReadableDate(p.created_at)}
                        </div>
                        <div className="text-xs text-ink-muted font-mono break-all">{p.korapay_reference}</div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void execute(
                            `/api/operator/payouts/${p.id}/reconcile`,
                            {},
                            (res) => `Reconciled transfer: ${String(res.status)}`,
                          )
                        }
                        className="btn-secondary btn-sm shrink-0 w-full sm:w-auto"
                      >
                        <RefreshCw className="w-4 h-4 shrink-0" />
                        <span>Check With Korapay</span>
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 3: Elder Physical Card Fulfillment */}
        {tab === "cards" && (
          <section className="card-surface p-5 sm:p-6 space-y-4 animate-step-in">
            <div className="flex items-center gap-2 text-gold-ink">
              <Truck className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-2xl font-semibold">Elder Physical Card Queue</h2>
            </div>
            {data.elderCards.length === 0 ? (
              <EmptyState title="No Elder cards yet" description="Active Elder members will appear here." />
            ) : (
              <div className="space-y-3">
                {data.elderCards.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-ivory border border-border-warm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          to={`/operator/users/${encodeURIComponent(c.id)}`}
                          className="font-semibold text-emerald-deep hover:underline break-words"
                        >
                          {c.full_name}
                        </Link>
                        <StatusBadge status={getCardStatusLabel(c.physical_card_status)} />
                      </div>
                      <div className="text-xs font-mono text-ink-muted">{c.member_code}</div>
                      <div className="text-sm text-ink-muted break-words">
                        {c.physical_card_address || `${c.city_state} (no delivery address saved yet)`}
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 shrink-0 w-full sm:w-auto">
                      <Link
                        to={`/operator/users/${encodeURIComponent(c.id)}`}
                        className="btn-secondary btn-sm w-full sm:w-auto"
                      >
                        View Profile
                      </Link>
                      {(c.physical_card_status === "eligible" || c.physical_card_status === "requested") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void execute(
                              `/api/operator/cards/${c.id}`,
                              { status: "dispatched" },
                              () => `Marked ${c.full_name}'s card as On the Way.`,
                              "PUT",
                            )
                          }
                          className="btn-secondary btn-sm w-full sm:w-auto"
                        >
                          Mark Sent
                        </button>
                      )}
                      {c.physical_card_status === "dispatched" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void execute(
                              `/api/operator/cards/${c.id}`,
                              { status: "delivered" },
                              () => `Marked ${c.full_name}'s card as Delivered.`,
                              "PUT",
                            )
                          }
                          className="btn-primary btn-sm w-full sm:w-auto"
                        >
                          Mark Delivered
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: Audit & Self-Referral Log */}
        {tab === "audit" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-step-in">
            <section className="card-surface p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-emerald-deep">Operator Action Log</h2>
              {data.recentAuditLog.length === 0 ? (
                <AlertBanner tone="info">No operator actions recorded yet.</AlertBanner>
              ) : (
                <div className="divide-y divide-sand text-sm">
                  {data.recentAuditLog.map((a) => {
                    const summary = summarizeAuditDetails(a.details_json);
                    const isMemberTarget = Boolean(a.target_id && a.target_id.startsWith("m-"));
                    return (
                      <div key={a.id} className="py-3.5 space-y-1 min-w-0">
                        <div className="font-semibold text-ink break-words leading-snug">
                          {getAuditActionLabel(a.action)}
                        </div>
                        <div className="text-xs text-ink-muted break-words">
                          {a.operator_name} · {formatReadableDate(a.created_at)}
                          {a.target_id && !isMemberTarget ? (
                            <span className="font-mono"> · {a.target_id}</span>
                          ) : null}
                        </div>
                        {isMemberTarget && a.target_id && (
                          <Link
                            to={`/operator/users/${encodeURIComponent(a.target_id)}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-deep hover:underline min-h-[44px] -my-2"
                          >
                            Open member profile
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </Link>
                        )}
                        {summary && (
                          <div className="text-xs text-ink-body break-words bg-ivory rounded-lg px-2.5 py-1.5 border border-border-warm">
                            {summary}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold text-crimson">Same-Person Referral Audit</h2>
                <Link
                  to="/operator/users?selfReferral=flagged"
                  className="text-xs font-semibold text-crimson hover:underline inline-flex items-center gap-1 min-h-[44px]"
                >
                  Filter flagged members
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Link>
              </div>
              {data.selfReferralAudit.length === 0 ? (
                <AlertBanner tone="success">
                  No self-referral flags recorded. All introductions look clean.
                </AlertBanner>
              ) : (
                <div className="space-y-3">
                  {data.selfReferralAudit.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl bg-crimson-soft border border-crimson-border p-3.5 text-sm space-y-1.5 min-w-0"
                    >
                      <div className="font-semibold text-crimson break-words leading-snug">
                        <Link
                          to={getMemberHref(s.referrer_id, s.referrer_name)}
                          className="hover:underline"
                        >
                          {s.referrer_name}
                        </Link>{" "}
                        <span aria-hidden="true">→</span>{" "}
                        <Link
                          to={getMemberHref(s.referred_id, s.referred_name)}
                          className="hover:underline"
                        >
                          {s.referred_name}
                        </Link>
                      </div>
                      <div className="text-xs text-ink-body num break-words">
                        {s.self_referral_reason} ·{" "}
                        {s.instant_paid_as === "cash"
                          ? `Cash paid — review required (${formatNgn(s.instant_amount_ngn)})`
                          : `Credits only (${formatNgn(s.instant_amount_ngn)})`}
                      </div>
                      <div className="text-xs text-ink-muted">{formatReadableDate(s.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
