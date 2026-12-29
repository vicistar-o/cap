import { useMemo, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Headphones,
  Landmark,
  Layers,
  MessageSquareText,
  Mic,
  Monitor,
  Play,
  Search,
  Smartphone,
  Tablet,
} from "lucide-react";
import {
  FUNNEL_STEPS,
  TELEMETRY_CATEGORIES,
  formatDurationMs,
  formatTelemetryEventLabel,
  getFunnelStepLabel,
  getTelemetryCategoryLabel,
  type MemberTelemetryDetailResponse,
  type TelemetryEventRow,
} from "../../../shared/telemetry";
import { EmptyState } from "../ui/AsyncState";

function formatEventTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-NG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function safeParseMeta(evt: TelemetryEventRow): Record<string, unknown> {
  if (evt.metadata && typeof evt.metadata === "object") return evt.metadata;
  try {
    const parsed = JSON.parse(evt.metadata_json || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function DeviceChip({ device, viewport }: { device: string | null; viewport: string | null }) {
  if (!device && !viewport) return null;
  const Icon = device === "desktop" ? Monitor : device === "tablet" ? Tablet : Smartphone;
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-parchment text-ink-body text-[11px] font-medium num">
      <Icon className="w-3 h-3 shrink-0" />
      <span className="capitalize">{device || "device"}</span>
      {viewport ? ` · ${viewport}` : ""}
    </span>
  );
}

function formatMetaValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") return String(val);
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function EventTimelineItem({ evt }: { evt: TelemetryEventRow }) {
  const [expanded, setExpanded] = useState(false);
  const meta = useMemo(() => safeParseMeta(evt), [evt]);
  const metaEntries = Object.entries(meta);
  const isError =
    evt.category === "error" ||
    evt.event_name.includes("failed") ||
    evt.event_name.includes("error");
  const isConversion = evt.category === "conversion" || evt.event_name.includes("succeeded") || evt.event_name.includes("qualified");
  const isBack = evt.direction === "back" || evt.event_name.includes("back");

  const dotCls = isError
    ? "bg-crimson"
    : isConversion
      ? "bg-emerald-deep"
      : isBack
        ? "bg-gold"
        : "bg-border-strong";

  const pillCls = isError
    ? "bg-crimson-soft text-crimson border-crimson-border"
    : isConversion
      ? "bg-emerald-soft text-emerald-deep border-border-emerald"
      : evt.category === "payment" || evt.category === "verification"
        ? "bg-gold-soft text-gold-ink border-border-gold"
        : "bg-parchment text-ink-body border-border-warm";

  return (
    <div className="relative pl-6 sm:pl-7">
      <span
        aria-hidden="true"
        className={`absolute left-1.5 top-4 w-2.5 h-2.5 rounded-full ring-4 ring-ivory ${dotCls}`}
      />
      <div
        className={`rounded-xl border p-3 sm:p-3.5 transition-colors ${
          isError
            ? "bg-crimson-soft/35 border-crimson-border"
            : isConversion
              ? "bg-emerald-soft/25 border-border-emerald"
              : "bg-paper border-border-warm"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`font-semibold text-sm break-words ${isError ? "text-crimson" : "text-ink"}`}>
                {formatTelemetryEventLabel(evt.event_name)}
              </span>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${pillCls}`}>
                {getTelemetryCategoryLabel(evt.category)}
              </span>
              {evt.direction && evt.direction !== "neutral" && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ink-muted capitalize">
                  {evt.direction === "back" ? (
                    <ArrowLeft className="w-3 h-3 shrink-0" />
                  ) : (
                    <ArrowRight className="w-3 h-3 shrink-0" />
                  )}
                  {evt.direction}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
              {(evt.from_step || evt.to_step || evt.step_name) && (
                <span className="inline-flex flex-wrap items-center gap-1 font-medium text-ink-body">
                  {evt.from_step && evt.to_step && evt.from_step !== evt.to_step ? (
                    <>
                      <span>{getFunnelStepLabel(evt.from_step)}</span>
                      <ArrowRight className="w-3 h-3 shrink-0 text-ink-muted" />
                      <span className="text-emerald-deep">{getFunnelStepLabel(evt.to_step)}</span>
                    </>
                  ) : (
                    <span>{getFunnelStepLabel(evt.step_name ?? evt.to_step ?? evt.from_step)}</span>
                  )}
                </span>
              )}
              {evt.step_duration_ms !== null && evt.step_duration_ms > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-parchment num">
                  <Clock className="w-3 h-3 shrink-0" />
                  Dwell {formatDurationMs(evt.step_duration_ms)}
                </span>
              )}
              {evt.time_since_open_ms !== null && evt.time_since_open_ms >= 0 && (
                <span className="num">+{formatDurationMs(evt.time_since_open_ms)} in session</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <DeviceChip device={evt.device_class} viewport={evt.viewport} />
            <span className="text-xs text-ink-muted num whitespace-nowrap">{formatEventTime(evt.created_at)}</span>
          </div>
        </div>

        {metaEntries.length > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-border-warm/80">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 min-h-[36px] text-xs font-semibold text-emerald-deep hover:underline cursor-pointer"
            >
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {expanded ? "Hide details" : `View ${metaEntries.length} detail${metaEntries.length === 1 ? "" : "s"}`}
            </button>
            {expanded && (
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {metaEntries.map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg bg-parchment/70 border border-border-warm px-2.5 py-1.5 text-xs space-y-0.5"
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wide text-ink-muted break-words">
                      {k.replace(/_/g, " ")}
                    </div>
                    <div className="text-ink break-words num">{formatMetaValue(v)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export interface MemberTelemetryPanelProps {
  data: MemberTelemetryDetailResponse;
  onPlayInquiryVoice?: (inquiryId: string) => void;
  voiceLoadingId?: string | null;
}

export function MemberTelemetryPanel({
  data,
  onPlayInquiryVoice,
  voiceLoadingId = null,
}: MemberTelemetryPanelProps) {
  const { funnelState, events, sessions, stepDwell, inquiries } = data;
  const [selectedSession, setSelectedSession] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedStep, setSelectedStep] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [showAllSteps, setShowAllSteps] = useState(false);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = events.filter((evt) => {
      if (selectedSession !== "all" && evt.flow_session_id !== selectedSession) return false;
      if (selectedCategory !== "all" && evt.category !== selectedCategory) return false;
      if (selectedStep !== "all" && evt.step_name !== selectedStep) return false;
      if (q) {
        const hay = `${evt.event_name} ${formatTelemetryEventLabel(evt.event_name)} ${evt.step_name ?? ""} ${evt.metadata_json}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const tA = Date.parse(a.created_at) || 0;
      const tB = Date.parse(b.created_at) || 0;
      if (tA !== tB) return sortOrder === "desc" ? tB - tA : tA - tB;
      return sortOrder === "desc" ? b.seq - a.seq : a.seq - b.seq;
    });
  }, [events, selectedSession, selectedCategory, selectedStep, searchQuery, sortOrder]);

  if (!funnelState && events.length === 0 && inquiries.length === 0) {
    return (
      <div className="card-surface p-6">
        <EmptyState
          icon={<Activity className="w-8 h-8" />}
          title="No telemetry recorded yet"
          description="This member has not triggered activation funnel events yet. As soon as they open the flow, their timeline and drop-off points will appear here."
        />
      </div>
    );
  }

  const maxDepth = Number(funnelState?.max_step_depth ?? 0);
  const progressPct = Math.min(100, Math.round((maxDepth / 12) * 100));
  const visibleSteps = showAllSteps ? stepDwell : stepDwell.filter((s) => s.reached || s.depth <= maxDepth + 1);

  return (
    <div className="space-y-5">
      {/* Live Snapshot KPIs */}
      {funnelState && (
        <div className="space-y-4">
          <div className="card-surface p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-bold uppercase tracking-wide text-gold-ink">
                  Activation Funnel Progress
                </div>
                <div className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                  {getFunnelStepLabel(funnelState.max_step_reached)}
                </div>
                <div className="text-xs text-ink-muted num">
                  Depth {maxDepth} / 12 · Current: {getFunnelStepLabel(funnelState.current_step)} · Last seen {formatEventTime(funnelState.last_seen_at)}
                </div>
              </div>
              <DeviceChip device={funnelState.device_class} viewport={funnelState.last_viewport} />
            </div>

            <div className="w-full h-3 rounded-full bg-sand overflow-hidden" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
              <div
                className={`h-full rounded-full transition-all duration-300 ${maxDepth >= 12 ? "bg-gold" : "bg-emerald-deep"}`}
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-xl bg-paper-warm border border-border-warm p-3 space-y-0.5">
                <div className="text-[11px] font-bold uppercase text-ink-muted">Events / Sessions</div>
                <div className="text-base font-bold text-ink num">
                  {funnelState.total_events} / {funnelState.total_sessions}
                </div>
                <div className="text-[11px] text-ink-muted num">
                  Flow opens: {funnelState.total_flow_opens}
                </div>
              </div>
              <div className="rounded-xl bg-paper-warm border border-border-warm p-3 space-y-0.5">
                <div className="text-[11px] font-bold uppercase text-ink-muted">Time in Flow</div>
                <div className="text-base font-bold text-emerald-deep num">
                  {formatDurationMs(funnelState.total_time_in_flow_ms)}
                </div>
                <div className="text-[11px] text-ink-muted num">
                  Backs: {funnelState.total_back_navigations} · Exits: {funnelState.total_exit_attempts}
                </div>
              </div>
              <div className="rounded-xl bg-paper-warm border border-border-warm p-3 space-y-0.5">
                <div className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1">
                  <Landmark className="w-3 h-3 shrink-0" />
                  <span>Bank & Reader</span>
                </div>
                <div className="text-sm font-bold text-ink break-words">
                  {funnelState.bank_verified === 1 ? "Bank Verified" : "Not Verified"}
                </div>
                <div className="text-[11px] text-ink-muted num">
                  Tries: {funnelState.bank_verify_attempts} ({funnelState.bank_verify_failures} fail) · Scroll {funnelState.reader_max_scroll_pct}%
                </div>
              </div>
              <div className="rounded-xl bg-paper-warm border border-border-warm p-3 space-y-0.5">
                <div className="text-[11px] font-bold uppercase text-ink-muted flex items-center gap-1">
                  <Headphones className="w-3 h-3 shrink-0" />
                  <span>Audio & Checkout</span>
                </div>
                <div className="text-sm font-bold text-ink break-words">
                  {funnelState.audio_qualified === 1 ? "Audio Qualified" : `Max ${funnelState.audio_max_position_sec}s`}
                </div>
                <div className="text-[11px] text-ink-muted num">
                  Plays: {funnelState.audio_play_count} · Err: {funnelState.audio_error_count} · Pay: {funnelState.checkout_open_count}
                </div>
              </div>
            </div>

            {(funnelState.payout_method || funnelState.bank_name || funnelState.notif_channel || funnelState.last_selected_tier || funnelState.last_payment_reference) && (
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                {funnelState.payout_method && (
                  <span className="px-2.5 py-1 rounded-full bg-parchment border border-border-warm font-medium capitalize">
                    Payout: {funnelState.payout_method}
                  </span>
                )}
                {funnelState.bank_name && (
                  <span className="px-2.5 py-1 rounded-full bg-parchment border border-border-warm font-medium">
                    {funnelState.bank_name}
                    {funnelState.account_last4 ? ` ••••${funnelState.account_last4}` : ""}
                  </span>
                )}
                {funnelState.notif_channel && (
                  <span className="px-2.5 py-1 rounded-full bg-parchment border border-border-warm font-medium capitalize">
                    Alerts: {funnelState.notif_channel}
                    {funnelState.contact_preview ? ` (${funnelState.contact_preview})` : ""}
                  </span>
                )}
                {funnelState.last_selected_tier && (
                  <span className="px-2.5 py-1 rounded-full bg-gold-soft border border-border-gold text-gold-ink font-semibold capitalize">
                    Selected: {funnelState.last_selected_tier}
                  </span>
                )}
                {funnelState.last_payment_reference && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-soft border border-border-emerald text-emerald-deep font-semibold num">
                    Ref: {funnelState.last_payment_reference}
                    {funnelState.last_payment_status ? ` (${funnelState.last_payment_status})` : ""}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step Dwell Rail */}
      {stepDwell.length > 0 && (
        <section className="card-surface p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-deep">Step Milestones & Dwell Time</h3>
            {visibleSteps.length !== stepDwell.length ? (
              <button
                type="button"
                onClick={() => setShowAllSteps(true)}
                className="min-h-[36px] text-xs font-semibold text-emerald-deep hover:underline cursor-pointer"
              >
                Show all 13 steps
              </button>
            ) : (
              stepDwell.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllSteps(false)}
                  className="min-h-[36px] text-xs font-semibold text-ink-muted hover:underline cursor-pointer"
                >
                  Show reached
                </button>
              )
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleSteps.map((s) => {
              const isMax = funnelState?.max_step_reached === s.step;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setSelectedStep((prev) => (prev === s.step ? "all" : s.step))}
                  className={`text-left rounded-xl border p-3 transition-colors cursor-pointer space-y-1 ${
                    selectedStep === s.step
                      ? "bg-emerald-deep text-white border-emerald-deep"
                      : s.reached
                        ? isMax
                          ? "bg-gold-soft border-border-gold text-ink"
                          : "bg-emerald-soft/45 border-border-emerald text-ink hover:bg-emerald-soft"
                        : "bg-paper border-border-warm text-ink-muted opacity-75 hover:opacity-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm flex items-center gap-1.5 break-words">
                      {s.reached && selectedStep !== s.step && (
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${isMax ? "text-gold-ink" : "text-emerald-deep"}`} />
                      )}
                      <span>
                        {s.depth}. {s.label}
                      </span>
                    </span>
                    {isMax && selectedStep !== s.step && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gold-cta text-white shrink-0">
                        Max
                      </span>
                    )}
                  </div>
                  <div className={`text-xs num ${selectedStep === s.step ? "text-emerald-soft" : "text-ink-muted"}`}>
                    {s.reached
                      ? `${s.visits} visit${s.visits === 1 ? "" : "s"} · Avg ${formatDurationMs(s.avgDwellMs)}`
                      : "Not reached"}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Sessions Strip */}
      {sessions.length > 0 && (
        <section className="card-surface p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-deep flex items-center gap-2">
              <Layers className="w-4 h-4 shrink-0" />
              <span>Sessions ({sessions.length})</span>
            </h3>
            {selectedSession !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedSession("all")}
                className="min-h-[36px] text-xs font-semibold text-emerald-deep hover:underline cursor-pointer"
              >
                Show all sessions
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {sessions.slice(0, 12).map((s) => {
              const active = selectedSession === s.flowSessionId;
              return (
                <button
                  key={s.flowSessionId}
                  type="button"
                  onClick={() => setSelectedSession(active ? "all" : s.flowSessionId)}
                  className={`text-left rounded-xl border p-3 transition-colors cursor-pointer space-y-1.5 ${
                    active
                      ? "bg-emerald-deep text-white border-emerald-deep"
                      : "bg-paper-warm border-border-warm hover:bg-emerald-soft/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold num truncate">
                      {s.flowSessionId.slice(0, 14)}
                    </span>
                    <span className={`num ${active ? "text-emerald-soft" : "text-ink-muted"}`}>
                      {s.eventCount} events
                    </span>
                  </div>
                  <div className={`text-xs break-words ${active ? "text-white" : "text-ink-body"}`}>
                    Reached: {getFunnelStepLabel(s.maxStepReached)}
                  </div>
                  <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] num ${active ? "text-emerald-soft" : "text-ink-muted"}`}>
                    <span>{formatDurationMs(s.durationMs)}</span>
                    {s.deviceClass && <span className="capitalize">{s.deviceClass}</span>}
                    {s.errorCount > 0 && (
                      <span className={active ? "text-gold-highlight font-bold" : "text-crimson font-semibold"}>
                        {s.errorCount} err
                      </span>
                    )}
                    {s.exitCount > 0 && <span>{s.exitCount} exit</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Activation Inquiries */}
      {inquiries.length > 0 && (
        <section className="card-surface p-4 sm:p-5 space-y-3">
          <h3 className="font-semibold text-base text-emerald-deep flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 shrink-0" />
            <span>Member Questions & Voice Notes ({inquiries.length})</span>
          </h3>
          <div className="space-y-2.5">
            {inquiries.map((inq) => (
              <div key={inq.id} className="rounded-xl border border-border-warm bg-paper-warm p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <span className="font-semibold uppercase tracking-wide text-gold-ink">
                    {inq.source.replace(/_/g, " ")}
                  </span>
                  <span className="num">{formatEventTime(inq.created_at)}</span>
                </div>
                <p className="text-sm text-ink-body break-words">{inq.question}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {inq.has_voice_note === 1 && (
                    onPlayInquiryVoice ? (
                      <button
                        type="button"
                        disabled={voiceLoadingId === inq.id}
                        onClick={() => onPlayInquiryVoice(inq.id)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-gold-soft border border-border-gold text-gold-ink text-xs font-semibold hover:bg-gold/20 cursor-pointer"
                      >
                        {voiceLoadingId === inq.id ? (
                          <Clock className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Play className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="num">Play voice note ({inq.voice_duration_sec}s)</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gold-soft border border-border-gold text-gold-ink text-xs font-semibold num">
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                        Voice note ({inq.voice_duration_sec}s)
                      </span>
                    )
                  )}
                  {inq.contact_info && (
                    <span className="px-2.5 py-1 rounded-full bg-parchment border border-border-warm text-xs text-ink-body break-all">
                      {inq.contact_info}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Event Timeline */}
      <section className="card-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="font-semibold text-base sm:text-lg text-emerald-deep">
            Event Timeline ({filteredEvents.length}
            {data.totalEventCount > events.length ? ` of ${data.totalEventCount}` : ""})
          </h3>
          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
            className="btn-secondary btn-sm self-start sm:self-auto"
          >
            <ArrowDown className={`w-4 h-4 transition-transform ${sortOrder === "asc" ? "rotate-180" : ""}`} />
            {sortOrder === "desc" ? "Newest first" : "Oldest first"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search event or detail..."
              className="input-field !min-h-[44px] !pl-9 !text-sm"
            />
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by category"
            className="input-field !min-h-[44px] !text-sm"
          >
            <option value="all">All categories</option>
            {TELEMETRY_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {getTelemetryCategoryLabel(cat)}
              </option>
            ))}
          </select>
          <select
            value={selectedStep}
            onChange={(e) => setSelectedStep(e.target.value)}
            aria-label="Filter by step"
            className="input-field !min-h-[44px] !text-sm"
          >
            <option value="all">All funnel steps</option>
            {FUNNEL_STEPS.map((st) => (
              <option key={st} value={st}>
                {getFunnelStepLabel(st)}
              </option>
            ))}
          </select>
        </div>

        {filteredEvents.length === 0 ? (
          <EmptyState
            icon={<Activity className="w-7 h-7" />}
            title="No events match these filters"
            description="Try clearing the search, step, category, or session filter to see all member activity."
            action={
              (selectedCategory !== "all" || selectedStep !== "all" || selectedSession !== "all" || searchQuery) ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory("all");
                    setSelectedStep("all");
                    setSelectedSession("all");
                    setSearchQuery("");
                  }}
                  className="btn-secondary btn-sm"
                >
                  Clear Filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="relative space-y-2.5 before:content-[''] before:absolute before:left-[10px] before:top-4 before:bottom-4 before:w-px before:bg-border-warm">
            {filteredEvents.map((evt) => (
              <EventTimelineItem key={evt.id} evt={evt} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
