import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Lock, ShieldCheck } from "lucide-react";
import { formatReadableDate } from "../../shared/schedule";
import { PROGRAM_RULES, TIERS, TIER_ORDER, formatNgn, type TierId } from "../../shared/tiers";
import type { PublicOverviewResponse } from "../../shared/types";
import { TierBadge } from "../components/SealMark";
import { AlertBanner } from "../components/ui/AlertBanner";
import { EmptyState, Skeleton } from "../components/ui/AsyncState";
import { PageHeader, Tabs } from "../components/ui/Primitives";
import { useSystemConfig } from "../context/ConfigContext";
import { apiFetch } from "../lib/api";

export function TransparencyPage() {
  const { config } = useSystemConfig();
  const [selectedTier, setSelectedTier] = useState<TierId>("starter");
  const [overview, setOverview] = useState<PublicOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    void apiFetch<PublicOverviewResponse>("/api/public/overview")
      .then(setOverview)
      .catch(() => setError("Could not load recent payouts right now."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let cancelled = false;
    void apiFetch<PublicOverviewResponse>("/api/public/overview")
      .then((res) => {
        if (!cancelled) {
          setOverview(res);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load recent payouts right now.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rules = config?.rules;
  const liveTier = config?.tiers[selectedTier];
  const fallbackTier = TIERS[selectedTier];
  const tierName = liveTier?.name ?? fallbackTier.name;
  const stakeNgn = liveTier?.stakeNgn ?? fallbackTier.stakeNgn;
  const referralCash =
    (liveTier?.referralInstantCashNgn ?? fallbackTier.referralInstantCashNgn) +
    (liveTier?.referralActivityCreditsNgn ?? fallbackTier.referralActivityCreditsNgn);
  const remainingPool = Math.max(0, stakeNgn - referralCash);
  const rawReservePct = liveTier?.stakeFlowReservePct ?? 70;
  const rawOpsPct = liveTier?.stakeFlowOpsPct ?? 30;
  const rawSum = rawReservePct + rawOpsPct;
  const reserveRatio = rawSum > 0 ? rawReservePct / rawSum : 0.7;
  const reserveAmount = Math.round(remainingPool * reserveRatio);
  const opsAmount = Math.max(0, remainingPool - reserveAmount);
  const pctCash = stakeNgn > 0 ? Math.round((referralCash / stakeNgn) * 100) : 0;
  const pctReserve = stakeNgn > 0 ? Math.round((reserveAmount / stakeNgn) * 100) : 0;
  const pctOps = Math.max(0, 100 - pctCash - pctReserve);

  const starterReward =
    (config?.tiers.starter.referralInstantCashNgn ?? TIERS.starter.referralInstantCashNgn) +
    (config?.tiers.starter.referralActivityCreditsNgn ?? TIERS.starter.referralActivityCreditsNgn);
  const agentReward =
    (config?.tiers.agent.referralInstantCashNgn ?? TIERS.agent.referralInstantCashNgn) +
    (config?.tiers.agent.referralActivityCreditsNgn ?? TIERS.agent.referralActivityCreditsNgn);
  const elderReward =
    (config?.tiers.elder.referralInstantCashNgn ?? TIERS.elder.referralInstantCashNgn) +
    (config?.tiers.elder.referralActivityCreditsNgn ?? TIERS.elder.referralActivityCreditsNgn);

  const minPayout = rules?.minPayoutNgn ?? PROGRAM_RULES.MIN_PAYOUT_NGN;
  const reviewThreshold = rules?.manualReviewThresholdNgn ?? PROGRAM_RULES.MANUAL_REVIEW_THRESHOLD_NGN;
  const lockDays = rules?.growthLockDays ?? PROGRAM_RULES.GROWTH_LOCK_DAYS;
  const lockBonusPct = Math.round((rules?.growthLockBonusRate ?? PROGRAM_RULES.GROWTH_LOCK_BONUS_RATE) * 100);
  const agentDrip = config?.tiers.agent.teamDripCreditsNgn ?? TIERS.agent.teamDripCreditsNgn;
  const elderDrip = config?.tiers.elder.teamDripCreditsNgn ?? TIERS.elder.teamDripCreditsNgn;
  const agentName = config?.tiers.agent.name ?? "Agent";
  const elderName = config?.tiers.elder.name ?? "Elder";
  const teamDripFaqText =
    agentDrip === elderDrip
      ? `${agentName} & ${elderName} members earn ${formatNgn(agentDrip)} credits`
      : `${agentName} members earn ${formatNgn(agentDrip)} credits and ${elderName} members earn ${formatNgn(elderDrip)} credits`;
  const slotBoostLabel = config?.creditStore.slot_boost.effectLabel ?? "+2 slots today";
  const dirBoostLabel = config?.creditStore.directory_boost.effectLabel ?? "Featured for 7 days";

  const faqs = [
    {
      q: "Will I ever have to pay more to collect what I earned?",
      a: "Never. Rewards release for real action, never for extra payment or top-ups.",
    },
    {
      q: "How does the Community Payout & Stability Reserve work?",
      a: "A clear share of every stake goes into our Community Payout & Stability Reserve so Wednesday payouts stay reliable and on schedule.",
    },
    {
      q: "How are referral rewards calculated when friends join at different levels?",
      a: "To keep every naira in the community pool balanced and sustainable, referral rewards match the lower of your level and the level your friend chooses when joining.",
    },
    {
      q: "What if a friend I brought collects and slows down?",
      a: `Everyone who stays earns credits and a shop listing. Plus ${teamDripFaqText} whenever a friend they invited earns real cash.`,
    },
    {
      q: "What are credits good for?",
      a: `Daily check-in slot boosts (${slotBoostLabel}), directory shop listings (${dirBoostLabel}), and optional Growth Lock bonuses.`,
    },
    {
      q: `Why is there a review above ${formatNgn(reviewThreshold)}?`,
      a: `Withdrawals above ${formatNgn(reviewThreshold)} get a quick human check within 24–48 hours before Wednesday payday to keep everyone's funds safe.`,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
      <PageHeader
        eyebrow="Every Rule in Plain Sight"
        title="How Money Moves"
        subtitle="Every rule is open, simple, and easy to follow from day one."
      />

      {/* Interactive Stake Flow with proportional stacked bar (reads live admin DB config splits!) */}
      <section className="card-surface p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">
            Where Every Stake Goes
          </h2>
          <Tabs
            tabs={TIER_ORDER.map((id) => ({ id, label: config?.tiers[id].name ?? TIERS[id].name }))}
            active={selectedTier}
            onChange={setSelectedTier}
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold text-ink-muted">Total {tierName} stake</span>
            <span className="font-display text-3xl font-bold text-emerald-deep num">{formatNgn(stakeNgn)}</span>
          </div>
          <div className="h-5 w-full rounded-full overflow-hidden flex bg-sand" aria-label="Stake allocation bar">
            <div className="bg-emerald-deep h-full" style={{ width: `${pctCash}%` }} title={`Instant Referral Cash: ${pctCash}%`} />
            <div className="bg-emerald-mid/40 h-full" style={{ width: `${pctReserve}%` }} title={`Payout & Stability Reserve: ${pctReserve}%`} />
            <div className="bg-gold h-full" style={{ width: `${pctOps}%` }} title={`Operations & Cards: ${pctOps}%`} />
          </div>
          <div className="grid sm:grid-cols-3 gap-4 pt-2">
            <div className="border-l-4 border-emerald-deep pl-3.5">
              <div className="text-sm font-semibold text-emerald-deep num">{formatNgn(referralCash)} ({pctCash}%)</div>
              <div className="text-sm text-ink-muted">Instant Referral Cash to the friend who invited you</div>
            </div>
            <div className="border-l-4 border-emerald-mid/50 pl-3.5">
              <div className="text-sm font-semibold text-ink num">{formatNgn(reserveAmount)} ({pctReserve}%)</div>
              <div className="text-sm text-ink-muted">Payout &amp; Stability Reserve — keeps Wednesday payouts reliable and on schedule</div>
            </div>
            <div className="border-l-4 border-gold pl-3.5">
              <div className="text-sm font-semibold text-gold-ink num">{formatNgn(opsAmount)} ({pctOps}%)</div>
              <div className="text-sm text-ink-muted">Operations &amp; Cards — member cards, SMS/payment fees, and support</div>
            </div>
          </div>
        </div>

        <AlertBanner tone="info">
          <strong>Full Referral Reward in Cash:</strong> The complete referral reward (
          <span className="num">{formatNgn(starterReward)}</span> Starter /{" "}
          <span className="num">{formatNgn(agentReward)}</span> Agent /{" "}
          <span className="num">{formatNgn(elderReward)}</span> Elder) is paid directly in cash — with no split bonus credits and no waiting period.
        </AlertBanner>
      </section>

      {/* Rules in two clean open columns */}
      <section className="grid md:grid-cols-2 gap-8 border-t border-border-warm pt-10">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 text-emerald-deep">
            <ShieldCheck className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-2xl font-semibold">Safety Rules</h2>
          </div>
          <ul className="space-y-3 text-base text-ink-body">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span><strong>One phone &amp; bank = one Agent ID.</strong> Referring yourself earns credits only, never cash.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Direct cash referral rewards.</strong> The full reward (<span className="num">{formatNgn(starterReward)}</span> / <span className="num">{formatNgn(agentReward)}</span> / <span className="num">{formatNgn(elderReward)}</span>) is paid straight to your cash balance once your friend joins.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Balanced level matching.</strong> Referral rewards follow the lower of your level and your
                friend&apos;s joining level so the reserve stays solid.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Wednesday payday.</strong> Minimum <span className="num">{formatNgn(minPayout)}</span>. Amounts
                above <span className="num">{formatNgn(reviewThreshold)}</span> get a 24–48 hr check.
              </span>
            </li>
          </ul>
        </div>
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 text-gold-ink">
            <Lock className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-2xl font-semibold">Member Standing &amp; Honest Value</h2>
          </div>
          <ul className="space-y-3 text-base text-ink-body">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Community Payout &amp; Stability Reserve.</strong>{" "}
                A dedicated reserve share helps keep Wednesday payouts steady and on schedule.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-gold-ink shrink-0 mt-0.5" />
              <span>
                <strong>Optional {lockDays}-day Growth Lock (+{lockBonusPct}% credits).</strong> Always a choice, never required.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span><strong>Value from real action.</strong> Warm introductions, daily activity, and a trusted member network sustain the circle.</span>
            </li>
          </ul>
        </div>
      </section>

      {/* Accordion FAQ */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">Common Questions</h2>
        <div className="border-t border-border-warm divide-y divide-border-warm">
          {faqs.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="flex items-center justify-between gap-4 cursor-pointer list-none font-semibold text-base text-ink">
                <span>{item.q}</span>
                <ChevronDown className="w-5 h-5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <p className="text-base text-ink-muted mt-2 pr-6">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Recent Verified Payouts — desktop table / mobile stacked cards */}
      <section className="card-surface overflow-hidden">
        <div className="p-6 border-b border-border-warm flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-semibold text-emerald-deep">Recent Verified Payouts</h2>
            <p className="text-sm text-ink-muted">Names shortened to protect member privacy.</p>
          </div>
          {overview && (
            <div className="sm:text-right">
              <div className="text-sm text-ink-muted">Paid this week</div>
              <div className="font-display text-2xl font-bold text-emerald-deep num">
                {formatNgn(overview.weeklyProof.totalPaidNgn)}
              </div>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : error ? (
          <div className="p-6">
            <AlertBanner tone="error">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span>{error}</span>
                <button type="button" onClick={load} className="underline font-semibold cursor-pointer">
                  Retry
                </button>
              </div>
            </AlertBanner>
          </div>
        ) : (overview?.recentPaidBatches.length ?? 0) === 0 ? (
          <EmptyState title="No payouts yet" description="Completed Wednesday payouts will appear here automatically." />
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-sand">
              {overview!.recentPaidBatches.map((row) => (
                <div key={row.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold text-ink truncate">{row.displayName}</div>
                    <div className="flex items-center gap-2 text-sm text-ink-muted">
                      <TierBadge tier={row.tier} label={config?.tiers[row.tier].name} />
                      <span>{row.city}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-emerald-deep num">{formatNgn(row.amountNgn)}</div>
                    <div className="text-xs text-ink-muted">{formatReadableDate(row.paidAt)}</div>
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <table className="hidden md:table w-full text-left border-collapse">
              <thead>
                <tr className="bg-ivory text-sm text-ink-muted border-b border-border-warm">
                  <th className="py-3 px-6 font-semibold">Member</th>
                  <th className="py-3 px-4 font-semibold">Level</th>
                  <th className="py-3 px-4 font-semibold">City</th>
                  <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3 px-6 font-semibold text-right">Paid Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand text-base">
                {overview!.recentPaidBatches.map((row) => (
                  <tr key={row.id} className="hover:bg-ivory/60">
                    <td className="py-3.5 px-6 font-semibold text-ink">{row.displayName}</td>
                    <td className="py-3.5 px-4"><TierBadge tier={row.tier} label={config?.tiers[row.tier].name} /></td>
                    <td className="py-3.5 px-4 text-ink-muted">{row.city}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-emerald-deep num">{formatNgn(row.amountNgn)}</td>
                    <td className="py-3.5 px-6 text-right text-sm text-ink-muted">{formatReadableDate(row.paidAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
