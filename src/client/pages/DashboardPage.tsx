import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  Share2,
  Sparkles,
  Store,
  Users,
} from "lucide-react";
import { buildInviteMessage, buildWhatsAppUrl } from "../../shared/labels";
import { getTimeGreeting } from "../../shared/nigeria";
import { formatNextWednesdayCountdown, formatReadableDate } from "../../shared/schedule";
import {
  TIER_ORDER,
  formatNgn,
  type ContributionActionType,
  type CreditStoreItemType,
} from "../../shared/tiers";
import type { DashboardSummary } from "../../shared/types";
import { ActivationFlow } from "../components/activation/ActivationFlow";
import { CheckoutPanel, type CheckoutPanelData } from "../components/CheckoutPanel";
import { SealMark, TierBadge } from "../components/SealMark";
import { ToastBanner } from "../components/ui/AlertBanner";
import { ErrorRetryState, PageLoadingSkeleton } from "../components/ui/AsyncState";
import { CopyButton } from "../components/ui/CopyButton";
import { ProgressBar, StatTile } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { ApiError, apiFetch } from "../lib/api";
import {
  createFlowHistoryLadder,
  readPendingPaymentRef,
  unwindAllActiveLadders,
  type FlowHistoryLadder,
} from "../lib/historyGuard";
import { getMetaAttributionPayload } from "../lib/metaAttribution";
import { trackMetaInitiateCheckout } from "../lib/metaPixel";
import { getCanonicalOrigin } from "../lib/referral";
import { flushTelemetry, trackTelemetryEvent } from "../lib/telemetry";

export function DashboardPage() {
  const { member: authMember, refreshMember } = useAuth();
  const { config, loading: configLoading, refreshConfig } = useSystemConfig();
  const [searchParams, setSearchParams] = useSearchParams();
  const stepParam = searchParams.get("step");
  const wantsDirectFinalStep = stepParam === "final_commitment" || stepParam === "level_select";
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [upgradeCheckout, setUpgradeCheckout] = useState<CheckoutPanelData | null>(null);
  const [activationOpen, setActivationOpen] = useState(wantsDirectFinalStep);
  const [pendingOpenAfterConfig, setPendingOpenAfterConfig] = useState(false);
  const [activationInitialStep, setActivationInitialStep] = useState<"payout_method" | "final_commitment">(
    wantsDirectFinalStep ? "final_commitment" : "payout_method",
  );
  const [prevStepParam, setPrevStepParam] = useState<string | null>(stepParam);
  const [countdownLabel, setCountdownLabel] = useState(() => formatNextWednesdayCountdown());
  const primedLadderRef = useRef<FlowHistoryLadder | null>(null);

  // Consume ?step=final_commitment / ?step=level_select ONCE into local state
  if (stepParam !== prevStepParam) {
    setPrevStepParam(stepParam);
    if (wantsDirectFinalStep) {
      setActivationInitialStep("final_commitment");
      setActivationOpen(true);
    }
  }

  // Strip ?step= cleanly before ActivationFlow mounts so replaceState never races pushState
  useEffect(() => {
    if (!wantsDirectFinalStep) return;
    const next = new URLSearchParams(searchParams);
    next.delete("step");
    setSearchParams(next, { replace: true });
  }, [wantsDirectFinalStep, searchParams, setSearchParams]);

  useEffect(() => {
    return () => {
      if (primedLadderRef.current) {
        primedLadderRef.current.destroy();
        primedLadderRef.current = null;
      }
    };
  }, []);

  const consumePrimedLadder = useCallback(() => {
    const ladder = primedLadderRef.current;
    primedLadderRef.current = null;
    return ladder;
  }, []);

  const effectiveMember = data?.member ?? authMember;
  const prevMemberStatusRef = useRef<string | undefined>(effectiveMember?.status);

  // #3: If membership flips pending_payment -> active (e.g. webhook during bank app switch)
  // while ActivationFlow is open, unwind all guard ladders cleanly before unmounting it.
  useEffect(() => {
    const prev = prevMemberStatusRef.current;
    prevMemberStatusRef.current = effectiveMember?.status;
    if (prev === "pending_payment" && effectiveMember?.status === "active" && activationOpen) {
      void unwindAllActiveLadders().then(() => {
        setActivationOpen(false);
        setActivationInitialStep("payout_method");
      });
    }
  }, [effectiveMember?.status, activationOpen]);

  const pendingPayment =
    effectiveMember?.status === "pending_payment" && !activationOpen
      ? readPendingPaymentRef(effectiveMember.id)
      : null;

  // Track initial dashboard arrival once member is known
  const trackedDashboardStatusRef = useCallback((status: string, extra?: Record<string, unknown>) => {
    trackTelemetryEvent(
      status === "pending_payment" ? "viewed_unpaid_dashboard" : "viewed_active_dashboard",
      "page_view",
      {
        stepName: "dashboard_view",
        metadata: extra,
      },
    );
  }, []);

  useEffect(() => {
    if (!effectiveMember) return;
    trackedDashboardStatusRef(effectiveMember.status, {
      member_status: effectiveMember.status,
      tier: effectiveMember.tier,
      elder_slots_remaining: data?.elderSlotsRemaining ?? config?.rules.elderMaxSlots ?? 200,
      countdown_label: countdownLabel,
    });
    // Only fire once per member status load (do not repeat on countdown tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveMember?.id, effectiveMember?.status, trackedDashboardStatusRef]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const dashRes = await apiFetch<DashboardSummary>("/api/member/dashboard");
      setData(dashRes);
      if (!config) {
        await refreshConfig();
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load your dashboard.");
    } finally {
      setLoading(false);
    }
  }, [config, refreshConfig]);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<DashboardSummary>("/api/member/dashboard")
      .then((dashRes) => {
        if (!cancelled) {
          setData(dashRes);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load your dashboard.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownLabel(formatNextWednesdayCountdown());
    }, 60000);
    return () => window.clearInterval(id);
  }, []);

  const showToast = (tone: "success" | "error", text: string) => {
    setToast({ tone, text });
  };

  const handleContribution = async (actionType: ContributionActionType) => {
    setBusyAction(actionType);
    try {
      const res = await apiFetch<{
        ok: boolean;
        result: { creditsEarnedNgn: number; usedToday: number; totalSlotsToday: number };
      }>("/api/member/contributions", { body: { actionType } });
      showToast(
        "success",
        `Earned +${formatNgn(res.result.creditsEarnedNgn)} credits (${res.result.usedToday}/${res.result.totalSlotsToday} done today).`,
      );
      await load();
      await refreshMember();
    } catch (err) {
      showToast("error", err instanceof ApiError ? err.message : "Could not record check-in.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRedeem = async (itemType: CreditStoreItemType) => {
    setBusyAction(itemType);
    try {
      const res = await apiFetch<{ ok: boolean; result: { message: string } }>("/api/member/credits/redeem", {
        body: { itemType },
      });
      showToast("success", res.result.message);
      await load();
      await refreshMember();
    } catch (err) {
      showToast("error", err instanceof ApiError ? err.message : "Could not spend credits.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleInitUpgrade = async (targetTier: "agent" | "elder") => {
    setBusyAction(`upgrade-${targetTier}`);
    try {
      const res = await apiFetch<CheckoutPanelData>("/api/payments/initialize-upgrade", {
        body: { targetTier, metaAttribution: getMetaAttributionPayload() },
      });
      trackMetaInitiateCheckout({
        reference: res.reference,
        value: res.amountNgn,
        tierId: res.targetTier,
        tierName: config?.tiers[res.targetTier]?.name ?? res.targetTier,
        member: effectiveMember,
      });
      setUpgradeCheckout(res);
    } catch (err) {
      showToast("error", err instanceof ApiError ? err.message : "Could not start upgrade.");
    } finally {
      setBusyAction(null);
    }
  };

  const greeting = getTimeGreeting();

  // Render the calm unpaid dashboard immediately from AuthContext (zero skeleton flash after signup/login).
  // #3: Keep this branch mounted while ActivationFlow is unwinding after a webhook flips status to active.
  if (effectiveMember?.status === "pending_payment" || (effectiveMember && activationOpen)) {
    if ((wantsDirectFinalStep || (activationOpen && activationInitialStep === "final_commitment")) && !config) {
      return <PageLoadingSkeleton message="Preparing your final step…" />;
    }
    const elderSlotsRemaining = data?.elderSlotsRemaining ?? config?.rules.elderMaxSlots ?? 200;
    const firstName = effectiveMember.full_name.trim().split(/\s+/)[0] || effectiveMember.full_name;
    const openingConfig = pendingOpenAfterConfig && !config;

    return (
      <div
        className="min-h-[calc(100dvh-72px)] sm:min-h-[calc(100dvh-80px)] flex flex-col items-center justify-center px-5 py-5 sm:py-10"
        style={{
          background:
            "radial-gradient(ellipse 75% 42% at 50% 18%, rgba(14, 75, 58, 0.055), transparent 70%), radial-gradient(ellipse 65% 38% at 50% 88%, rgba(182, 134, 44, 0.065), transparent 70%)",
        }}
      >
        <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

        <div className="w-full max-w-[460px] text-center space-y-4 sm:space-y-5 animate-step-in">
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex justify-center">
              <SealMark size={38} variant="gold" />
            </div>
            <p className="text-[13px] sm:text-sm font-semibold tracking-wide text-gold-ink">
              {greeting}, {firstName}
            </p>
          </div>

          <div className="space-y-3 sm:space-y-4">
            <p className="font-display italic text-[22px] sm:text-[32px] text-emerald-deep leading-[1.24] sm:leading-[1.28]">
              &ldquo;People our age helping each other earn — every Wednesday, with everything open for us to
              see.&rdquo;
            </p>

            <div className="w-10 h-px bg-gold/60 mx-auto" aria-hidden="true" />

            <p className="text-[14.5px] sm:text-[16.5px] text-ink-body leading-[1.58] sm:leading-[1.68] max-w-[38ch] mx-auto">
              The family, relations, and friends who already trust your word are our strength here. Guide them in,
              keep up with our simple daily missions, and watch good work return to your hands each week.
            </p>
          </div>

          <div className="pt-1 sm:pt-2 flex flex-col items-center gap-3">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border-warm bg-paper-warm/90 px-3 py-1.5 text-[11.5px] sm:text-[13px] text-ink-muted num whitespace-nowrap max-w-full">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-deep shrink-0" aria-hidden="true" />
              <span>
                Our next Wednesday collection in{" "}
                <strong className="text-emerald-deep">{countdownLabel}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={openingConfig}
              onClick={async () => {
                // Prime 2 gesture-backed history guard entries synchronously inside click handler (before any await)
                if (!primedLadderRef.current) {
                  const ladder = createFlowHistoryLadder("capActivationGuard");
                  ladder.seed(2);
                  primedLadderRef.current = ladder;
                }
                trackTelemetryEvent("clicked_choose_level_and_join_cta", "button_click", {
                  stepName: "dashboard_view",
                  direction: "forward",
                  immediate: true,
                  metadata: {
                    source: "unpaid_dashboard",
                    countdown_label: countdownLabel,
                    elder_slots_remaining: elderSlotsRemaining,
                  },
                });
                void flushTelemetry(false);
                if (!config) {
                  setPendingOpenAfterConfig(true);
                  const loaded = await refreshConfig();
                  setPendingOpenAfterConfig(false);
                  if (loaded) {
                    setActivationInitialStep("payout_method");
                    setActivationOpen(true);
                  } else if (primedLadderRef.current) {
                    const unused = primedLadderRef.current;
                    primedLadderRef.current = null;
                    void unused.unwindToBase();
                  }
                  return;
                }
                setActivationInitialStep("payout_method");
                setActivationOpen(true);
              }}
              className="btn-primary btn-lg w-full sm:w-auto sm:min-w-[300px]"
            >
              {openingConfig ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  <span>Opening…</span>
                </>
              ) : (
                <>
                  <span>Take Your Seat &amp; Join</span>
                  <ArrowRight className="w-5 h-5 shrink-0" />
                </>
              )}
            </button>

            {pendingPayment && (
              <Link
                to={`/payment/verify?reference=${encodeURIComponent(pendingPayment.reference)}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-emerald bg-emerald-soft/75 hover:bg-emerald-soft px-4 py-2 text-xs sm:text-[13px] font-semibold text-emerald-deep transition-colors"
              >
                <span>Already completed your transfer? Verify my payment</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </Link>
            )}
          </div>
        </div>

        {config && !wantsDirectFinalStep && (
          <ActivationFlow
            open={activationOpen}
            initialStep={activationInitialStep}
            member={effectiveMember}
            config={config}
            elderSlotsRemaining={elderSlotsRemaining}
            consumePrimedLadder={consumePrimedLadder}
            onClose={() => {
              setActivationOpen(false);
              setActivationInitialStep("payout_method");
            }}
            onMemberUpdated={async () => {
              await load();
              await refreshMember();
            }}
          />
        )}
      </div>
    );
  }

  if (loading || (configLoading && !config)) return <PageLoadingSkeleton message="Opening your dashboard…" />;
  if (loadError || !data || !config) {
    return <ErrorRetryState message={loadError || "Could not load your dashboard."} onRetry={() => void load()} />;
  }

  const { member, contributions, referrals } = data;
  const currentTier = config.tiers[member.tier];

  // Active member dashboard — live DB config, daily action right above the fold
  const currentIdx = TIER_ORDER.indexOf(member.tier);
  const upgrades = TIER_ORDER.slice(currentIdx + 1).map((nextId) => ({
    tier: config.tiers[nextId],
    costNgn: Math.max(0, config.tiers[nextId].stakeNgn - currentTier.stakeNgn),
  }));
  const stepsArray =
    referrals.recoveryTarget <= 10 ? Array.from({ length: referrals.recoveryTarget }, (_, i) => i + 1) : [];
  const slotsLeft = Math.max(0, contributions.totalSlotsToday - contributions.usedToday);
  const showFirst48Hours = referrals.verifiedCount === 0 && contributions.thisWeekCount < 2;
  const totalPerReferral = currentTier.referralInstantCashNgn + currentTier.referralActivityCreditsNgn;
  const canonicalOrigin = getCanonicalOrigin(config.publicBaseUrl);
  const inviteUrl = `${canonicalOrigin}/?ref=${encodeURIComponent(member.referral_code)}`;
  const quickInviteMsg = buildInviteMessage({
    fullName: member.full_name,
    tier: member.tier,
    referralCode: member.referral_code,
    inviteUrl,
    config,
  });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-7">
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      {/* Compact Greeting */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <TierBadge tier={member.tier} label={currentTier.name} />
            <span className="text-sm font-mono text-ink-muted num">{member.member_code}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep mt-1 break-words">
            {greeting}, {member.full_name}
          </h1>
        </div>
        <div className="flex gap-2">
          <Link to="/card" className="btn-secondary btn-sm">My Card</Link>
          <Link to="/wallet" className="btn-primary btn-sm">Withdraw</Link>
        </div>
      </div>

      {/* Clean 2-Card Balance Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatTile
          tone="emerald"
          label="Withdrawable Cash"
          value={formatNgn(member.cash_balance_ngn)}
          footnote={`Next payday: Wed, ${formatReadableDate(data.nextWednesdayWat)}`}
        />
        <StatTile
          tone="gold"
          label="Credits Balance"
          value={formatNgn(member.credit_balance_ngn)}
          footnote="Use on extra daily slots & shop boost"
        />
      </div>

      {/* PRIMARY ACTION CARD — Right above the fold */}
      <section className="card-raised p-5 sm:p-7 space-y-5 border-t-4 border-t-emerald-deep">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold text-emerald-deep">
              {slotsLeft > 0 ? "Your 10-Second Daily Check-In" : "All Done for Today"}
            </h2>
            <p className="text-sm text-ink-muted num mt-0.5">
              Today: <strong>{contributions.usedToday} of {contributions.totalSlotsToday}</strong> done
              {contributions.boostSlotsToday > 0 ? ` (+${contributions.boostSlotsToday} boosted)` : ""}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-semibold border num shrink-0 bg-emerald-soft text-emerald-deep border-border-emerald">
            <CalendarCheck className="w-4 h-4" />
            {contributions.thisWeekCount} check-in{contributions.thisWeekCount === 1 ? "" : "s"} this week
          </span>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          {(["checkin", "share", "refer_action"] as ContributionActionType[]).map((actionId) => {
            const action = config.contributionActions[actionId];
            const Icon = actionId === "checkin" ? CalendarCheck : actionId === "share" ? Share2 : Users;
            return (
              <button
                key={actionId}
                type="button"
                disabled={slotsLeft === 0 || busyAction !== null}
                onClick={() => void handleContribution(actionId)}
                className="text-left rounded-xl border border-border-warm bg-ivory hover:border-emerald-deep hover:bg-emerald-soft/40 disabled:opacity-55 disabled:cursor-not-allowed p-4 transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon className="w-5 h-5 text-emerald-deep" />
                  <span className="text-sm font-bold text-gold-ink num">+{formatNgn(action.creditsNgn)}</span>
                </div>
                <div className="font-semibold text-base text-ink">{action.label}</div>
                <div className="text-xs text-ink-muted">
                  {busyAction === actionId ? "Saving..." : slotsLeft === 0 ? "Done for today" : "Tap to earn credits"}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* First 48 Hours — brand-new active members */}
      {showFirst48Hours && (
        <section className="card-surface p-5 sm:p-6 bg-paper-warm border-border-gold space-y-4">
          <div className="text-sm font-bold text-gold-ink">First 48 Hours · Four Quick Steps</div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="rounded-xl p-3.5 border bg-emerald-soft border-border-emerald text-emerald-deep">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> 1. Card active
              </div>
              <div className="text-xs mt-0.5">Ready to share</div>
            </div>
            <button
              type="button"
              onClick={() => void handleContribution("checkin")}
              disabled={slotsLeft === 0 || busyAction !== null}
              className="text-left rounded-xl p-3.5 border bg-paper border-border-warm hover:border-emerald-deep cursor-pointer"
            >
              <div className="font-semibold text-ink">2. First check-in</div>
              <div className="text-xs text-emerald-deep font-semibold mt-0.5 num">
                Tap here (+{formatNgn(config.contributionActions.checkin.creditsNgn)})
              </div>
            </button>
            <Link to="/card" className="rounded-xl p-3.5 border bg-paper border-border-warm hover:border-emerald-deep">
              <div className="font-semibold text-ink">3. Share your card</div>
              <div className="text-xs text-emerald-deep font-semibold mt-0.5">Open invite kit →</div>
            </Link>
            <Link to="/circle" className="rounded-xl p-3.5 border bg-paper border-border-warm hover:border-emerald-deep">
              <div className="font-semibold text-ink">4. Guide 1 friend in</div>
              <div className="text-xs text-emerald-deep font-semibold mt-0.5 num">
                {formatNgn(totalPerReferral)} direct cash →
              </div>
            </Link>
          </div>
        </section>
      )}

      {/* Friend Milestone + 1-Tap Invite Strip */}
      <section className="card-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-semibold text-emerald-deep">
              Your Friend Milestone ({Math.min(referrals.verifiedCount, referrals.recoveryTarget)} of{" "}
              {referrals.recoveryTarget})
            </h2>
            <p className="text-sm text-ink-muted num">
              {formatNgn(totalPerReferral)} direct cash per friend at your {currentTier.name} level.
            </p>
          </div>
          <Link
            to="/circle"
            className="text-sm font-semibold text-emerald-deep inline-flex items-center gap-1 hover:underline shrink-0"
          >
            Open My Circle <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {/* 1-Tap Personal Invite Shortcut */}
        <div className="rounded-xl bg-emerald-soft/60 border border-border-emerald p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-deep">Your Invite Code</div>
            <div className="font-mono text-base font-bold text-ink mt-0.5">{member.referral_code}</div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <a href={buildWhatsAppUrl(quickInviteMsg)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm">
              <Share2 className="w-4 h-4" /> Invite on WhatsApp
            </a>
            <CopyButton text={inviteUrl} label="Copy Link" copiedLabel="Link Copied" />
          </div>
        </div>

        <ProgressBar
          value={Math.min(referrals.verifiedCount, referrals.recoveryTarget)}
          max={referrals.recoveryTarget}
          tone="emerald"
        />

        {stepsArray.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5 pt-1">
            {stepsArray.map((n) => {
              const done = referrals.verifiedCount >= n;
              return (
                <div
                  key={n}
                  className={`rounded-xl p-3 text-center border ${
                    done ? "bg-emerald-deep border-emerald-deep text-white" : "bg-ivory border-border-warm text-ink-muted"
                  }`}
                >
                  <div className="font-bold text-sm flex items-center justify-center gap-1">
                    {done && <CheckCircle2 className="w-4 h-4" />}
                    Friend #{n}
                  </div>
                  <div className={`text-xs num mt-0.5 ${done ? "text-emerald-soft" : "text-ink-muted"}`}>
                    Up to {formatNgn(n * totalPerReferral)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 border-t border-sand text-sm text-ink-body num">
          <span>
            <strong>{referrals.verifiedCount}</strong> verified friends
          </span>
          <span>
            Referral cash earned:{" "}
            <strong className="text-emerald-deep">{formatNgn(referrals.totalInstantCashEarnedNgn)}</strong>
          </span>
          <span>
            Team bonuses earned: <strong className="text-gold-ink">{formatNgn(referrals.totalTeamDripCreditsNgn)}</strong>
          </span>
        </div>
      </section>

      {/* Spend Credits */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-emerald-deep">Use Your Credits</h2>
          <span className="text-sm font-bold text-gold-ink num">{formatNgn(member.credit_balance_ngn)} available</span>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          {(["slot_boost", "directory_boost"] as CreditStoreItemType[]).map((itemId) => {
            const item = config.creditStore[itemId];
            const canAfford = member.credit_balance_ngn >= item.costCreditsNgn;
            const Icon = itemId === "slot_boost" ? Sparkles : Store;
            return (
              <div key={itemId} className="card-surface p-5 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold-ink">
                    <Icon className="w-4 h-4" /> {item.effectLabel}
                  </div>
                  <h3 className="font-semibold text-base text-ink">{item.name}</h3>
                  <p className="text-sm text-ink-muted">{item.description}</p>
                </div>
                <button
                  type="button"
                  disabled={!canAfford || busyAction !== null}
                  onClick={() => void handleRedeem(itemId)}
                  className="btn-gold btn-sm w-full"
                >
                  {busyAction === itemId ? "Working..." : `Use ${formatNgn(item.costCreditsNgn)} Credits`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Upgrade Completion */}
      {upgrades.length > 0 && (
        <section className="card-surface p-5 sm:p-7 bg-paper-warm border-border-gold space-y-5">
          <div>
            <div className="text-sm font-bold text-gold-ink">Upgrades Build Directly on What You Have</div>
            <h2 className="font-display text-2xl font-semibold text-emerald-deep mt-0.5">
              Already {currentTier.name} — add only the difference
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {upgrades.map(({ tier: nextTier, costNgn }) => (
              <div key={nextTier.id} className="rounded-xl bg-paper border border-border-warm p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <TierBadge tier={nextTier.id} label={nextTier.name} />
                  {nextTier.id === "elder" && (
                    <span className="text-sm font-bold text-gold-ink num">{data.elderSlotsRemaining} left</span>
                  )}
                </div>
                <div className="font-display text-2xl font-bold text-ink num">
                  {formatNgn(costNgn)} more → {nextTier.name}
                </div>
                <div className="text-sm text-ink-muted num">
                  {formatNgn(nextTier.referralInstantCashNgn + nextTier.referralActivityCreditsNgn)} referral cash · {nextTier.dailySlots} daily slots
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleInitUpgrade(nextTier.id as "agent" | "elder")}
                  className={`w-full btn-sm ${nextTier.id === "elder" ? "btn-gold" : "btn-primary"}`}
                >
                  Upgrade to {nextTier.name}
                </button>
              </div>
            ))}
          </div>

          {upgradeCheckout && (
            <CheckoutPanel
              payment={upgradeCheckout}
              busy={busyAction !== null}
              title={`Upgrade to ${config.tiers[upgradeCheckout.targetTier].name}`}
              onRetry={() => void handleInitUpgrade(upgradeCheckout.targetTier as "agent" | "elder")}
            />
          )}
        </section>
      )}
    </div>
  );
}
