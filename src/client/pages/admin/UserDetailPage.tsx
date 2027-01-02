import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Lock,
  LogOut,
  MessageSquare,
  Phone,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  Volume2,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  ADMIN_NOTE_CATEGORIES,
  formatLedgerEntryType,
  getAuditActionLabel,
  getMemberStatusLabel,
  getNoteCategoryLabel,
  type AdminNoteCategory,
} from "../../../shared/adminUsers";
import { getCardStatusLabel, getLockStatusLabel, getPayoutStatusLabel, getRefundStatusLabel } from "../../../shared/labels";
import { getMonthShortLabel } from "../../../shared/nigeria";
import { formatNigerianPhone } from "../../../shared/phone";
import { formatReadableDate } from "../../../shared/schedule";
import {
  FUNNEL_STEPS,
  HIGH_FRICTION_EVENT_NAMES,
  TELEMETRY_CATEGORIES,
  formatDurationMs,
  formatTelemetryEventLabel,
  getFunnelStepDepth,
  getFunnelStepLabel,
  getFunnelStepShortLabel,
  getTelemetryCategoryLabel,
} from "../../../shared/telemetry";
import { formatNgn, type TierId } from "../../../shared/tiers";
import type { MemberRole, MemberStatus, PhysicalCardStatus } from "../../../shared/types";
import {
  BankActionDialog,
  DeleteNoteDialog,
  ProfileEditDialog,
  RejectPayoutDialog,
  RevokeSessionsDialog,
  RoleActionDialog,
  StatusActionDialog,
  type BankActionKind,
  type ProfileEditValues,
} from "../../components/admin/UserActionDialogs";
import { TierBadge } from "../../components/SealMark";
import { AlertBanner, ToastBanner } from "../../components/ui/AlertBanner";
import { EmptyState, ErrorRetryState, PageLoadingSkeleton } from "../../components/ui/AsyncState";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { CopyButton } from "../../components/ui/CopyButton";
import { StatusBadge } from "../../components/ui/Primitives";
import { useAuth } from "../../context/AuthContext";
import { AdminLayout } from "../../layouts/AdminLayout";
import { ApiError, apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";

/* -------------------------------------------------------------------------- */
/* Local response types matching src/worker/routes/operatorUsers.ts exactly   */
/* -------------------------------------------------------------------------- */

interface DetailMember {
  id: string;
  member_code: string;
  phone_e164: string;
  phone_verified_at: string | null;
  full_name: string;
  email: string | null;
  gender: "female" | "male" | null;
  birth_year: number | null;
  birth_month: number | null;
  state_of_residence: string | null;
  age_bracket: string;
  city_state: string;
  circle_type: string;
  circle_name: string | null;
  business_name: string | null;
  business_category: string | null;
  directory_listed: number;
  directory_boost_until: string | null;
  tier: TierId;
  status: MemberStatus;
  role: MemberRole;
  capital_stake_ngn: number;
  referral_code: string;
  referred_by_id: string | null;
  cash_balance_ngn: number;
  locked_cash_ngn: number;
  credit_balance_ngn: number;
  payout_preference: "bank" | "wallet" | null;
  alert_channel: "whatsapp" | "sms" | "email" | null;
  alert_contact: string | null;
  bank_code: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  bank_verified: number;
  physical_card_status: PhysicalCardStatus;
  physical_card_address: string | null;
  activated_at: string | null;
  refund_eligible_at: string | null;
  created_at: string;
  updated_at: string;
  active_sessions_count: number;
  meta_fbclid?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
}

interface UplineRef {
  id: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
  referral_code: string;
}

interface Level1ReferralRow {
  id: string;
  referred_id: string;
  referrer_tier: TierId;
  referred_tier: TierId;
  is_self_referral: number;
  self_referral_reason: string | null;
  instant_amount_ngn: number;
  instant_paid_as: "cash" | "credits";
  instant_released_at: string | null;
  activity_bonus_ngn: number;
  activity_bonus_status: string;
  created_at: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
}

interface Level2ReferralRow {
  id: string;
  member_code: string;
  full_name: string;
  tier: TierId;
  status: MemberStatus;
  city_state: string;
  created_at: string;
  upline_name: string;
  upline_id: string;
}

interface SelfRefFlagRow {
  id: string;
  referrer_id: string;
  referred_id: string;
  self_referral_reason: string | null;
  instant_amount_ngn: number;
  instant_paid_as: "cash" | "credits";
  created_at: string;
  referrer_name: string;
  referrer_code: string;
  referred_name: string;
  referred_code: string;
}

interface BankHistoryRow {
  id: string;
  bank_code: string;
  account_number: string;
  account_name: string | null;
  linked_at: string;
}

interface SharedBankMatchRow {
  member_id: string;
  member_code: string;
  full_name: string;
  status: MemberStatus;
  bank_name: string | null;
  account_number: string;
  account_name: string | null;
  match_source: "current" | "history";
}

interface PaymentRow {
  id: string;
  reference: string;
  purpose: string;
  from_tier: string | null;
  target_tier: TierId;
  amount_ngn: number;
  status: string;
  verified_at: string | null;
  created_at: string;
}

interface PayoutRow {
  id: string;
  amount_ngn: number;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: string;
  requires_manual_review: number;
  scheduled_batch_date: string;
  korapay_reference: string;
  reviewed_at: string | null;
  review_note: string | null;
  paid_at: string | null;
  created_at: string;
}

interface GrowthLockRow {
  id: string;
  principal_ngn: number;
  bonus_credits_ngn: number;
  status: string;
  locked_at: string;
  unlocks_at: string;
  released_at: string | null;
  created_at: string;
}

interface RefundRow {
  id: string;
  amount_ngn: number;
  fee_ngn: number;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: string;
  korapay_reference: string;
  requested_at: string;
  paid_at: string | null;
}

interface LedgerRow {
  id: string;
  delta_ngn: number;
  balance_after_ngn: number;
  entry_type: string;
  reference_id: string | null;
  description: string;
  created_at: string;
}

interface ContributionRow {
  id: string;
  action_type: string;
  wat_date: string;
  wat_week: string;
  credits_earned_ngn: number;
  note: string | null;
  created_at: string;
}

interface FunnelStateRow {
  last_flow_session_id: string | null;
  last_attempt_id: string | null;
  last_event_name: string | null;
  last_category: string | null;
  current_step: string | null;
  max_step_reached: string | null;
  max_step_depth: number;
  total_events: number;
  total_sessions: number;
  total_flow_opens: number;
  total_back_navigations: number;
  total_hardware_backs: number;
  total_exit_attempts: number;
  total_skips: number;
  total_inquiries_submitted: number;
  payout_method: string | null;
  bank_name: string | null;
  bank_code: string | null;
  account_last4: string | null;
  bank_verified: number;
  verified_account_name: string | null;
  bank_verify_attempts: number;
  bank_verify_failures: number;
  notif_channel: string | null;
  contact_preview: string | null;
  reader_opened_count: number;
  reader_max_scroll_pct: number;
  reader_early_locked_taps: number;
  reader_completed: number;
  audio_play_count: number;
  audio_pause_count: number;
  audio_scrub_count: number;
  audio_max_position_sec: number;
  audio_error_count: number;
  audio_qualified: number;
  last_selected_tier: string | null;
  checkout_init_count: number;
  checkout_open_count: number;
  last_payment_reference: string | null;
  last_payment_status: string | null;
  device_class: string | null;
  last_viewport: string | null;
  total_time_in_flow_ms: number;
  first_seen_at: string;
  last_seen_at: string;
  updated_at: string;
}

interface StepDwellRow {
  step_name: string;
  visits: number;
  avg_duration_ms: number | null;
  total_duration_ms: number;
  back_exits: number;
}

interface TelemetryEventRow {
  id: string;
  flow_session_id: string;
  attempt_id: string | null;
  seq: number;
  event_name: string;
  category: string;
  direction: string | null;
  step_name: string | null;
  from_step: string | null;
  to_step: string | null;
  step_number: number | null;
  step_duration_ms: number | null;
  time_since_open_ms: number | null;
  device_class: string | null;
  viewport: string | null;
  referrer_path: string | null;
  metadata_json: string;
  client_ts: string;
  created_at: string;
}

interface InquiryRow {
  id: string;
  question: string;
  has_voice_note: number;
  voice_duration_sec: number;
  voice_mime: string | null;
  contact_info: string | null;
  source: string;
  created_at: string;
}

interface NoteRow {
  id: string;
  member_id: string;
  operator_id: string;
  category: AdminNoteCategory;
  note: string;
  created_at: string;
  operator_name: string;
}

interface AuditRow {
  id: string;
  operator_id: string;
  action: string;
  target_id: string | null;
  details_json: string | null;
  created_at: string;
  operator_name: string;
}

interface UserDetailPayload {
  member: DetailMember;
  upline: UplineRef | null;
  referrals: {
    stats: {
      level1Count: number;
      level2Count: number;
      selfReferralCount: number;
      instantCashEarnedNgn: number;
      teamDripCreditsNgn: number;
    };
    level1: Level1ReferralRow[];
    level2: Level2ReferralRow[];
    selfReferralFlags: SelfRefFlagRow[];
  };
  bankHistory: BankHistoryRow[];
  sharedBankMatches: SharedBankMatchRow[];
  finances: {
    payments: PaymentRow[];
    payouts: PayoutRow[];
    growthLocks: GrowthLockRow[];
    refunds: RefundRow[];
    cashLedger: LedgerRow[];
    creditLedger: LedgerRow[];
  };
  activity: {
    totalContributions: number;
    contributionsLast7d: number;
    recentContributions: ContributionRow[];
  };
  telemetry: {
    funnelState: FunnelStateRow | null;
    stepDwellBreakdown: StepDwellRow[];
    events: TelemetryEventRow[];
    inquiries: InquiryRow[];
  };
  notes: NoteRow[];
  auditLog: AuditRow[];
}

type DetailTab = "profile" | "telemetry" | "finances" | "network" | "notes";
type LedgerTab = "cash" | "credit";

const HIGH_FRICTION_SET = new Set<string>(HIGH_FRICTION_EVENT_NAMES);

function formatDateTimeWat(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}

function parseSafeJson(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function formatMetaValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "string" || typeof val === "number") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return "—";
  }
}

function formatPaymentStatusBadge(status: string): { label: string; tone: "emerald" | "gold" | "crimson" | "neutral" } {
  if (status === "success") return { label: "Paid", tone: "emerald" };
  if (status === "initialized") return { label: "Initialized", tone: "gold" };
  if (status === "failed") return { label: "Failed", tone: "crimson" };
  return { label: status.replace(/_/g, " "), tone: "neutral" };
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1 sm:gap-4 py-2.5 border-b border-sand last:border-b-0">
      <dt className="text-xs font-bold uppercase tracking-wider text-ink-muted shrink-0 sm:w-44">
        {label}
      </dt>
      <dd className="text-sm text-ink font-medium break-words min-w-0 sm:text-right flex-1">
        {children}
      </dd>
    </div>
  );
}

function MiniMetric({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "emerald" | "gold" | "crimson";
}) {
  const valueCls =
    tone === "emerald"
      ? "text-emerald-deep"
      : tone === "gold"
        ? "text-gold-ink"
        : tone === "crimson"
          ? "text-crimson"
          : "text-ink";
  return (
    <div className="rounded-xl bg-ivory border border-border-warm p-3 space-y-0.5 min-w-0">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted leading-snug break-words">
        {label}
      </div>
      <div className={`font-display text-lg sm:text-xl font-bold num leading-tight break-words ${valueCls}`}>
        {value}
      </div>
      {sub && <div className="text-xs text-ink-muted leading-snug break-words">{sub}</div>}
    </div>
  );
}

function getCategoryBadgeClass(category: string): string {
  switch (category) {
    case "error":
      return "bg-crimson-soft text-crimson border-crimson-border";
    case "conversion":
    case "payment":
    case "verification":
      return "bg-emerald-soft text-emerald-deep border-border-emerald";
    case "lead_question":
    case "funnel_decision":
      return "bg-gold-soft text-gold-ink border-border-gold";
    default:
      return "bg-parchment text-ink-body border-border-warm";
  }
}

function resolveBackToUsers(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from === "string" && /^\/operator\/users(?:\?.*)?$/.test(from)) {
    return from;
  }
  return "/operator/users";
}

export function UserDetailPage() {
  const { memberId = "" } = useParams<{ memberId: string }>();
  const location = useLocation();
  const backTo = resolveBackToUsers(location.state);
  const { member: currentOperator } = useAuth();

  const [data, setData] = useState<UserDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("profile");
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>("cash");
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Dialog states
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [bankDialogAction, setBankDialogAction] = useState<BankActionKind | null>(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [deleteNoteId, setDeleteNoteId] = useState<string | null>(null);
  const [rejectPayout, setRejectPayout] = useState<PayoutRow | null>(null);
  const [approvePayout, setApprovePayout] = useState<PayoutRow | null>(null);

  // Notes form
  const [noteCategory, setNoteCategory] = useState<AdminNoteCategory>("general");
  const [noteText, setNoteText] = useState("");

  // Telemetry filters & expansion
  const [telCategory, setTelCategory] = useState<string>("all");
  const [telDirection, setTelDirection] = useState<"all" | "forward" | "back" | "friction">("all");
  const [telSession, setTelSession] = useState<string>("all");
  const [telStep, setTelStep] = useState<string>("all");
  const [telOrder, setTelOrder] = useState<"desc" | "asc">("desc");
  const [telView, setTelView] = useState<"flat" | "grouped">("flat");
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [extraEvents, setExtraEvents] = useState<TelemetryEventRow[] | null>(null);
  const [loadingMoreEvents, setLoadingMoreEvents] = useState(false);
  const [totalEventsOnServer, setTotalEventsOnServer] = useState<number | null>(null);

  const fetchDetail = useCallback(
    async (silent = false) => {
      if (!memberId) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        const res = await apiFetch<UserDetailPayload>(
          `/api/operator/users/${encodeURIComponent(memberId)}?eventsLimit=300&eventsOrder=${telOrder}`,
        );
        setData(res);
        setExtraEvents(null);
        setTotalEventsOnServer(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Could not load member record.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [memberId, telOrder],
  );

  useEffect(() => {
    if (!memberId) return;
    let cancelled = false;
    void apiFetch<UserDetailPayload>(
      `/api/operator/users/${encodeURIComponent(memberId)}?eventsLimit=300&eventsOrder=${telOrder}`,
    )
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setExtraEvents(null);
          setTotalEventsOnServer(null);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load member record.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [memberId, telOrder]);

  const loadFullTelemetry = async () => {
    if (!memberId) return;
    setLoadingMoreEvents(true);
    try {
      const res = await apiFetch<{ events: TelemetryEventRow[]; total: number }>(
        `/api/operator/users/${encodeURIComponent(memberId)}/telemetry?limit=500&order=${telOrder}`,
      );
      setExtraEvents(res.events);
      setTotalEventsOnServer(res.total);
      setToast({ tone: "success", text: `Loaded ${res.events.length} of ${res.total} events.` });
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not load more events." });
    } finally {
      setLoadingMoreEvents(false);
    }
  };

  const runAction = async (
    request: () => Promise<unknown>,
    successMsg: string,
    closeDialogs?: () => void,
  ) => {
    setActionBusy(true);
    triggerHaptic("medium");
    try {
      await request();
      closeDialogs?.();
      triggerHaptic("success");
      setToast({ tone: "success", text: successMsg });
      await fetchDetail(true);
    } catch (err) {
      triggerHaptic("error");
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Action could not be completed." });
    } finally {
      setActionBusy(false);
    }
  };

  const rawEvents = useMemo(
    () => extraEvents ?? data?.telemetry.events ?? [],
    [extraEvents, data?.telemetry],
  );

  const sessionOptions = useMemo(() => {
    const map = new Map<string, { id: string; count: number; firstAt: string; device: string | null }>();
    for (const evt of rawEvents) {
      const existing = map.get(evt.flow_session_id);
      if (existing) {
        existing.count++;
        if (evt.created_at < existing.firstAt) existing.firstAt = evt.created_at;
      } else {
        map.set(evt.flow_session_id, {
          id: evt.flow_session_id,
          count: 1,
          firstAt: evt.created_at,
          device: evt.device_class,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.firstAt < b.firstAt ? 1 : -1));
  }, [rawEvents]);

  const filteredEvents = useMemo(() => {
    const list = rawEvents.filter((evt) => {
      if (telCategory !== "all" && evt.category !== telCategory) return false;
      if (telSession !== "all" && evt.flow_session_id !== telSession) return false;
      if (telStep !== "all") {
        const matches = evt.step_name === telStep || evt.from_step === telStep || evt.to_step === telStep;
        if (!matches) return false;
      }
      if (telDirection === "forward" && evt.direction !== "forward") return false;
      if (telDirection === "back" && evt.direction !== "back") return false;
      if (
        telDirection === "friction" &&
        !HIGH_FRICTION_SET.has(evt.event_name) &&
        evt.category !== "error" &&
        evt.direction !== "back"
      ) {
        return false;
      }
      return true;
    });
    return list;
  }, [rawEvents, telCategory, telSession, telStep, telDirection]);

  const groupedEvents = useMemo(() => {
    const groups: Array<{ sessionId: string; device: string | null; events: TelemetryEventRow[] }> = [];
    const index = new Map<string, number>();
    for (const evt of filteredEvents) {
      const idx = index.get(evt.flow_session_id);
      if (idx !== undefined) {
        groups[idx].events.push(evt);
      } else {
        index.set(evt.flow_session_id, groups.length);
        groups.push({
          sessionId: evt.flow_session_id,
          device: evt.device_class,
          events: [evt],
        });
      }
    }
    return groups;
  }, [filteredEvents]);

  const dwellByStep = useMemo(() => {
    const map = new Map<string, StepDwellRow>();
    for (const row of data?.telemetry.stepDwellBreakdown ?? []) {
      map.set(row.step_name, row);
    }
    return map;
  }, [data?.telemetry.stepDwellBreakdown]);

  if (loading) {
    return (
      <AdminLayout backTo={backTo} backLabel="Back to members" activeRoute="users" pageTitle="Member Profile">
        <PageLoadingSkeleton message="Loading member profile..." />
      </AdminLayout>
    );
  }

  if (loadError || !data) {
    return (
      <AdminLayout backTo={backTo} backLabel="Back to members" activeRoute="users" pageTitle="Member Profile">
        <ErrorRetryState
          title="Could not load member"
          message={loadError || "This member record could not be found."}
          onRetry={() => void fetchDetail(false)}
        />
        <div className="text-center pb-8">
          <Link to={backTo} className="btn-secondary btn-sm">
            <ArrowLeft className="w-4 h-4" /> Back to Members
          </Link>
        </div>
      </AdminLayout>
    );
  }

  const m = data.member;
  const isSelf = currentOperator?.id === m.id;
  const funnel = data.telemetry.funnelState;
  const maxDepth = funnel?.max_step_depth ?? -1;
  const currentStepDepth = funnel?.current_step ? getFunnelStepDepth(funnel.current_step) : -1;
  const statusInfo = getMemberStatusLabel(m.status);
  const bankSummary =
    m.bank_name && m.account_number ? `${m.bank_name} · ${m.account_number}` : "No bank saved";
  const birthDisplay = m.birth_year
    ? `${m.birth_month ? `${getMonthShortLabel(m.birth_month)} ` : ""}${m.birth_year} (${m.age_bracket})`
    : m.age_bracket;
  const whatsappDigits = m.phone_e164.replace(/\D/g, "");
  const totalFlagsCount = data.referrals.stats.selfReferralCount + data.sharedBankMatches.length;

  const tabs: Array<{ id: DetailTab; label: string; count?: number }> = [
    { id: "profile", label: "Profile" },
    { id: "telemetry", label: "Telemetry", count: funnel?.total_events ?? data.telemetry.events.length },
    { id: "finances", label: "Finances", count: data.finances.payments.length + data.finances.payouts.length },
    { id: "network", label: "Network", count: data.referrals.stats.level1Count },
    { id: "notes", label: "Notes & Log", count: data.notes.length },
  ];

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) return;
    await runAction(
      () =>
        apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/notes`, {
          method: "POST",
          body: { category: noteCategory, note: trimmed },
        }),
      "Operator note saved.",
      () => {
        setNoteText("");
        setNoteCategory("general");
      },
    );
  };

  return (
    <AdminLayout
      backTo={backTo}
      backLabel="Back to members"
      activeRoute="users"
      pageTitle={m.full_name}
      headerRight={<StatusBadge status={statusInfo} />}
    >
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      {/* Action Confirmation Dialogs */}
      <StatusActionDialog
        open={statusDialogOpen}
        memberName={m.full_name}
        currentStatus={m.status}
        isSelf={isSelf}
        busy={actionBusy}
        onCancel={() => setStatusDialogOpen(false)}
        onConfirm={(nextStatus, note) =>
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/status`, {
                method: "PATCH",
                body: { status: nextStatus, note: note || undefined },
              }),
            nextStatus === "suspended" ? "Account paused and active sessions signed out." : "Account restored.",
            () => setStatusDialogOpen(false),
          )
        }
      />

      <RoleActionDialog
        open={roleDialogOpen}
        memberName={m.full_name}
        currentRole={m.role}
        isSelf={isSelf}
        busy={actionBusy}
        onCancel={() => setRoleDialogOpen(false)}
        onConfirm={(nextRole, note) =>
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/role`, {
                method: "PATCH",
                body: { role: nextRole, note: note || undefined },
              }),
            nextRole === "operator" ? "Operator access granted." : "Role updated to member.",
            () => setRoleDialogOpen(false),
          )
        }
      />

      <BankActionDialog
        open={Boolean(bankDialogAction)}
        action={bankDialogAction ?? "reset"}
        memberName={m.full_name}
        bankSummary={bankSummary}
        busy={actionBusy}
        onCancel={() => setBankDialogAction(null)}
        onConfirm={(action, note) =>
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/bank`, {
                method: "PATCH",
                body: { action, reason: note || undefined, note: note || undefined },
              }),
            action === "reset"
              ? "Bank details cleared."
              : action === "verify"
                ? "Bank account marked verified."
                : "Bank account marked unverified.",
            () => setBankDialogAction(null),
          )
        }
      />

      <RevokeSessionsDialog
        open={revokeDialogOpen}
        memberName={m.full_name}
        activeSessionCount={m.active_sessions_count}
        busy={actionBusy}
        onCancel={() => setRevokeDialogOpen(false)}
        onConfirm={() =>
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/sessions/revoke`, {
                method: "POST",
              }),
            "All active sessions signed out.",
            () => setRevokeDialogOpen(false),
          )
        }
      />

      <ProfileEditDialog
        open={profileDialogOpen}
        initial={{
          cityState: m.city_state,
          stateOfResidence: m.state_of_residence,
          directoryListed: Boolean(m.directory_listed),
          physicalCardAddress: m.physical_card_address,
        }}
        isElder={m.tier === "elder"}
        busy={actionBusy}
        onCancel={() => setProfileDialogOpen(false)}
        onConfirm={(values: ProfileEditValues) =>
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/profile`, {
                method: "PATCH",
                body: {
                  cityState: values.cityState || undefined,
                  stateOfResidence: values.stateOfResidence,
                  directoryListed: values.directoryListed,
                  physicalCardAddress: values.physicalCardAddress,
                  note: values.note || undefined,
                },
              }),
            "Profile details updated.",
            () => setProfileDialogOpen(false),
          )
        }
      />

      <DeleteNoteDialog
        open={Boolean(deleteNoteId)}
        busy={actionBusy}
        onCancel={() => setDeleteNoteId(null)}
        onConfirm={() =>
          deleteNoteId &&
          void runAction(
            () =>
              apiFetch(`/api/operator/users/${encodeURIComponent(m.id)}/notes/${encodeURIComponent(deleteNoteId)}`, {
                method: "DELETE",
              }),
            "Operator note deleted.",
            () => setDeleteNoteId(null),
          )
        }
      />

      <ConfirmDialog
        open={Boolean(approvePayout)}
        title={approvePayout ? `Approve ${formatNgn(approvePayout.amount_ngn)}?` : ""}
        description={
          approvePayout
            ? `Approve this withdrawal for ${m.full_name} to join the next Wednesday payout batch.`
            : ""
        }
        confirmLabel="Approve Withdrawal"
        tone="emerald"
        busy={actionBusy}
        onCancel={() => setApprovePayout(null)}
        onConfirm={() =>
          approvePayout &&
          void runAction(
            () =>
              apiFetch(`/api/operator/payouts/${encodeURIComponent(approvePayout.id)}/review`, {
                method: "POST",
                body: { decision: "approve" },
              }),
            "Withdrawal approved for Wednesday.",
            () => setApprovePayout(null),
          )
        }
      />

      <RejectPayoutDialog
        open={Boolean(rejectPayout)}
        amountLabel={rejectPayout ? formatNgn(rejectPayout.amount_ngn) : ""}
        busy={actionBusy}
        onCancel={() => setRejectPayout(null)}
        onConfirm={(note) =>
          rejectPayout &&
          void runAction(
            () =>
              apiFetch(`/api/operator/payouts/${encodeURIComponent(rejectPayout.id)}/review`, {
                method: "POST",
                body: { decision: "reject", note },
              }),
            "Withdrawal declined and cash returned.",
            () => setRejectPayout(null),
          )
        }
      />

      <div className="space-y-5 sm:space-y-6">
        {/* Desktop breadcrumb + refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={backTo}
            className="hidden lg:inline-flex items-center gap-2 text-sm font-semibold text-emerald-deep hover:underline min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Members
          </Link>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void fetchDetail(true)}
              className="btn-secondary btn-sm"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {/* Hero Profile Summary Card */}
        <section className="card-raised p-4 sm:p-6 space-y-5 border-t-4 border-t-emerald-deep">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={statusInfo} />
                <TierBadge tier={m.tier} />
                {m.role === "operator" && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-gold-soft text-gold-ink border border-border-gold">
                    <Shield className="w-3.5 h-3.5" /> Operator
                  </span>
                )}
                {totalFlagsCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-crimson-soft text-crimson border border-crimson-border">
                    <AlertTriangle className="w-3.5 h-3.5" /> {totalFlagsCount} Review Signal{totalFlagsCount === 1 ? "" : "s"}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep leading-tight break-words">
                {m.full_name}
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-body">
                <span className="font-mono font-semibold text-ink">{m.member_code}</span>
                <span className="num">{formatNigerianPhone(m.phone_e164)}</span>
                <span className="break-words">{m.state_of_residence || m.city_state}</span>
                <span className="text-ink-muted">Joined {formatReadableDate(m.created_at)}</span>
              </div>
            </div>

            {/* Direct Contact Shortcuts */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={`tel:${m.phone_e164}`}
                className="btn-secondary btn-sm"
                aria-label={`Call ${m.full_name}`}
              >
                <Phone className="w-4 h-4" /> Call
              </a>
              <a
                href={`https://wa.me/${whatsappDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-whatsapp !min-h-[44px] !py-2 !px-3.5 text-sm"
              >
                <MessageSquare className="w-4 h-4" /> WhatsApp
              </a>
              <CopyButton text={m.member_code} label="Copy ID" copiedLabel="Copied" />
            </div>
          </div>

          {/* Financial & Activity Snapshot Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <MiniMetric
              label="Capital Stake"
              value={formatNgn(m.capital_stake_ngn)}
              sub={m.activated_at ? `Activated ${formatReadableDate(m.activated_at)}` : "Not yet activated"}
              tone="emerald"
            />
            <MiniMetric
              label="Cash Balance"
              value={formatNgn(m.cash_balance_ngn)}
              sub={m.locked_cash_ngn > 0 ? `Locked: ${formatNgn(m.locked_cash_ngn)}` : "Available cash"}
            />
            <MiniMetric
              label="Credits Balance"
              value={formatNgn(m.credit_balance_ngn)}
              sub={`${data.activity.totalContributions} check-ins total`}
              tone="gold"
            />
            <MiniMetric
              label="Funnel Progress"
              value={funnel ? `${Math.max(0, maxDepth)} / ${FUNNEL_STEPS.length - 1}` : "—"}
              sub={funnel?.max_step_reached ? getFunnelStepLabel(funnel.max_step_reached) : "No events yet"}
              tone={maxDepth >= 12 ? "emerald" : maxDepth >= 1 ? "gold" : "default"}
            />
          </div>

          {/* Operator Action Bar */}
          <div className="pt-3 border-t border-sand flex flex-wrap gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setStatusDialogOpen(true)}
              className={m.status === "suspended" ? "btn-primary btn-sm" : "btn-danger"}
            >
              {m.status === "suspended" ? <UserCheck className="w-4 h-4" /> : <UserMinus className="w-4 h-4" />}
              {m.status === "suspended" ? "Restore Account" : "Pause Account"}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setProfileDialogOpen(true)}
              className="btn-secondary btn-sm"
            >
              <Edit3 className="w-4 h-4" /> Edit Profile
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setRoleDialogOpen(true)}
              className="btn-secondary btn-sm"
            >
              <Shield className="w-4 h-4" /> {m.role === "operator" ? "Set Member" : "Make Operator"}
            </button>
            {m.account_number && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setBankDialogAction("reset")}
                className="btn-danger"
              >
                <Building2 className="w-4 h-4" /> Reset Bank
              </button>
            )}
            <button
              type="button"
              disabled={actionBusy || m.active_sessions_count === 0}
              onClick={() => setRevokeDialogOpen(true)}
              className="btn-secondary btn-sm"
            >
              <LogOut className="w-4 h-4" /> Sign Out ({m.active_sessions_count})
            </button>
          </div>
        </section>

        {/* Section Tabs — wrap cleanly on narrow phones with >=44px touch targets */}
        <div role="tablist" aria-label="Member detail sections" className="flex flex-wrap gap-2 border-b border-border-warm pb-3">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  triggerHaptic("light");
                  setActiveTab(tab.id);
                }}
                className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl font-semibold text-sm cursor-pointer inline-flex items-center gap-2 transition-colors ${
                  active
                    ? "bg-emerald-deep text-white shadow-xs"
                    : "bg-paper text-ink-body border border-border-warm hover:bg-emerald-soft hover:text-emerald-deep"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold num ${
                      active ? "bg-white/20 text-white" : "bg-parchment text-ink-muted"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ================================================================== */}
        {/* TAB 1: PROFILE, IDENTITY & BANK                                    */}
        {/* ================================================================== */}
        {activeTab === "profile" && (
          <div className="space-y-5 animate-step-in">
            {data.sharedBankMatches.length > 0 && (
              <AlertBanner tone="warning">
                <div className="space-y-2">
                  <div className="font-bold">Shared bank account detected ({data.sharedBankMatches.length})</div>
                  <div className="flex flex-wrap gap-2">
                    {data.sharedBankMatches.map((match) => (
                      <Link
                        key={`${match.member_id}-${match.account_number}`}
                        to={`/operator/users/${encodeURIComponent(match.member_id)}`}
                        state={{ from: backTo }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-paper border border-border-gold px-3 py-1.5 text-xs font-semibold text-ink hover:bg-gold-soft"
                      >
                        <span>{match.full_name}</span>
                        <span className="text-ink-muted num">({match.account_number})</span>
                        <span className="text-gold-ink">{match.match_source === "history" ? "past" : "current"}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    ))}
                  </div>
                </div>
              </AlertBanner>
            )}

            <div className="grid lg:grid-cols-2 gap-5">
              {/* Identity & Location */}
              <section className="card-surface p-5 space-y-2 min-w-0">
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                  Identity &amp; Location
                </h2>
                <dl>
                  <InfoRow label="Full Name">{m.full_name}</InfoRow>
                  <InfoRow label="Member Code">
                    <span className="font-mono">{m.member_code}</span>
                  </InfoRow>
                  <InfoRow label="Phone">
                    <span className="num">{formatNigerianPhone(m.phone_e164)}</span>
                    {m.phone_verified_at && (
                      <span className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-emerald-deep">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                      </span>
                    )}
                  </InfoRow>
                  <InfoRow label="Email">{m.email || "—"}</InfoRow>
                  <InfoRow label="Gender">
                    {m.gender ? (m.gender === "female" ? "Female" : "Male") : "—"}
                  </InfoRow>
                  <InfoRow label="Birth & Age">{birthDisplay}</InfoRow>
                  <InfoRow label="State">{m.state_of_residence || "—"}</InfoRow>
                  <InfoRow label="City / Area">{m.city_state || "—"}</InfoRow>
                  <InfoRow label="Circle">
                    <span className="capitalize">{m.circle_type}</span>
                    {m.circle_name ? ` · ${m.circle_name}` : ""}
                  </InfoRow>
                  <InfoRow label="Referral Code">
                    <span className="font-mono font-bold text-emerald-deep">{m.referral_code}</span>
                  </InfoRow>
                  <InfoRow label="Active Sessions">
                    <span className="num">{m.active_sessions_count}</span>
                  </InfoRow>
                  {(m.utm_source || m.utm_campaign || m.meta_fbclid) && (
                    <InfoRow label="Meta Ad Source">
                      <span className="inline-flex flex-wrap items-center gap-1.5 justify-end text-right">
                        {m.utm_source && (
                          <span className="rounded-full bg-emerald-soft border border-border-emerald px-2 py-0.5 text-[11px] font-bold text-emerald-deep">
                            {m.utm_source}
                          </span>
                        )}
                        {m.utm_campaign && (
                          <span className="text-xs font-medium text-ink-body break-all">
                            {m.utm_campaign}
                          </span>
                        )}
                        {m.meta_fbclid && (
                          <span className="rounded-full bg-gold-soft border border-border-gold px-2 py-0.5 text-[11px] font-bold text-gold-ink">
                            fbclid
                          </span>
                        )}
                      </span>
                    </InfoRow>
                  )}
                  <InfoRow label="Last Updated">{formatDateTimeWat(m.updated_at)}</InfoRow>
                </dl>
              </section>

              {/* Shop, Preferences & Physical Card */}
              <div className="space-y-5 min-w-0">
                <section className="card-surface p-5 space-y-2 min-w-0">
                  <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                    Preferences &amp; Shop
                  </h2>
                  <dl>
                    <InfoRow label="Payout Preference">
                      <span className="capitalize">{m.payout_preference || "Not selected"}</span>
                    </InfoRow>
                    <InfoRow label="Alert Channel">
                      <span className="capitalize">{m.alert_channel || "Not selected"}</span>
                    </InfoRow>
                    <InfoRow label="Alert Contact">{m.alert_contact || "—"}</InfoRow>
                    <InfoRow label="Business Name">{m.business_name || "—"}</InfoRow>
                    <InfoRow label="Category">{m.business_category || "—"}</InfoRow>
                    <InfoRow label="Directory Listing">
                      {m.directory_listed ? "Visible in Shops" : "Hidden"}
                    </InfoRow>
                    {m.directory_boost_until && (
                      <InfoRow label="Spotlight Until">{formatReadableDate(m.directory_boost_until)}</InfoRow>
                    )}
                  </dl>
                </section>

                <section className="card-surface p-5 space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-xl font-semibold text-emerald-deep">
                      Membership Card
                    </h2>
                    <StatusBadge status={getCardStatusLabel(m.physical_card_status)} />
                  </div>
                  <p className="text-sm text-ink-body break-words">
                    {m.physical_card_address || "No physical delivery address saved yet."}
                  </p>
                  {m.tier === "elder" && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(m.physical_card_status === "eligible" || m.physical_card_status === "requested") && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            void runAction(
                              () =>
                                apiFetch(`/api/operator/cards/${encodeURIComponent(m.id)}`, {
                                  method: "PUT",
                                  body: { status: "dispatched" },
                                }),
                              "Marked physical card as On the Way.",
                            )
                          }
                          className="btn-secondary btn-sm"
                        >
                          Mark Card Sent
                        </button>
                      )}
                      {m.physical_card_status === "dispatched" && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            void runAction(
                              () =>
                                apiFetch(`/api/operator/cards/${encodeURIComponent(m.id)}`, {
                                  method: "PUT",
                                  body: { status: "delivered" },
                                }),
                              "Marked physical card as Delivered.",
                            )
                          }
                          className="btn-primary btn-sm"
                        >
                          Mark Card Delivered
                        </button>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>

            {/* Bank Account & History */}
            <section className="card-surface p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Building2 className="w-5 h-5 text-emerald-deep shrink-0" />
                  <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                    Bank Account &amp; History
                  </h2>
                </div>
                {m.account_number && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setBankDialogAction(m.bank_verified ? "unverify" : "verify")}
                      className="btn-secondary btn-sm"
                    >
                      {m.bank_verified ? <XCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                      {m.bank_verified ? "Mark Unverified" : "Mark Verified"}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setBankDialogAction("reset")}
                      className="btn-danger"
                    >
                      Reset Bank
                    </button>
                  </div>
                )}
              </div>

              {m.account_number ? (
                <div className="rounded-xl bg-ivory border border-border-warm p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink break-words">{m.bank_name || `Code ${m.bank_code}`}</span>
                    <StatusBadge
                      status={
                        m.bank_verified
                          ? { label: "Verified", tone: "emerald" }
                          : { label: "Unverified", tone: "gold" }
                      }
                    />
                  </div>
                  <div className="font-mono text-base font-bold text-emerald-deep num">{m.account_number}</div>
                  <div className="text-sm text-ink-body break-words">{m.account_name || "No account name stored"}</div>
                </div>
              ) : (
                <EmptyState
                  title="No bank account saved"
                  description="This member has not linked a payout bank account yet."
                />
              )}

              {data.bankHistory.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-sand">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" /> Historical Linked Accounts ({data.bankHistory.length})
                  </div>
                  <div className="space-y-2">
                    {data.bankHistory.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm"
                      >
                        <div className="min-w-0 break-words">
                          <span className="font-mono font-semibold text-ink num">{h.account_number}</span>
                          <span className="text-ink-muted"> · Bank {h.bank_code}</span>
                          {h.account_name && <span className="text-ink-body"> · {h.account_name}</span>}
                        </div>
                        <div className="text-xs text-ink-muted shrink-0">{formatDateTimeWat(h.linked_at)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================================================================== */}
        {/* TAB 2: TELEMETRY & ACTIVATION FUNNEL TIMELINE                      */}
        {/* ================================================================== */}
        {activeTab === "telemetry" && (
          <div className="space-y-5 animate-step-in">
            {!funnel && rawEvents.length === 0 ? (
              <section className="card-surface p-6">
                <EmptyState
                  icon={<Activity className="w-8 h-8" />}
                  title="No telemetry recorded yet"
                  description="Once this member opens the activation flow, every step, dwell duration, error, and milestone will appear here."
                />
              </section>
            ) : (
              <>
                {/* 13-Step Activation Funnel Rail */}
                <section className="card-surface p-4 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                        Activation Funnel Progress
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {funnel?.first_seen_at ? `First seen ${formatDateTimeWat(funnel.first_seen_at)} · ` : ""}
                        {funnel?.last_seen_at ? `Last seen ${formatDateTimeWat(funnel.last_seen_at)}` : ""}
                      </p>
                    </div>
                    {funnel?.device_class && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-parchment border border-border-warm px-3 py-1 text-xs font-semibold text-ink capitalize self-start sm:self-auto">
                        <Smartphone className="w-3.5 h-3.5 text-emerald-deep" />
                        {funnel.device_class}
                        {funnel.last_viewport ? ` · ${funnel.last_viewport}` : ""}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                    {FUNNEL_STEPS.map((step, idx) => {
                      const reached = maxDepth >= idx;
                      const isMax = maxDepth === idx && funnel?.max_step_reached === step;
                      const isCurrent = currentStepDepth === idx && funnel?.current_step === step;
                      const dwell = dwellByStep.get(step);
                      return (
                        <button
                          key={step}
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            setTelStep((prev) => (prev === step ? "all" : step));
                          }}
                          className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer min-h-[68px] flex flex-col justify-between gap-1 ${
                            telStep === step
                              ? "border-emerald-deep bg-emerald-deep text-white"
                              : isMax
                                ? "border-gold bg-gold-soft text-ink"
                                : reached
                                  ? "border-border-emerald bg-emerald-soft/60 text-emerald-deep"
                                  : "border-border-warm bg-ivory text-ink-muted"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold num opacity-80">#{idx}</span>
                            {isCurrent && (
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                                  telStep === step ? "bg-white/20 text-white" : "bg-emerald-deep text-white"
                                }`}
                              >
                                Now
                              </span>
                            )}
                            {!isCurrent && isMax && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-gold-cta text-white">
                                Max
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold leading-snug break-words">
                            {getFunnelStepShortLabel(step)}
                          </div>
                          <div className={`text-[11px] num ${telStep === step ? "text-emerald-soft" : "text-ink-muted"}`}>
                            {dwell ? `${dwell.visits}× · ${formatDurationMs(dwell.avg_duration_ms)}` : reached ? "Passed" : "—"}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Key Telemetry & Milestone KPIs */}
                {funnel && (
                  <section className="card-surface p-4 sm:p-6 space-y-4">
                    <h2 className="font-display text-xl font-semibold text-emerald-deep">
                      Milestones &amp; Friction Signals
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                      <MiniMetric
                        label="Events / Sessions"
                        value={`${funnel.total_events} / ${funnel.total_sessions}`}
                        sub={`${funnel.total_flow_opens} flow opens`}
                      />
                      <MiniMetric
                        label="Time in Flow"
                        value={formatDurationMs(funnel.total_time_in_flow_ms)}
                        sub={funnel.last_selected_tier ? `Tier picked: ${funnel.last_selected_tier}` : "No tier picked"}
                      />
                      <MiniMetric
                        label="Back / Exits"
                        value={`${funnel.total_back_navigations} / ${funnel.total_exit_attempts}`}
                        sub={`${funnel.total_hardware_backs} device back · ${funnel.total_skips} skips`}
                        tone={funnel.total_exit_attempts > 0 || funnel.total_skips > 0 ? "gold" : "default"}
                      />
                      <MiniMetric
                        label="Bank Verify"
                        value={funnel.bank_verified ? "Verified" : "Pending"}
                        sub={`${funnel.bank_verify_attempts} tries · ${funnel.bank_verify_failures} failed`}
                        tone={funnel.bank_verify_failures > 0 ? "crimson" : funnel.bank_verified ? "emerald" : "default"}
                      />
                      <MiniMetric
                        label="Explainer Reader"
                        value={funnel.reader_completed ? "Completed" : `${funnel.reader_max_scroll_pct}%`}
                        sub={`${funnel.reader_opened_count} opens · ${funnel.reader_early_locked_taps} early taps`}
                        tone={funnel.reader_completed ? "emerald" : "default"}
                      />
                      <MiniMetric
                        label="Audio Note"
                        value={funnel.audio_qualified ? "98%+ Done" : `${funnel.audio_max_position_sec}s`}
                        sub={`${funnel.audio_play_count} plays · ${funnel.audio_scrub_count} scrubs · ${funnel.audio_error_count} err`}
                        tone={funnel.audio_error_count > 0 ? "crimson" : funnel.audio_qualified ? "emerald" : "default"}
                      />
                      <MiniMetric
                        label="Checkout"
                        value={`${funnel.checkout_init_count} / ${funnel.checkout_open_count}`}
                        sub={funnel.last_payment_status ? `Last: ${funnel.last_payment_status}` : "Inits / opens"}
                        tone={funnel.checkout_open_count > 0 ? "emerald" : "default"}
                      />
                      <MiniMetric
                        label="Inquiries"
                        value={String(funnel.total_inquiries_submitted)}
                        sub={funnel.notif_channel ? `Alert: ${funnel.notif_channel}` : "No alert channel"}
                      />
                    </div>
                  </section>
                )}

                {/* Per-Step Dwell Breakdown */}
                {data.telemetry.stepDwellBreakdown.length > 0 && (
                  <section className="card-surface p-4 sm:p-6 space-y-3">
                    <h2 className="font-display text-xl font-semibold text-emerald-deep flex items-center gap-2">
                      <Clock className="w-5 h-5" /> Step Dwell Breakdown
                    </h2>
                    <div className="space-y-2">
                      {data.telemetry.stepDwellBreakdown.map((row) => (
                        <div
                          key={row.step_name}
                          className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-sm"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-ink">{getFunnelStepLabel(row.step_name)}</span>
                            <span className="text-xs text-ink-muted ml-2 num">{row.visits} visits</span>
                            {row.back_exits > 0 && (
                              <span className="text-xs font-semibold text-crimson ml-2 num">
                                {row.back_exits} back exit{row.back_exits === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                          <div className="text-xs sm:text-sm font-semibold text-emerald-deep num shrink-0">
                            Avg {formatDurationMs(row.avg_duration_ms)} · Total {formatDurationMs(row.total_duration_ms)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Activation Inquiries (with audio player!) */}
                {data.telemetry.inquiries.length > 0 && (
                  <section className="card-surface p-4 sm:p-6 space-y-3">
                    <h2 className="font-display text-xl font-semibold text-emerald-deep flex items-center gap-2">
                      <Volume2 className="w-5 h-5" /> Questions &amp; Voice Notes ({data.telemetry.inquiries.length})
                    </h2>
                    <div className="space-y-3">
                      {data.telemetry.inquiries.map((inq) => (
                        <div key={inq.id} className="rounded-xl bg-ivory border border-border-warm p-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                            <span className="font-semibold text-gold-ink uppercase">{inq.source.replace(/_/g, " ")}</span>
                            <span>{formatDateTimeWat(inq.created_at)}</span>
                          </div>
                          <p className="text-sm text-ink font-medium break-words whitespace-pre-wrap">{inq.question}</p>
                          {inq.contact_info && (
                            <div className="text-xs text-ink-muted break-words">Contact: {inq.contact_info}</div>
                          )}
                          {inq.has_voice_note === 1 && (
                            <div className="pt-1 space-y-1">
                              <div className="text-xs font-semibold text-emerald-deep">
                                Voice note ({inq.voice_duration_sec}s)
                              </div>
                              <audio
                                controls
                                preload="none"
                                src={`/api/operator/users/${encodeURIComponent(m.id)}/inquiries/${encodeURIComponent(inq.id)}/voice`}
                                className="w-full h-10"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Filterable Event Timeline */}
                <section className="card-surface p-4 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                        Event Timeline
                      </h2>
                      <p className="text-xs text-ink-muted num">
                        Showing {filteredEvents.length} of {rawEvents.length} loaded events
                        {totalEventsOnServer !== null ? ` (${totalEventsOnServer} total)` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setTelView((v) => (v === "flat" ? "grouped" : "flat"))}
                        className="btn-secondary btn-sm"
                      >
                        {telView === "flat" ? "Group by Session" : "Flat Timeline"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTelOrder((o) => (o === "desc" ? "asc" : "desc"))}
                        className="btn-secondary btn-sm"
                      >
                        {telOrder === "desc" ? "Newest First" : "Oldest First"}
                      </button>
                    </div>
                  </div>

                  {/* Filter Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <select
                      aria-label="Filter by category"
                      value={telCategory}
                      onChange={(e) => setTelCategory(e.target.value)}
                      className="input-field !min-h-[44px] text-sm"
                    >
                      <option value="all">All categories</option>
                      {TELEMETRY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {getTelemetryCategoryLabel(cat)}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by direction"
                      value={telDirection}
                      onChange={(e) => setTelDirection(e.target.value as "all" | "forward" | "back" | "friction")}
                      className="input-field !min-h-[44px] text-sm"
                    >
                      <option value="all">All signals</option>
                      <option value="friction">Friction / errors / back</option>
                      <option value="forward">Forward steps</option>
                      <option value="back">Back navigation</option>
                    </select>

                    <select
                      aria-label="Filter by step"
                      value={telStep}
                      onChange={(e) => setTelStep(e.target.value)}
                      className="input-field !min-h-[44px] text-sm"
                    >
                      <option value="all">All funnel steps</option>
                      {FUNNEL_STEPS.map((step) => (
                        <option key={step} value={step}>
                          {getFunnelStepLabel(step)}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by session"
                      value={telSession}
                      onChange={(e) => setTelSession(e.target.value)}
                      className="input-field !min-h-[44px] text-sm"
                    >
                      <option value="all">All sessions ({sessionOptions.length})</option>
                      {sessionOptions.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          Session #{sessionOptions.length - idx} ({s.count} events)
                        </option>
                      ))}
                    </select>
                  </div>

                  {filteredEvents.length === 0 ? (
                    <EmptyState
                      title="No events match these filters"
                      description="Clear a filter chip to view the member's full timeline."
                      action={
                        <button
                          type="button"
                          onClick={() => {
                            setTelCategory("all");
                            setTelDirection("all");
                            setTelStep("all");
                            setTelSession("all");
                          }}
                          className="btn-secondary btn-sm"
                        >
                          Clear Filters
                        </button>
                      }
                    />
                  ) : telView === "grouped" ? (
                    <div className="space-y-4">
                      {groupedEvents.map((grp) => (
                        <div key={grp.sessionId} className="rounded-xl border border-border-warm overflow-hidden">
                          <div className="bg-parchment px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink">
                            <span className="font-mono break-all">Session {grp.sessionId.slice(0, 18)}</span>
                            <span className="text-ink-muted capitalize">
                              {grp.events.length} events{grp.device ? ` · ${grp.device}` : ""}
                            </span>
                          </div>
                          <div className="divide-y divide-sand bg-paper">
                            {grp.events.map((evt) => (
                              <EventTimelineRow
                                key={evt.id}
                                event={evt}
                                expanded={expandedEventId === evt.id}
                                onToggle={() => setExpandedEventId((id) => (id === evt.id ? null : evt.id))}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="divide-y divide-sand rounded-xl border border-border-warm bg-paper overflow-hidden">
                      {filteredEvents.map((evt) => (
                        <EventTimelineRow
                          key={evt.id}
                          event={evt}
                          expanded={expandedEventId === evt.id}
                          onToggle={() => setExpandedEventId((id) => (id === evt.id ? null : evt.id))}
                        />
                      ))}
                    </div>
                  )}

                  {rawEvents.length >= 200 && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        disabled={loadingMoreEvents}
                        onClick={() => void loadFullTelemetry()}
                        className="btn-secondary btn-sm"
                      >
                        <RefreshCw className={`w-4 h-4 ${loadingMoreEvents ? "animate-spin" : ""}`} />
                        {loadingMoreEvents ? "Loading full history..." : "Load Up to 500 Events"}
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {/* ================================================================== */}
        {/* TAB 3: FINANCES, PAYOUTS, LOCKS & LEDGERS                          */}
        {/* ================================================================== */}
        {activeTab === "finances" && (
          <div className="space-y-5 animate-step-in">
            {/* Payments */}
            <section className="card-surface p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep flex items-center gap-2">
                <CreditCard className="w-5 h-5" /> Payments ({data.finances.payments.length})
              </h2>
              {data.finances.payments.length === 0 ? (
                <EmptyState title="No payments yet" description="Stake and upgrade transactions will appear here." />
              ) : (
                <div className="space-y-2.5">
                  {data.finances.payments.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-ivory border border-border-warm p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink num">{formatNgn(p.amount_ngn)}</span>
                          <StatusBadge status={formatPaymentStatusBadge(p.status)} />
                          <span className="text-xs font-semibold text-ink-muted capitalize">
                            {p.purpose.replace(/_/g, " ")} → {p.target_tier}
                          </span>
                        </div>
                        <div className="text-xs text-ink-muted font-mono break-all">{p.reference}</div>
                      </div>
                      <div className="text-xs text-ink-muted shrink-0">
                        {formatDateTimeWat(p.verified_at || p.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Payout Requests */}
            <section className="card-surface p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep flex items-center gap-2">
                <Wallet className="w-5 h-5" /> Withdrawals ({data.finances.payouts.length})
              </h2>
              {data.finances.payouts.length === 0 ? (
                <EmptyState title="No withdrawals yet" description="Wednesday payout requests will appear here." />
              ) : (
                <div className="space-y-3">
                  {data.finances.payouts.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-ivory border border-border-warm p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink num">{formatNgn(p.amount_ngn)}</span>
                          <StatusBadge status={getPayoutStatusLabel(p.status)} />
                        </div>
                        <div className="text-xs text-ink-body break-words">
                          {p.bank_name} · <span className="font-mono num">{p.account_number}</span> · {p.account_name}
                        </div>
                        <div className="text-xs text-ink-muted font-mono break-all">
                          {p.korapay_reference} · Batch {p.scheduled_batch_date}
                        </div>
                        {p.review_note && <div className="text-xs text-ink-muted">Note: {p.review_note}</div>}
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        {p.status === "pending_review" && (
                          <>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => setApprovePayout(p)}
                              className="btn-primary btn-sm"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => setRejectPayout(p)}
                              className="btn-danger"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {p.status === "processing" && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              void runAction(
                                () =>
                                  apiFetch(`/api/operator/payouts/${encodeURIComponent(p.id)}/reconcile`, {
                                    method: "POST",
                                  }),
                                "Transfer reconciled with Korapay.",
                              )
                            }
                            className="btn-secondary btn-sm"
                          >
                            <RefreshCw className="w-4 h-4" /> Check Status
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Growth Locks & Refunds */}
            <div className="grid lg:grid-cols-2 gap-5">
              <section className="card-surface p-4 sm:p-6 space-y-3 min-w-0">
                <h2 className="font-display text-xl font-semibold text-emerald-deep flex items-center gap-2">
                  <Lock className="w-5 h-5" /> Growth Locks ({data.finances.growthLocks.length})
                </h2>
                {data.finances.growthLocks.length === 0 ? (
                  <p className="text-sm text-ink-muted">No growth locks created.</p>
                ) : (
                  <div className="space-y-2">
                    {data.finances.growthLocks.map((g) => (
                      <div key={g.id} className="rounded-xl bg-ivory border border-border-warm p-3 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-ink num">{formatNgn(g.principal_ngn)}</span>
                          <StatusBadge status={getLockStatusLabel(g.status)} />
                        </div>
                        <div className="text-xs text-ink-muted num">
                          Bonus: {formatNgn(g.bonus_credits_ngn)} · Returns {formatReadableDate(g.unlocks_at)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="card-surface p-4 sm:p-6 space-y-3 min-w-0">
                <h2 className="font-display text-xl font-semibold text-emerald-deep">
                  Daily Contributions ({data.activity.totalContributions})
                </h2>
                <p className="text-xs text-ink-muted num">
                  {data.activity.contributionsLast7d} check-ins in the last 7 days
                </p>
                {data.activity.recentContributions.length === 0 ? (
                  <p className="text-sm text-ink-muted">No contributions recorded yet.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {data.activity.recentContributions.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl bg-ivory border border-border-warm px-3 py-2 flex items-center justify-between gap-2 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-ink capitalize">{c.action_type.replace(/_/g, " ")}</div>
                          <div className="text-xs text-ink-muted num">{c.wat_date}</div>
                        </div>
                        <div className="text-sm font-bold text-emerald-deep num shrink-0">
                          +{formatNgn(c.credits_earned_ngn)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {data.finances.refunds.length > 0 && (
              <section className="card-surface p-4 sm:p-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-emerald-deep">
                  Historical Refund Records ({data.finances.refunds.length})
                </h2>
                <div className="space-y-2">
                  {data.finances.refunds.map((r) => (
                    <div key={r.id} className="rounded-xl bg-ivory border border-border-warm p-3 flex flex-wrap justify-between gap-2 text-sm">
                      <div>
                        <span className="font-semibold num">{formatNgn(r.amount_ngn)}</span> · {r.bank_name} ({r.account_number})
                      </div>
                      <StatusBadge status={getRefundStatusLabel(r.status)} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Cash & Credit Ledgers */}
            <section className="card-surface p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">Ledgers</h2>
                <div className="inline-flex rounded-xl bg-parchment border border-border-warm p-1 gap-1">
                  {(["cash", "credit"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLedgerTab(key)}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        ledgerTab === key ? "bg-emerald-deep text-white" : "text-ink-body hover:text-emerald-deep"
                      }`}
                    >
                      {key === "cash"
                        ? `Cash (${data.finances.cashLedger.length})`
                        : `Credits (${data.finances.creditLedger.length})`}
                    </button>
                  ))}
                </div>
              </div>

              {(ledgerTab === "cash" ? data.finances.cashLedger : data.finances.creditLedger).length === 0 ? (
                <EmptyState
                  title={`No ${ledgerTab} ledger entries`}
                  description="All balance movements are recorded here atomically."
                />
              ) : (
                <div className="divide-y divide-sand">
                  {(ledgerTab === "cash" ? data.finances.cashLedger : data.finances.creditLedger).map((entry) => {
                    const positive = entry.delta_ngn >= 0;
                    return (
                      <div
                        key={entry.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-sm"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-ink break-words">
                            {formatLedgerEntryType(entry.entry_type)}
                          </div>
                          <div className="text-xs text-ink-body break-words">{entry.description}</div>
                          <div className="text-xs text-ink-muted">{formatDateTimeWat(entry.created_at)}</div>
                        </div>
                        <div className="sm:text-right shrink-0 num">
                          <div className={`font-bold ${positive ? "text-emerald-deep" : "text-crimson"}`}>
                            {positive ? "+" : ""}
                            {formatNgn(entry.delta_ngn)}
                          </div>
                          <div className="text-xs text-ink-muted">Bal: {formatNgn(entry.balance_after_ngn)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================================================================== */}
        {/* TAB 4: REFERRALS, UPLINE/DOWNLINE & SELF-REFERRAL SIGNALS          */}
        {/* ================================================================== */}
        {activeTab === "network" && (
          <div className="space-y-5 animate-step-in">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <MiniMetric label="Level 1 Direct" value={String(data.referrals.stats.level1Count)} tone="emerald" />
              <MiniMetric label="Level 2 Circle" value={String(data.referrals.stats.level2Count)} />
              <MiniMetric
                label="Review Flags"
                value={String(data.referrals.stats.selfReferralCount)}
                tone={data.referrals.stats.selfReferralCount > 0 ? "crimson" : "default"}
              />
              <MiniMetric
                label="Referral Cash"
                value={formatNgn(data.referrals.stats.instantCashEarnedNgn)}
                sub={`Team bonus: ${formatNgn(data.referrals.stats.teamDripCreditsNgn)}`}
                tone="gold"
              />
            </div>

            {/* Upline */}
            <section className="card-surface p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-xl font-semibold text-emerald-deep">Referred By (Upline)</h2>
              {data.upline ? (
                <Link
                  to={`/operator/users/${encodeURIComponent(data.upline.id)}`}
                  state={{ from: backTo }}
                  className="rounded-xl bg-ivory border border-border-warm hover:border-emerald-deep p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-emerald-deep break-words">{data.upline.full_name}</span>
                      <TierBadge tier={data.upline.tier} />
                      <StatusBadge status={getMemberStatusLabel(data.upline.status)} />
                    </div>
                    <div className="text-xs text-ink-muted num">
                      {data.upline.member_code} · {formatNigerianPhone(data.upline.phone_e164)} · {data.upline.city_state}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-emerald-deep shrink-0" />
                </Link>
              ) : (
                <p className="text-sm text-ink-muted">Joined directly without a referral link.</p>
              )}
            </section>

            {/* Self-Referral Signals */}
            {data.referrals.selfReferralFlags.length > 0 && (
              <section className="card-surface p-4 sm:p-6 space-y-3 border-crimson-border bg-crimson-soft/40">
                <h2 className="font-display text-xl font-semibold text-crimson flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5" /> Self-Referral Flags ({data.referrals.selfReferralFlags.length})
                </h2>
                <div className="space-y-2.5">
                  {data.referrals.selfReferralFlags.map((flag) => (
                    <div key={flag.id} className="rounded-xl bg-paper border border-crimson-border p-3.5 text-sm space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-crimson">
                        <Link to={`/operator/users/${encodeURIComponent(flag.referrer_id)}`} state={{ from: backTo }} className="underline">
                          {flag.referrer_name}
                        </Link>
                        <span>→</span>
                        <Link to={`/operator/users/${encodeURIComponent(flag.referred_id)}`} state={{ from: backTo }} className="underline">
                          {flag.referred_name}
                        </Link>
                      </div>
                      <div className="text-xs text-ink-body break-words">
                        {flag.self_referral_reason || "Flagged by automatic check"} ·{" "}
                        {formatNgn(flag.instant_amount_ngn)} paid as <strong>{flag.instant_paid_as}</strong>
                      </div>
                      <div className="text-xs text-ink-muted">{formatDateTimeWat(flag.created_at)}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Level 1 Downline */}
            <section className="card-surface p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep flex items-center gap-2">
                <Users className="w-5 h-5" /> Direct Introductions ({data.referrals.level1.length})
              </h2>
              {data.referrals.level1.length === 0 ? (
                <EmptyState title="No direct referrals yet" description="Friends guided in by this member will appear here." />
              ) : (
                <div className="space-y-2.5">
                  {data.referrals.level1.map((r) => (
                    <Link
                      key={r.id}
                      to={`/operator/users/${encodeURIComponent(r.referred_id)}`}
                      state={{ from: backTo }}
                      className="block rounded-xl bg-ivory border border-border-warm hover:border-emerald-deep p-3.5 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-ink break-words">{r.full_name}</span>
                            <TierBadge tier={r.tier} />
                            <StatusBadge status={getMemberStatusLabel(r.status)} />
                            {r.is_self_referral === 1 && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-crimson-soft text-crimson border border-crimson-border">
                                Flagged
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-ink-muted num">
                            {r.member_code} · {r.city_state} · {formatReadableDate(r.created_at)}
                          </div>
                        </div>
                        <div className="sm:text-right shrink-0 text-xs num">
                          <div className="font-bold text-emerald-deep">{formatNgn(r.instant_amount_ngn)}</div>
                          <div className="text-ink-muted capitalize">Paid as {r.instant_paid_as}</div>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Level 2 Downline */}
            {data.referrals.level2.length > 0 && (
              <section className="card-surface p-4 sm:p-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-emerald-deep">
                  Level 2 Circle ({data.referrals.level2.length})
                </h2>
                <div className="space-y-2">
                  {data.referrals.level2.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/operator/users/${encodeURIComponent(r.id)}`}
                          state={{ from: backTo }}
                          className="font-semibold text-emerald-deep hover:underline"
                        >
                          {r.full_name}
                        </Link>
                        <span className="text-xs text-ink-muted ml-2 capitalize">{r.tier}</span>
                      </div>
                      <div className="text-xs text-ink-muted">
                        Via{" "}
                        <Link
                          to={`/operator/users/${encodeURIComponent(r.upline_id)}`}
                          state={{ from: backTo }}
                          className="font-semibold text-ink hover:underline"
                        >
                          {r.upline_name}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ================================================================== */}
        {/* TAB 5: OPERATOR NOTES & AUDIT LOG                                  */}
        {/* ================================================================== */}
        {activeTab === "notes" && (
          <div className="grid lg:grid-cols-2 gap-5 animate-step-in">
            {/* Notes */}
            <section className="card-surface p-4 sm:p-6 space-y-4 min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep flex items-center gap-2">
                <FileText className="w-5 h-5" /> Operator Notes ({data.notes.length})
              </h2>

              <form onSubmit={(e) => void handleAddNote(e)} className="space-y-3 rounded-xl bg-ivory border border-border-warm p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase text-ink-muted">Category</span>
                  <select
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value as AdminNoteCategory)}
                    className="input-field !min-h-[42px] !w-auto text-sm flex-1 min-w-[160px]"
                  >
                    {ADMIN_NOTE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {getNoteCategoryLabel(cat).label}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder="Write a clear internal note for fellow operators..."
                  className="input-field !min-h-[84px] text-sm"
                />
                <button
                  type="submit"
                  disabled={actionBusy || !noteText.trim()}
                  className="btn-primary btn-sm w-full sm:w-auto"
                >
                  Save Note
                </button>
              </form>

              {data.notes.length === 0 ? (
                <p className="text-sm text-ink-muted">No operator notes yet for this member.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.notes.map((n) => (
                    <div key={n.id} className="rounded-xl bg-ivory border border-border-warm p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <StatusBadge status={getNoteCategoryLabel(n.category)} />
                          <span className="font-semibold text-ink">{n.operator_name}</span>
                          <span className="text-ink-muted">{formatDateTimeWat(n.created_at)}</span>
                        </div>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => setDeleteNoteId(n.id)}
                          aria-label="Delete note"
                          className="p-2 rounded-lg text-crimson hover:bg-crimson-soft cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-sm text-ink whitespace-pre-wrap break-words">{n.note}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Audit Log */}
            <section className="card-surface p-4 sm:p-6 space-y-4 min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep flex items-center gap-2">
                <ShieldCheck className="w-5 h-5" /> Member Audit Log ({data.auditLog.length})
              </h2>
              {data.auditLog.length === 0 ? (
                <AlertBanner tone="info">No operator actions recorded for this member yet.</AlertBanner>
              ) : (
                <div className="divide-y divide-sand">
                  {data.auditLog.map((a) => {
                    const details = parseSafeJson(a.details_json);
                    return (
                      <div key={a.id} className="py-3 space-y-1 text-sm">
                        <div className="font-semibold text-ink break-words">{getAuditActionLabel(a.action)}</div>
                        <div className="text-xs text-ink-muted">
                          {a.operator_name} · {formatDateTimeWat(a.created_at)}
                        </div>
                        {details && Object.keys(details).length > 0 && (
                          <div className="text-xs text-ink-body bg-ivory border border-border-warm rounded-lg px-2.5 py-1.5 space-y-0.5 break-words">
                            {Object.entries(details).map(([k, v]) => (
                              <div key={k}>
                                <span className="font-semibold text-ink-muted">{k}: </span>
                                <span>{formatMetaValue(v)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

function EventTimelineRow({
  event,
  expanded,
  onToggle,
}: {
  event: TelemetryEventRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const isFriction =
    HIGH_FRICTION_SET.has(event.event_name) || event.category === "error" || event.direction === "back";
  const metadata = parseSafeJson(event.metadata_json);
  const hasMeta = Boolean(metadata && Object.keys(metadata).length > 0);

  return (
    <div className={`px-3.5 py-3 space-y-2 ${isFriction ? "bg-crimson-soft/25" : "bg-paper"}`}>
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left flex items-start justify-between gap-2.5 cursor-pointer"
      >
        <div className="min-w-0 space-y-1 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-sm text-ink break-words">
              {formatTelemetryEventLabel(event.event_name)}
            </span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${getCategoryBadgeClass(event.category)}`}
            >
              {getTelemetryCategoryLabel(event.category)}
            </span>
            {event.direction === "back" && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gold-soft text-gold-ink border border-border-gold">
                Back
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted">
            <span className="num">{formatDateTimeWat(event.created_at)}</span>
            {event.from_step && event.to_step ? (
              <span>
                {getFunnelStepShortLabel(event.from_step)} → {getFunnelStepShortLabel(event.to_step)}
              </span>
            ) : event.step_name ? (
              <span>{getFunnelStepLabel(event.step_name)}</span>
            ) : null}
            {event.step_duration_ms !== null && event.step_duration_ms > 0 && (
              <span className="num font-semibold text-emerald-deep">
                {formatDurationMs(event.step_duration_ms)}
              </span>
            )}
            {event.device_class && <span className="capitalize">{event.device_class}</span>}
          </div>
        </div>
        <span className="p-1 text-ink-muted shrink-0">
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {expanded && (
        <div className="rounded-xl bg-ivory border border-border-warm p-3 text-xs space-y-1.5 break-words">
          <div className="grid sm:grid-cols-2 gap-1.5 text-ink-body">
            <div>
              <span className="font-bold text-ink-muted">Event: </span>
              <span className="font-mono">{event.event_name}</span>
            </div>
            <div>
              <span className="font-bold text-ink-muted">Seq: </span>
              <span className="num">#{event.seq}</span>
            </div>
            <div className="break-all">
              <span className="font-bold text-ink-muted">Session: </span>
              <span className="font-mono">{event.flow_session_id}</span>
            </div>
            <div>
              <span className="font-bold text-ink-muted">Viewport: </span>
              <span>{event.viewport || "—"}</span>
            </div>
            {event.time_since_open_ms !== null && (
              <div>
                <span className="font-bold text-ink-muted">Since open: </span>
                <span className="num">{formatDurationMs(event.time_since_open_ms)}</span>
              </div>
            )}
            {event.referrer_path && (
              <div>
                <span className="font-bold text-ink-muted">Referrer: </span>
                <span className="font-mono">{event.referrer_path}</span>
              </div>
            )}
          </div>
          {hasMeta && metadata && (
            <div className="pt-2 border-t border-sand space-y-0.5">
              <div className="font-bold text-ink-muted uppercase tracking-wider text-[10px]">Metadata</div>
              {Object.entries(metadata).map(([k, v]) => (
                <div key={k} className="text-ink">
                  <span className="font-semibold text-ink-muted">{k}: </span>
                  <span className="font-mono break-all">{formatMetaValue(v)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
