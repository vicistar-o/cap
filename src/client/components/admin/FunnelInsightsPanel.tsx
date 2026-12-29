import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Headphones,
  Landmark,
  MessageSquareText,
  Mic,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  TrendingDown,
  Users,
} from "lucide-react";
import {
  formatDurationMs,
  formatTelemetryEventLabel,
  getFunnelStepLabel,
  getTelemetryCategoryLabel,
  type TelemetryInsightsResponse,
  type TelemetryRecentEventItem,
} from "../../../shared/telemetry";
import { EmptyState } from "../ui/AsyncState";

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-NG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function DeviceIcon({ device }: { device: string | null }) {
  if (device === "desktop") return <Monitor className="w-3.5 h-3.5 shrink-0" />;
  if (device === "tablet") return <Tablet className="w-3.5 h-3.5 shrink-0" />;
  return <Smartphone className="w-3.5 h-3.5 shrink-0" />;
}

function CategoryPill({ category }: { category: string }) {
  const cls =
    category === "error"
      ? "bg-crimson-soft text-crimson border-crimson-border"
      : category === "conversion"
        ? "bg-emerald-soft text-emerald-deep border-border-emerald"
        : category === "payment" || category === "verification"
          ? "bg-gold-soft text-gold-ink border-border-gold"
          : "bg-parchment text-ink-body border-border-warm";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cls}`}>
      {getTelemetryCategoryLabel(category)}
    </span>
  );
}

function BreakdownCard({
  title,
  items,
  labelMap,
  tone = "emerald",
}: {
  title: string;
  items: Array<{ key: string; members: number; pct: number }>;
  labelMap: Record<string, string>;
  tone?: "emerald" | "gold";
}) {
  return (
    <div className="card-surface p-4 sm:p-5 space-y-3.5">
      <h3 className="font-semibold text-base text-emerald-deep">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">No recorded data in this window.</p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-ink-body break-words">
                  {labelMap[item.key] ?? item.key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                </span>
                <span className="num text-ink-muted shrink-0 font-semibold">
                  {item.members} ({item.pct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-sand overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    tone === "gold" ? "bg-gold" : "bg-emerald-deep"
                  }`}
                  style={{ width: `${Math.max(item.members > 0 ? 4 : 0, Math.min(100, item.pct))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EventFeedRow({ event }: { event: TelemetryRecentEventItem }) {
  const isError = event.category === "error" || event.event_name.includes("failed") || event.event_name.includes("error");
  return (
    <Link
      to={`/operator/users/${event.member_id}`}
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl border border-border-warm bg-paper hover:bg-emerald-soft/40 hover:border-border-emerald transition-colors"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-semibold text-sm break-words ${isError ? "text-crimson" : "text-ink"}`}>
            {formatTelemetryEventLabel(event.event_name)}
          </span>
          <CategoryPill category={event.category} />
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
          <span className="font-semibold text-emerald-deep break-words">{event.full_name}</span>
          <span className="num">{event.member_code}</span>
          {event.step_name && (
            <span className="inline-flex items-center gap-1">
              <ArrowRight className="w-3 h-3 shrink-0" />
              {getFunnelStepLabel(event.step_name)}
            </span>
          )}
          {event.step_duration_ms !== null && event.step_duration_ms > 0 && (
            <span className="inline-flex items-center gap-1 num">
              <Clock className="w-3 h-3 shrink-0" />
              {formatDurationMs(event.step_duration_ms)}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-ink-muted shrink-0">
        {event.device_class && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-parchment text-ink-body capitalize">
            <DeviceIcon device={event.device_class} />
            {event.device_class}
          </span>
        )}
        <span className="num whitespace-nowrap">{formatShortTime(event.created_at)}</span>
      </div>
    </Link>
  );
}

export interface FunnelInsightsPanelProps {
  data: TelemetryInsightsResponse;
  windowDays?: number | null;
  onWindowChange?: (days: number | null) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

const WINDOW_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: null, label: "All time" },
];

export function FunnelInsightsPanel({
  data,
  windowDays = null,
  onWindowChange,
  onRefresh,
  refreshing = false,
}: FunnelInsightsPanelProps) {
  const [feedTab, setFeedTab] = useState<"all" | "friction" | "inquiries">("all");
  const { totals, funnel } = data;

  const biggestDrop = useMemo(() => {
    let best: (typeof funnel)[number] | null = null;
    for (const step of funnel) {
      if (step.depth === 0) continue;
      if (step.stoppedMembers > 0 && (!best || step.stoppedMembers > best.stoppedMembers)) {
        best = step;
      }
    }
    return best;
  }, [funnel]);

  const conversionRatePct =
    totals.trackedMembers > 0
      ? Math.round((totals.activeConvertedMembers / totals.trackedMembers) * 1000) / 10
      : 0;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Controls Bar */}
      {(onWindowChange || onRefresh) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {onWindowChange && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Time window">
              {WINDOW_OPTIONS.map((opt) => {
                const selected = windowDays === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onWindowChange(opt.value)}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-colors border ${
                      selected
                        ? "bg-emerald-deep text-white border-emerald-deep"
                        : "bg-paper text-ink-body border-border-warm hover:bg-emerald-soft hover:text-emerald-deep"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="btn-secondary btn-sm self-start sm:self-auto"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          )}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-surface p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
            <Users className="w-3.5 h-3.5 text-emerald-deep shrink-0" />
            <span>Tracked Members</span>
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-emerald-deep num">
            {totals.trackedMembers}
          </div>
          <div className="text-xs text-ink-muted num">
            {totals.activeConvertedMembers} active ({conversionRatePct}%)
          </div>
        </div>

        <div className="card-surface p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
            <Activity className="w-3.5 h-3.5 text-gold-ink shrink-0" />
            <span>Total Events</span>
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-ink num">
            {totals.totalEvents.toLocaleString()}
          </div>
          <div className="text-xs text-ink-muted num">
            {totals.totalSessions} sessions · avg {formatDurationMs(totals.avgTimeInFlowMs)}
          </div>
        </div>

        <div className="card-surface p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
            <Landmark className="w-3.5 h-3.5 text-emerald-deep shrink-0" />
            <span>Bank Verified</span>
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-emerald-deep num">
            {totals.bankVerifiedMembers}
          </div>
          <div className={`text-xs num ${totals.bankVerifyFailureRatePct >= 25 ? "text-crimson font-semibold" : "text-ink-muted"}`}>
            {totals.bankVerifyFailures} / {totals.bankVerifyAttempts} failed ({totals.bankVerifyFailureRatePct}%)
          </div>
        </div>

        <div className="card-surface p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-muted">
            <Headphones className="w-3.5 h-3.5 text-gold-ink shrink-0" />
            <span>Audio Qualified</span>
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-gold-ink num">
            {totals.audioQualifiedMembers}
          </div>
          <div className={`text-xs num ${totals.audioErrorCount > 0 ? "text-crimson font-semibold" : "text-ink-muted"}`}>
            {totals.audioPlayCount} plays · {totals.audioErrorCount} errors
          </div>
        </div>
      </div>

      {/* Secondary Friction Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Flow Opens</div>
          <div className="text-lg font-bold text-ink num">{totals.totalFlowOpens}</div>
        </div>
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Reader Done</div>
          <div className="text-lg font-bold text-emerald-deep num">{totals.readerCompletedMembers}</div>
        </div>
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Back Presses</div>
          <div className="text-lg font-bold text-ink num">{totals.backNavigations}</div>
        </div>
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Exit Prompts</div>
          <div className="text-lg font-bold text-gold-ink num">{totals.exitAttempts}</div>
        </div>
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Checkout Opens</div>
          <div className="text-lg font-bold text-emerald-deep num">{totals.checkoutOpenCount}</div>
        </div>
        <div className="rounded-xl border border-border-warm bg-paper-warm p-3 space-y-0.5">
          <div className="text-[11px] font-bold uppercase text-ink-muted">Questions Sent</div>
          <div className="text-lg font-bold text-ink num">{totals.inquiriesSubmitted}</div>
        </div>
      </div>

      {/* Activation Funnel Waterfall */}
      <section className="card-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
              Activation Funnel Drop-off
            </h2>
            <p className="text-sm text-ink-muted">
              Cumulative members reaching each step, average dwell time, and where drop-offs occur.
            </p>
          </div>
          {biggestDrop && (
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-crimson-soft border border-crimson-border px-3 py-2 text-xs font-semibold text-crimson self-start sm:self-auto">
              <TrendingDown className="w-4 h-4 shrink-0" />
              <span>
                Highest stop: {biggestDrop.label} ({biggestDrop.stoppedMembers})
              </span>
            </div>
          )}
        </div>

        {totals.trackedMembers === 0 ? (
          <EmptyState
            icon={<Activity className="w-8 h-8" />}
            title="No funnel activity yet"
            description="Once members open the activation flow in this timeframe, step conversion and dwell insights will appear here."
          />
        ) : (
          <div className="space-y-3">
            {funnel.map((step) => {
              const barPct = Math.max(step.reachedMembers > 0 ? 3 : 0, Math.min(100, step.conversionFromStartPct));
              const isHighStop = biggestDrop?.step === step.step && step.stoppedMembers > 0;
              return (
                <div
                  key={step.step}
                  className={`rounded-xl border p-3 sm:p-3.5 space-y-2 ${
                    isHighStop ? "bg-crimson-soft/40 border-crimson-border" : "bg-paper-warm border-border-warm"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-soft text-emerald-deep text-xs font-bold num shrink-0">
                        {step.depth}
                      </span>
                      <Link
                        to={`/operator/users?minDepth=${step.depth}`}
                        className="font-semibold text-sm sm:text-base text-ink hover:text-emerald-deep hover:underline break-words"
                      >
                        {step.label}
                      </Link>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm num">
                      <span className="font-bold text-emerald-deep">
                        {step.reachedMembers} ({step.conversionFromStartPct}%)
                      </span>
                      {step.stoppedMembers > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gold-soft border border-border-gold text-gold-ink font-semibold text-xs">
                          {step.stoppedMembers} stopped
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-3 rounded-full bg-sand overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isHighStop ? "bg-crimson" : step.depth >= 11 ? "bg-gold" : "bg-emerald-deep"
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted num">
                    <span>From previous step: {step.conversionFromPrevPct}%</span>
                    {step.dropoffPct > 0 && (
                      <span className={step.dropoffPct >= 30 ? "text-crimson font-semibold" : ""}>
                        Drop-off: {step.dropoffPct}%
                      </span>
                    )}
                    <span>Avg dwell: {formatDurationMs(step.avgDwellMs)}</span>
                    <span>{step.eventCount} events</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <BreakdownCard
          title="Devices"
          items={data.deviceBreakdown.map((d) => ({ key: d.deviceClass, members: d.members, pct: d.pct }))}
          labelMap={{ mobile: "Mobile Phone", tablet: "Tablet", desktop: "Desktop", unknown: "Unknown" }}
        />
        <BreakdownCard
          title="Payout Choice"
          tone="gold"
          items={data.payoutMethodBreakdown.map((p) => ({ key: p.method, members: p.members, pct: p.pct }))}
          labelMap={{ bank: "Bank Account", wallet: "CAP Wallet", unset: "Not chosen yet" }}
        />
        <BreakdownCard
          title="Alert Channel"
          items={data.notifChannelBreakdown.map((n) => ({ key: n.channel, members: n.members, pct: n.pct }))}
          labelMap={{ whatsapp: "WhatsApp", sms: "SMS", email: "Email", unset: "Not chosen yet" }}
        />
      </div>

      {/* Top Friction Signals */}
      {data.topFrictionEvents.length > 0 && (
        <section className="card-surface p-4 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-crimson shrink-0" />
            <h2 className="font-display text-xl font-semibold text-emerald-deep">
              Top Friction Signals
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.topFrictionEvents.map((item) => (
              <div
                key={item.eventName}
                className="rounded-xl border border-border-warm bg-paper-warm p-3.5 space-y-1"
              >
                <div className="font-semibold text-sm text-ink break-words">{item.label}</div>
                <div className="flex items-center justify-between gap-2 text-xs text-ink-muted num">
                  <span>{item.count} events</span>
                  <span className="font-semibold text-crimson">{item.uniqueMembers} members</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Feed Tabs */}
      <section className="card-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
            Recent Telemetry Feed
          </h2>
          <div className="flex flex-wrap gap-2" role="tablist">
            {(
              [
                { id: "all", label: "All Events", count: data.recentEvents.length },
                { id: "friction", label: "Friction", count: data.recentHighFriction.length },
                { id: "inquiries", label: "Questions", count: data.recentInquiries.length },
              ] as const
            ).map((tab) => {
              const selected = feedTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setFeedTab(tab.id)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
                    selected
                      ? "bg-emerald-deep text-white border-emerald-deep"
                      : "bg-paper text-ink-body border-border-warm hover:bg-emerald-soft hover:text-emerald-deep"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold num ${
                      selected ? "bg-white/20 text-white" : "bg-parchment text-ink-muted"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {feedTab === "all" && (
          data.recentEvents.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-7 h-7" />}
              title="No recent events"
              description="Member telemetry events will appear here as soon as members interact with the activation flow."
            />
          ) : (
            <div className="space-y-2.5">
              {data.recentEvents.map((evt) => (
                <EventFeedRow key={evt.id} event={evt} />
              ))}
            </div>
          )
        )}

        {feedTab === "friction" && (
          data.recentHighFriction.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle className="w-7 h-7" />}
              title="No friction events recorded"
              description="Errors, failed bank checks, audio issues, skips, and exit prompts will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {data.recentHighFriction.map((evt) => (
                <EventFeedRow key={evt.id} event={evt} />
              ))}
            </div>
          )
        )}

        {feedTab === "inquiries" && (
          data.recentInquiries.length === 0 ? (
            <EmptyState
              icon={<MessageSquareText className="w-7 h-7" />}
              title="No member questions yet"
              description="Questions sent from the exit-intent help prompt will show up here for follow-up."
            />
          ) : (
            <div className="space-y-3">
              {data.recentInquiries.map((inq) => (
                <div
                  key={inq.id}
                  className="rounded-xl border border-border-warm bg-paper-warm p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {inq.member_id ? (
                      <Link
                        to={`/operator/users/${inq.member_id}`}
                        className="font-semibold text-sm text-emerald-deep hover:underline break-words"
                      >
                        {inq.full_name || "Member"} {inq.member_code ? `(${inq.member_code})` : ""}
                      </Link>
                    ) : (
                      <span className="font-semibold text-sm text-ink">Member question</span>
                    )}
                    <span className="text-xs text-ink-muted num">{formatShortTime(inq.created_at)}</span>
                  </div>
                  <p className="text-sm text-ink-body break-words">{inq.question}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    {inq.has_voice_note === 1 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-soft border border-border-gold text-gold-ink font-semibold num">
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                        Voice note ({inq.voice_duration_sec}s)
                      </span>
                    )}
                    {inq.contact_info && (
                      <span className="px-2.5 py-1 rounded-full bg-parchment border border-border-warm break-all">
                        {inq.contact_info}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </section>
    </div>
  );
}
