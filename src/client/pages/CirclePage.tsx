import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Share2, ShieldAlert, Sparkles, Users } from "lucide-react";
import { buildWhatsAppUrl } from "../../shared/labels";
import { formatReadableDate } from "../../shared/schedule";
import { TIERS, formatNgn } from "../../shared/tiers";
import type { CircleTreeResponse } from "../../shared/types";
import { TierBadge } from "../components/SealMark";
import { AlertBanner } from "../components/ui/AlertBanner";
import { EmptyState, ErrorRetryState, PageLoadingSkeleton } from "../components/ui/AsyncState";
import { CopyButton } from "../components/ui/CopyButton";
import { PageHeader } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { apiFetch } from "../lib/api";
import { getCanonicalOrigin } from "../lib/referral";

export function CirclePage() {
  const { member } = useAuth();
  const { config } = useSystemConfig();
  const [data, setData] = useState<CircleTreeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<CircleTreeResponse>("/api/member/circle");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your circle.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<CircleTreeResponse>("/api/member/circle")
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load your circle.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!member) return null;
  if (loading) return <PageLoadingSkeleton message="Loading your circle..." />;
  if (error || !data) return <ErrorRetryState message={error || "Could not load your circle."} onRetry={() => void load()} />;

  const origin = getCanonicalOrigin(config?.publicBaseUrl);
  const inviteUrl = `${origin}/?ref=${encodeURIComponent(member.referral_code)}`;
  const shareText = `Join my circle in the Community Agent Program with code ${member.referral_code}: ${inviteUrl}`;
  const isActive = member.status === "active";
  const myDripNgn = config?.tiers[member.tier].teamDripCreditsNgn ?? TIERS[member.tier].teamDripCreditsNgn;
  const agentDripNgn = config?.tiers.agent.teamDripCreditsNgn ?? TIERS.agent.teamDripCreditsNgn;
  const elderDripNgn = config?.tiers.elder.teamDripCreditsNgn ?? TIERS.elder.teamDripCreditsNgn;
  const tierName = (t: "starter" | "agent" | "elder") => config?.tiers[t].name ?? TIERS[t].name;
  const dripSummaryText =
    agentDripNgn === elderDripNgn
      ? `${tierName("agent")} & ${tierName("elder")} members receive ${formatNgn(agentDripNgn)} credits whenever a friend they invited earns real cash.`
      : `${tierName("agent")} receives ${formatNgn(agentDripNgn)} credits and ${tierName("elder")} receives ${formatNgn(elderDripNgn)} credits whenever a friend they invited earns real cash.`;
  const upgradeDripTargetText =
    agentDripNgn > 0 && elderDripNgn > 0 && agentDripNgn !== elderDripNgn
      ? `${tierName("agent")} (${formatNgn(agentDripNgn)}) or ${tierName("elder")} (${formatNgn(elderDripNgn)})`
      : elderDripNgn > 0 && agentDripNgn <= 0
        ? `${tierName("elder")} (${formatNgn(elderDripNgn)})`
        : `${tierName("agent")} or ${tierName("elder")} (${formatNgn(Math.max(agentDripNgn, elderDripNgn))})`;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-8">
      <PageHeader
        title="My Circle"
        subtitle="Friends you invited directly, friends they brought, and your team bonus history."
        actions={
          isActive ? (
            <div className="flex flex-wrap gap-2">
              <a href={buildWhatsAppUrl(shareText)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm">
                <Share2 className="w-4 h-4" /> Invite Friend
              </a>
              <CopyButton text={inviteUrl} label="Copy Link" copiedLabel="Link Copied" />
              <CopyButton text={member.referral_code} label={`Code: ${member.referral_code}`} copiedLabel="Code Copied" />
            </div>
          ) : undefined
        }
      />

      {!isActive && (
        <AlertBanner tone="warning">
          Your invite code (<span className="font-mono font-bold">{member.referral_code}</span>) only activates once
          your membership is active. Complete your activation first before sharing it with friends.
        </AlertBanner>
      )}

      {/* Friends You Invited Directly — mobile card stacks / desktop table */}
      <section className="card-surface overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-border-warm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-emerald-deep" />
            <h2 className="font-display text-2xl font-semibold text-emerald-deep">
              Friends You Invited ({data.level1Total})
            </h2>
          </div>
          {data.level1Total > data.level1.length && (
            <span className="text-xs text-ink-muted">Showing latest {data.level1.length}</span>
          )}
        </div>

        {data.level1.length === 0 ? (
          <EmptyState
            icon={<Users className="w-10 h-10" />}
            title="No friends invited yet"
            description="Share your WhatsApp invitation card to earn direct cash for every verified friend."
            action={<Link to="/card" className="btn-primary btn-sm">Open WhatsApp Kit</Link>}
          />
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-sand">
              {data.level1.map((r) => {
                const combinedRewardNgn = r.instant_amount_ngn + (r.activity_bonus_ngn || 0);
                const reasonText = r.self_referral_reason ? ` (${r.self_referral_reason})` : "";
                const guardNote = r.instant_paid_as === "credits" ? "credits only" : "flagged for review";
                return (
                  <div key={r.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-ink">{r.full_name}</span>
                          {r.status !== "active" && (
                            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-sand text-ink-muted">
                              {r.status}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-muted">{r.city_state} · {formatReadableDate(r.created_at)}</div>
                      </div>
                      <TierBadge tier={r.tier} label={tierName(r.tier)} />
                    </div>
                    {r.is_self_referral === 1 && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-crimson">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        Same-person guard{reasonText} — {guardNote}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 text-sm bg-ivory rounded-xl p-3 border border-border-warm">
                      <div>
                        <div className="text-xs text-ink-muted">Referral Reward</div>
                        <div className="font-bold text-emerald-deep num text-base">{formatNgn(combinedRewardNgn)}</div>
                      </div>
                      <div className="text-xs text-ink-muted capitalize font-medium">Paid as {r.instant_paid_as}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <table className="hidden md:table w-full text-left border-collapse">
              <thead>
                <tr className="bg-ivory text-sm text-ink-muted border-b border-border-warm">
                  <th className="py-3 px-6 font-semibold">Friend</th>
                  <th className="py-3 px-4 font-semibold">Level</th>
                  <th className="py-3 px-4 font-semibold">Referral Reward</th>
                  <th className="py-3 px-6 font-semibold">Paid As</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand text-sm">
                {data.level1.map((r) => {
                  const combinedRewardNgn = r.instant_amount_ngn + (r.activity_bonus_ngn || 0);
                  const reasonText = r.self_referral_reason ? ` (${r.self_referral_reason})` : "";
                  const guardNote = r.instant_paid_as === "credits" ? "credits only" : "flagged for review";
                  return (
                    <tr key={r.id} className="hover:bg-ivory/60">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-base text-ink">{r.full_name}</span>
                          {r.status !== "active" && (
                            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-sand text-ink-muted">
                              {r.status}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-muted">{r.city_state} · {formatReadableDate(r.created_at)}</div>
                        {r.is_self_referral === 1 && (
                          <div className="inline-flex items-center gap-1 text-xs font-semibold text-crimson mt-1">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" /> Same-person guard{reasonText} — {guardNote}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4"><TierBadge tier={r.tier} label={tierName(r.tier)} /></td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-emerald-deep num text-base">{formatNgn(combinedRewardNgn)}</div>
                      </td>
                      <td className="py-4 px-6">
                        <span className="text-sm text-ink-muted capitalize">{r.instant_paid_as}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      {/* Level 2 & Team Bonus History */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="card-surface p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold text-emerald-deep">
              Friends of Your Friends ({data.level2Total})
            </h2>
            {data.level2Total > data.level2.length && (
              <span className="text-xs text-ink-muted">Latest {data.level2.length}</span>
            )}
          </div>
          {data.level2.length === 0 ? (
            <p className="text-sm text-ink-muted">When friends you invited bring their own friends, they appear here.</p>
          ) : (
            <div className="divide-y divide-sand">
              {data.level2.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-ink">{m.full_name}</span>
                      {m.status !== "active" && (
                        <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-sand text-ink-muted">
                          {m.status}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink-muted">Invited by {m.upline_name} · {m.city_state}</div>
                  </div>
                  <TierBadge tier={m.tier} label={tierName(m.tier)} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card-surface p-5 sm:p-6 space-y-4 bg-paper-warm border-border-gold">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-gold-ink">
              <Sparkles className="w-5 h-5" />
              <h2 className="font-display text-2xl font-semibold">Team Bonus History</h2>
            </div>
            <span className="text-sm font-bold text-gold-ink num">
              Total: {formatNgn(data.teamDripTotalNgn)}
            </span>
          </div>
          <p className="text-sm text-ink-muted num">{dripSummaryText}</p>
          {data.teamDripLedger.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {myDripNgn <= 0
                ? `Complete your upgrade to ${upgradeDripTargetText} to receive team bonus credits.`
                : "Coach your invited friends toward their first reward to earn team bonuses."}
            </p>
          ) : (
            <div className="divide-y divide-border-gold/50">
              {data.teamDripLedger.map((entry) => (
                <div key={entry.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-ink">{entry.description}</div>
                    <div className="text-xs text-ink-muted">{formatReadableDate(entry.created_at)}</div>
                  </div>
                  <div className="font-bold text-gold-ink num shrink-0">+{formatNgn(entry.delta_ngn)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
