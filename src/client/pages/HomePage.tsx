import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Award, Handshake, ShieldCheck } from "lucide-react";
import { formatWeekLabel, sanitizeReferralCode } from "../../shared/format";
import { formatReadableDate } from "../../shared/schedule";
import { formatNgn, type TierId } from "../../shared/tiers";
import type { PublicOverviewResponse } from "../../shared/types";
import { AnchoredTierSelector } from "../components/AnchoredTierSelector";
import { SealMark } from "../components/SealMark";
import { Skeleton } from "../components/ui/AsyncState";
import { ProgressBar } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { ApiError, apiFetch } from "../lib/api";
import {
  clearStoredReferralCodeIfMatches,
  getJoinHref,
  setStoredReferralCode,
  useStoredReferralCode,
} from "../lib/referral";

function buildPromises(manualReviewThresholdNgn: number, minPayoutNgn: number) {
  return [
    {
      num: 1,
      title: "Real work earns real reward",
      text: "Every naira and credit comes from genuine, visible participation.",
    },
    {
      num: 2,
      title: "Simple numbers you can count",
      text: "Clear naira amounts you can read at a glance for every verified action.",
    },
    {
      num: 3,
      title: "Every Wednesday is payday",
      text: `Withdraw from ${formatNgn(minPayoutNgn)} on our weekly Wednesday schedule. Larger payouts above ${formatNgn(manualReviewThresholdNgn)} receive a quick safety check before dispatch.`,
    },
    {
      num: 4,
      title: "Small daily habits add up",
      text: "Check-ins, sharing, and following up with friends build credits for shop listings and daily standing.",
    },
    {
      num: 5,
      title: "Your age is respected here",
      text: "You are a respected Agent or Elder. Elders receive our highest payouts every Wednesday and priority standing.",
    },
    {
      num: 6,
      title: "Upgrade only when you are ready",
      text: "Start wherever feels comfortable. Moving up simply adds the difference to what you already have.",
    },
    {
      num: 7,
      title: "Every rule is in plain sight",
      text: "We show how money moves openly, from every capital stake to weekly Wednesday payouts.",
    },
  ];
}

export function HomePage() {
  const { member } = useAuth();
  const { config, error: configFailed } = useSystemConfig();
  const [searchParams] = useSearchParams();
  const storedRef = useStoredReferralCode();
  const urlRef = sanitizeReferralCode(searchParams.get("ref") || searchParams.get("referral"));
  const refCode = urlRef.length >= 3 ? urlRef : storedRef;
  const [overview, setOverview] = useState<PublicOverviewResponse | null>(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [previewTier, setPreviewTier] = useState<TierId | null>(null);
  const [refState, setRefState] = useState<{
    status: "idle" | "valid" | "invalid";
    queriedCode: string;
    referrer: { referralCode: string; displayName: string; city: string } | null;
  }>({ status: "idle", queriedCode: "", referrer: null });

  useEffect(() => {
    void apiFetch<PublicOverviewResponse>("/api/public/overview")
      .then((res) => {
        setOverview(res);
        setOverviewFailed(false);
      })
      .catch(() => setOverviewFailed(true));
  }, []);

  useEffect(() => {
    if (refCode.length < 3) return;
    let cancelled = false;
    void apiFetch<{ referralCode: string; displayName: string; city: string }>(
      `/api/public/referral/${encodeURIComponent(refCode)}`,
    )
      .then((res) => {
        if (!cancelled) {
          setStoredReferralCode(res.referralCode, { verified: true });
          setRefState({ status: "valid", queriedCode: refCode, referrer: res });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ApiError && err.status === 404) {
            clearStoredReferralCodeIfMatches(refCode);
          }
          setRefState({ status: "invalid", queriedCode: refCode, referrer: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refCode]);

  const activeReferrer =
    refCode.length >= 3 && refState.status === "valid" && refState.queriedCode === refCode
      ? refState.referrer
      : null;
  const refLookupFailed =
    refCode.length >= 3 && refState.status === "invalid" && refState.queriedCode === refCode;
  // Forward verified code; while still checking on slow 3G, pass raw urlRef; if invalid, never forward dead code!
  const joinHref = activeReferrer
    ? getJoinHref(activeReferrer.referralCode, false)
    : refLookupFailed
      ? getJoinHref(storedRef && storedRef !== refCode ? storedRef : undefined, false)
      : getJoinHref(urlRef.length >= 3 ? urlRef : storedRef, false);

  const starterStake = config?.tiers.starter.stakeNgn;
  const minPayoutNgn = config?.rules.minPayoutNgn ?? 2000;
  const topReferralCash = config
    ? Math.max(
        config.tiers.starter.referralInstantCashNgn + config.tiers.starter.referralActivityCreditsNgn,
        config.tiers.agent.referralInstantCashNgn + config.tiers.agent.referralActivityCreditsNgn,
        config.tiers.elder.referralInstantCashNgn + config.tiers.elder.referralActivityCreditsNgn,
      )
    : null;
  const hasRealWeeklyPayouts =
    Boolean(overview) &&
    (overview!.weeklyProof.totalPaidNgn > 0 || overview!.weeklyProof.membersPaidCount > 0);
  const promises = buildPromises(
    config?.rules.manualReviewThresholdNgn ?? 20000,
    minPayoutNgn,
  );

  return (
    <div>
      {/* Personal Referral Invitation Banner (guests only — prevents logged-in /join bounce loop) */}
      {!member && activeReferrer && (
        <div className="bg-emerald-deep text-white border-b border-emerald-dark">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm sm:text-base">
              <Handshake className="w-5 h-5 text-gold-highlight shrink-0" />
              <span>
                Invited by <strong>{activeReferrer.displayName}</strong> ({activeReferrer.city}) · Code{" "}
                <span className="font-mono bg-white/15 px-2 py-0.5 rounded">{activeReferrer.referralCode}</span>
              </span>
            </div>
            <Link to={joinHref} className="btn-gold btn-sm shrink-0">
              Accept Invitation
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}

      {/* BAND 1: Hero on Ivory */}
      <section className="px-4 sm:px-6 pt-10 sm:pt-14 pb-12 sm:pb-16">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gold-soft border border-border-gold text-gold-ink text-sm font-semibold">
              <Award className="w-4 h-4 shrink-0" />
              For Nigerians aged 51 and above
            </div>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-semibold text-emerald-deep leading-[1.1]">
              The hand that works.
              <br />
              The hand that earns.
            </h1>
            <p className="text-base sm:text-lg text-ink-body max-w-[54ch] leading-relaxed">
              A dignified cooperation circle built for traders, retirees, church fellowships, and market associations —
              people who already lead their own communities.
            </p>

            {/* Proverb + Safety Net callout */}
            <div className="border-l-4 border-gold pl-4 py-1">
              <div className="font-display text-xl sm:text-2xl text-emerald-deep font-semibold leading-snug">
                One hand washes the other. Yours never leaves empty.
              </div>
              <div className="text-sm text-ink-muted mt-1 leading-relaxed">
                {starterStake ? `Join from ${formatNgn(starterStake)}` : "Join at your own pace"} — clear rules,
                open ledgers, and real Wednesday payouts for every person you guide in.
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col sm:flex-row gap-3">
                {member ? (
                  <Link to="/dashboard" className="btn-primary btn-lg">
                    Go to My Dashboard
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                ) : (
                  <Link to={joinHref} className="btn-primary btn-lg">
                    Create Your Free Account
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                )}
                <Link to="/transparency" className="btn-secondary btn-lg">
                  See How It Works
                </Link>
              </div>
              {!member && (
                <p className="text-xs sm:text-sm text-ink-muted">
                  Creating your account is free. Take your time looking around inside.
                </p>
              )}
            </div>
          </div>

          {/* Live Proof / Founding Circle Card — NO fake numbers, NO cold-start ₦0 alarm */}
          <div className="lg:col-span-5">
            <div className="card-raised p-6 sm:p-7 space-y-5">
              <div className="flex items-center justify-between border-b border-border-warm pb-4">
                <div className="flex items-center gap-3">
                  <SealMark size={42} variant="gold" />
                  <div>
                    <div className="text-sm font-bold text-gold-ink">
                      {hasRealWeeklyPayouts ? "Live Weekly Proof" : "Founding Circle"}
                    </div>
                    <div className="font-display font-semibold text-lg text-emerald-deep">
                      {overview
                        ? hasRealWeeklyPayouts
                          ? formatWeekLabel(overview.weeklyProof.weekKey)
                          : "Now Welcoming Members"
                        : "Updated Wednesdays"}
                    </div>
                  </div>
                </div>
                {overview && (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold px-2.5 py-1 rounded-full bg-emerald-soft text-emerald-deep shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-deep" />
                    Open
                  </span>
                )}
              </div>

              {overview ? (
                <>
                  {hasRealWeeklyPayouts ? (
                    <div className="space-y-1">
                      <div className="text-sm text-ink-muted">Paid out to members this week</div>
                      <div className="font-display text-4xl font-bold text-emerald-deep num">
                        {formatNgn(overview.weeklyProof.totalPaidNgn)}
                      </div>
                      <div className="text-base text-ink-body">
                        sent to <strong className="num">{overview.weeklyProof.membersPaidCount}</strong> verified
                        members.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="font-display text-2xl sm:text-[26px] font-bold text-emerald-deep leading-snug">
                        First payout totals appear here every Wednesday
                      </div>
                      <p className="text-sm text-ink-body leading-relaxed">
                        Every figure published here comes straight from our verified Wednesday ledger.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-ivory border border-border-warm p-3.5">
                      <div className="text-ink-muted font-medium">Next Payday</div>
                      <div className="font-semibold text-ink mt-0.5">
                        Wed, {formatReadableDate(overview.weeklyProof.nextWednesdayDate)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-ivory border border-border-warm p-3.5">
                      <div className="text-ink-muted font-medium">Minimum Payout</div>
                      <div className="font-semibold text-emerald-deep mt-0.5 num">
                        From {formatNgn(minPayoutNgn)}
                      </div>
                    </div>
                  </div>

                  <div className="pt-1">
                    <ProgressBar
                      value={overview.elderSlots.used}
                      max={overview.elderSlots.max}
                      label={`Elder founding seats (${overview.elderSlots.remaining} left)`}
                      tone="gold"
                    />
                  </div>
                </>
              ) : overviewFailed ? (
                <p className="text-sm text-ink-muted py-4 leading-relaxed">
                  Live payout totals are published every Wednesday. Visit{" "}
                  <Link to="/transparency" className="text-emerald-deep font-semibold underline">
                    How It Works
                  </Link>{" "}
                  to see our full payout schedule and open rules.
                </p>
              ) : (
                <div className="space-y-3 py-1">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-10 w-48" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-6 w-full" />
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* BAND 2: Full-bleed Warm Parchment Pull-Quote */}
      <section className="bg-parchment border-y border-border-warm px-4 sm:px-6 py-10 sm:py-12">
        <div className="max-w-4xl mx-auto text-center space-y-2.5">
          <div className="text-xs sm:text-sm font-bold uppercase tracking-wider text-gold-ink">
            Simple enough to share at the family table
          </div>
          <p className="font-display italic text-2xl sm:text-3xl text-emerald-deep leading-snug">
            &ldquo;People our age helping each other earn — every Wednesday, with everything open for us to see.&rdquo;
          </p>
        </div>
      </section>

      {/* BAND 3: Three Real Actions — Open Editorial Columns */}
      <section className="px-4 sm:px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
              Three Real Actions. Steady Rewards.
            </h2>
            <p className="text-base sm:text-lg text-ink-muted mt-2">
              Every reward is tied to a real action you can see and count.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                num: "01",
                title: "Guide a Friend In",
                text: topReferralCash
                  ? `Earn up to ${formatNgn(topReferralCash)} direct cash for each verified member you introduce — paid straight to your balance the same day.`
                  : "Earn direct same-day cash for each verified member you introduce — paid straight to your balance.",
              },
              {
                num: "02",
                title: "Keep Up Daily",
                text: "Spend 10 seconds to check in, share your invitation card, or follow up with a friend. Daily habits grow your credits and shop visibility.",
              },
              {
                num: "03",
                title: "Collect Every Wednesday",
                text: `Withdraw from ${formatNgn(minPayoutNgn)} on our regular Wednesday payout rhythm straight to your verified Nigerian bank account.`,
              },
            ].map((item) => (
              <div key={item.num} className="border-t-2 border-emerald-deep pt-4 space-y-2">
                <div className="font-display text-2xl font-bold text-gold num">{item.num}</div>
                <h3 className="text-xl font-bold text-ink">{item.title}</h3>
                <p className="text-base text-ink-body leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BAND 4: Membership Levels — Calm, Conversational, High-to-Low Parity with ActivationFlow */}
      <section className="bg-parchment border-y border-border-warm px-4 sm:px-6 py-12 sm:py-16" id="tiers">
        <div className="max-w-xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
              Choose how you would like to join
            </h2>
            <p className="text-base text-ink-muted">
              Pay once, earn every Wednesday, and step up anytime by only paying the difference.
            </p>
          </div>

          {config ? (
            <div className="space-y-5">
              <AnchoredTierSelector
                config={config}
                selectedTier={previewTier}
                onSelectTier={setPreviewTier}
                elderSlotsRemaining={overview?.elderSlots.remaining ?? null}
              />

              <div className="space-y-2.5 pt-1">
                <Link
                  to={member ? "/dashboard" : joinHref}
                  className={`btn-lg w-full ${previewTier === "elder" ? "btn-gold" : "btn-primary"}`}
                >
                  {member ? "Open My Dashboard" : "Create Your Free Account"}
                  <ArrowRight className="w-5 h-5" />
                </Link>
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs sm:text-sm text-ink-muted">
                  <span>
                    {member
                      ? "Complete your member setup inside your dashboard."
                      : "Creating your account is free — choose your level inside."}
                  </span>
                  <Link
                    to="/transparency"
                    className="text-emerald-deep font-semibold inline-flex items-center gap-1 hover:underline"
                  >
                    See how every naira moves <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ) : configFailed ? (
            <div className="card-surface p-6 text-center text-sm text-ink-muted">
              Could not load live membership levels right now. Please refresh in a moment.
            </div>
          ) : (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-20 w-full rounded-2xl" />
              ))}
              <Skeleton className="h-14 w-full rounded-2xl" />
            </div>
          )}
        </div>
      </section>

      {/* BAND 6: Seven Promises — Plain Human Language */}
      <section className="px-4 sm:px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
                Seven Promises You Can Hold Us To
              </h2>
              <p className="text-base sm:text-lg text-ink-muted mt-1.5">
                Built with respect for elders and community leaders who already run their own circles.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-deep">
              <ShieldCheck className="w-5 h-5" />
              Weekly Wednesday payouts
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-x-10 border-t border-border-warm">
            {promises.map((p) => (
              <div key={p.num} className="flex gap-4 py-4 border-b border-border-warm">
                <span className="font-display font-bold text-lg text-gold num w-7 shrink-0">{p.num}.</span>
                <div>
                  <div className="font-semibold text-ink text-base">{p.title}</div>
                  <p className="text-sm text-ink-muted mt-0.5 leading-relaxed">{p.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BAND 7: Closing CTA Band */}
      <section className="bg-emerald-deep text-white px-4 sm:px-6 py-12 sm:py-14">
        <div className="max-w-4xl mx-auto text-center space-y-4">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold">
            Start With Dignity. Earn Every Wednesday.
          </h2>
          <p className="text-base sm:text-lg text-emerald-soft max-w-2xl mx-auto leading-relaxed">
            Create your free account in two minutes, look around inside your dashboard, and choose a level when you
            are ready.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <Link to={member ? "/dashboard" : joinHref} className="btn-gold btn-lg">
              {member ? "Open My Dashboard" : "Create Your Free Account"}
              <ArrowRight className="w-5 h-5" />
            </Link>
            {!member && (
              <Link to="/login" className="btn btn-lg bg-white/10 text-white border border-white/30 hover:bg-white/20">
                Sign In to My Account
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
