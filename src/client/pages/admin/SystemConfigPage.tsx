import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Layers,
  Loader2,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { sanitizeUserErrorMessage } from "../../../shared/errors";
import {
  sanitizeMetaDomainVerification,
  sanitizeMetaPixelId,
  type MetaCapiLogItem,
  type MetaCapiSendResult,
  type MetaEventName,
  type MetaTrackingAdminConfig,
} from "../../../shared/meta";
import { formatReadableDate } from "../../../shared/schedule";
import {
  formatNgn,
  type ContributionActionType,
  type CreditStoreItemType,
  type TierId,
} from "../../../shared/tiers";
import type { SystemConfigBundle } from "../../../shared/types";
import { AdminLayout, type ConfigSection } from "../../layouts/AdminLayout";
import { AlertBanner, ToastBanner } from "../../components/ui/AlertBanner";
import { ErrorRetryState, PageLoadingSkeleton } from "../../components/ui/AsyncState";
import { useSystemConfig } from "../../context/ConfigContext";
import { ApiError, apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { forceTrackMetaTestEvent } from "../../lib/metaPixel";

function NumberField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  hint,
  min = 0,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  prefix?: string;
  suffix?: string;
  hint?: string;
  min?: number;
}) {
  return (
    <label className="block space-y-1.5 min-w-0">
      <span className="block text-sm font-semibold text-ink leading-snug">{label}</span>
      <div className="relative flex items-center">
        {prefix && (
          <span className="absolute left-3.5 text-sm font-bold text-ink-muted pointer-events-none select-none">
            {prefix}
          </span>
        )}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => {
            const parsed = e.target.value === "" ? 0 : Math.floor(Number(e.target.value));
            onChange(Number.isFinite(parsed) ? Math.max(min, parsed) : 0);
          }}
          className={`input-field num font-semibold ${prefix ? "!pl-9" : ""} ${
            suffix ? (suffix.length > 2 ? "!pr-14" : "!pr-11") : ""
          }`}
        />
        {suffix && (
          <span className="absolute right-3.5 text-xs font-bold text-ink-muted pointer-events-none select-none">
            {suffix}
          </span>
        )}
      </div>
      {hint && <span className="block text-xs text-ink-muted leading-snug">{hint}</span>}
    </label>
  );
}

const SECTION_TABS: Array<{
  id: ConfigSection;
  label: string;
  shortLabel: string;
  icon: typeof SlidersHorizontal;
}> = [
  { id: "rules", label: "Program Rules", shortLabel: "Rules", icon: SlidersHorizontal },
  { id: "tiers", label: "Membership Tiers", shortLabel: "Tiers", icon: Layers },
  { id: "rewards", label: "Daily Rewards & Store", shortLabel: "Rewards", icon: Sparkles },
  { id: "meta", label: "Meta Ads & Tracking", shortLabel: "Meta Ads", icon: Megaphone },
];

const PIXEL_TEST_EVENTS: Array<{ name: MetaEventName; label: string }> = [
  { name: "PageView", label: "PageView" },
  { name: "Lead", label: "Lead" },
  { name: "CompleteRegistration", label: "CompleteRegistration" },
  { name: "InitiateCheckout", label: "InitiateCheckout" },
  { name: "Purchase", label: "Purchase" },
];

const TIER_ACCENT: Record<TierId, string> = {
  starter: "border-t-emerald-mid",
  agent: "border-t-emerald-deep",
  elder: "border-t-gold",
};

export function SystemConfigPage() {
  const { refreshConfig } = useSystemConfig();
  const [section, setSection] = useState<ConfigSection>("rules");
  const [saved, setSaved] = useState<SystemConfigBundle | null>(null);
  const [draft, setDraft] = useState<SystemConfigBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [metaAdmin, setMetaAdmin] = useState<MetaTrackingAdminConfig | null>(null);
  const [capiTokenDraft, setCapiTokenDraft] = useState("");
  const [clearCapiToken, setClearCapiToken] = useState(false);
  const [testEventCodeDraft, setTestEventCodeDraft] = useState("");
  const [metaLogs, setMetaLogs] = useState<MetaCapiLogItem[]>([]);
  const [metaLogsLoading, setMetaLogsLoading] = useState(false);
  const [capiTestBusy, setCapiTestBusy] = useState(false);
  const [capiTestEvent, setCapiTestEvent] = useState<MetaEventName>("CompleteRegistration");
  const [capiTestResult, setCapiTestResult] = useState<MetaCapiSendResult | null>(null);

  const loadMetaLogs = useCallback(async () => {
    setMetaLogsLoading(true);
    try {
      const res = await apiFetch<{ logs: MetaCapiLogItem[]; metaTrackingAdmin: MetaTrackingAdminConfig }>(
        "/api/operator/meta/logs",
      );
      setMetaLogs(res.logs ?? []);
      if (res.metaTrackingAdmin) setMetaAdmin(res.metaTrackingAdmin);
    } catch {
      // Non-fatal
    } finally {
      setMetaLogsLoading(false);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiFetch<SystemConfigBundle>("/api/operator/config");
      setSaved(data);
      setDraft(structuredClone(data));
      if (data.metaTrackingAdmin) {
        setMetaAdmin(data.metaTrackingAdmin);
        setTestEventCodeDraft(data.metaTrackingAdmin.testEventCode || "");
      }
      setCapiTokenDraft("");
      setClearCapiToken(false);
    } catch (err) {
      setLoadError(
        sanitizeUserErrorMessage(
          err instanceof Error ? err.message : null,
          "Could not load system settings right now. Please try again.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<SystemConfigBundle>("/api/operator/config")
      .then((data) => {
        if (!cancelled) {
          setSaved(data);
          setDraft(structuredClone(data));
          if (data.metaTrackingAdmin) {
            setMetaAdmin(data.metaTrackingAdmin);
            setTestEventCodeDraft(data.metaTrackingAdmin.testEventCode || "");
          }
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            sanitizeUserErrorMessage(
              err instanceof Error ? err.message : null,
              "Could not load system settings right now. Please try again.",
            ),
          );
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
    if (section !== "meta") return;
    let cancelled = false;
    void apiFetch<{ logs: MetaCapiLogItem[]; metaTrackingAdmin: MetaTrackingAdminConfig }>(
      "/api/operator/meta/logs",
    )
      .then((res) => {
        if (!cancelled) {
          setMetaLogs(res.logs ?? []);
          if (res.metaTrackingAdmin) setMetaAdmin(res.metaTrackingAdmin);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      cancelled = true;
    };
  }, [section]);

  const savedTestCode = metaAdmin?.testEventCode ?? "";
  const isMetaSecretDirty =
    capiTokenDraft.trim().length > 0 || clearCapiToken || testEventCodeDraft.trim() !== savedTestCode;

  const isDirty = useMemo(() => {
    if (!saved || !draft) return false;
    const baseDirty =
      JSON.stringify({ ...saved, updatedAt: null, metaTrackingAdmin: undefined }) !==
      JSON.stringify({ ...draft, updatedAt: null, metaTrackingAdmin: undefined });
    return baseDirty || isMetaSecretDirty;
  }, [saved, draft, isMetaSecretDirty]);

  const invalidSplitTier = useMemo(() => {
    if (!draft) return null;
    for (const id of ["starter", "agent", "elder"] as TierId[]) {
      const t = draft.tiers[id];
      if (t.stakeFlowReservePct + t.stakeFlowOpsPct !== 100) {
        return t.name;
      }
    }
    return null;
  }, [draft]);

  const metaPixelIdInput = draft?.metaTracking.pixelId.trim() ?? "";
  const invalidMetaPixelId = Boolean(metaPixelIdInput && !sanitizeMetaPixelId(metaPixelIdInput));

  const audioUrlMissing = Boolean(
    draft?.activationFlow.audioEnabled && !draft.activationFlow.audioUrl.trim(),
  );

  const handleSave = async () => {
    if (!draft || invalidSplitTier || invalidMetaPixelId) return;
    setSaving(true);
    triggerHaptic("medium");
    try {
      const sanitizedTiers = {
        starter: { ...draft.tiers.starter, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
        agent: { ...draft.tiers.agent, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
        elder: { ...draft.tiers.elder, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
      };
      const cleanedDomain = sanitizeMetaDomainVerification(draft.metaTracking.domainVerification);
      const res = await apiFetch<{ ok: boolean; config: SystemConfigBundle }>("/api/operator/config", {
        method: "PUT",
        body: {
          rules: draft.rules,
          tiers: sanitizedTiers,
          contributionActions: draft.contributionActions,
          creditStore: draft.creditStore,
          activationFlow: {
            ...draft.activationFlow,
            audioUrl: draft.activationFlow.audioUrl.trim(),
          },
          metaTracking: {
            pixelEnabled: draft.metaTracking.pixelEnabled,
            pixelId: metaPixelIdInput.replace(/\s+/g, ""),
            domainVerification: cleanedDomain || draft.metaTracking.domainVerification.trim(),
            iabBreakoutEnabled: draft.metaTracking.iabBreakoutEnabled,
            capiEnabled: draft.metaTracking.capiEnabled,
            capiAccessToken: capiTokenDraft.trim() || undefined,
            clearCapiAccessToken: clearCapiToken || undefined,
            testEventCode: testEventCodeDraft.trim(),
          },
        },
      });
      setSaved(res.config);
      setDraft(structuredClone(res.config));
      if (res.config.metaTrackingAdmin) {
        setMetaAdmin(res.config.metaTrackingAdmin);
        setTestEventCodeDraft(res.config.metaTrackingAdmin.testEventCode || "");
      }
      setCapiTokenDraft("");
      setClearCapiToken(false);
      void refreshConfig();
      triggerHaptic("success");
      setToast({ tone: "success", text: "System config saved to database." });
    } catch (err) {
      triggerHaptic("error");
      setToast({
        tone: "error",
        text: sanitizeUserErrorMessage(
          err instanceof ApiError || err instanceof Error ? err.message : null,
          "Could not save settings. Please review your values and try again.",
        ),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (!saved) return;
    triggerHaptic("light");
    setDraft(structuredClone(saved));
    setCapiTokenDraft("");
    setClearCapiToken(false);
    setTestEventCodeDraft(metaAdmin?.testEventCode || "");
  };

  const updateMetaTracking = <K extends keyof SystemConfigBundle["metaTracking"]>(
    key: K,
    value: SystemConfigBundle["metaTracking"][K],
  ) => {
    setDraft((prev) =>
      prev ? { ...prev, metaTracking: { ...prev.metaTracking, [key]: value } } : prev,
    );
  };

  const handleTestBrowserPixel = (eventName: MetaEventName) => {
    triggerHaptic("light");
    const res = forceTrackMetaTestEvent(eventName, draft?.tiers.starter.stakeNgn ?? 11000);
    setToast({ tone: res.ok ? "success" : "error", text: res.message });
  };

  const handleSendCapiTest = async () => {
    setCapiTestBusy(true);
    setCapiTestResult(null);
    triggerHaptic("medium");
    try {
      const res = await apiFetch<{ ok: boolean; result: MetaCapiSendResult }>("/api/operator/meta/test-capi", {
        body: {
          eventName: capiTestEvent,
          valueNgn: capiTestEvent === "Purchase" || capiTestEvent === "InitiateCheckout" ? 15000 : undefined,
          testEventCode: testEventCodeDraft.trim() || undefined,
        },
      });
      setCapiTestResult(res.result);
      triggerHaptic("success");
      setToast({ tone: "success", text: `Server CAPI ${capiTestEvent} test sent to Meta.` });
      void loadMetaLogs();
    } catch (err) {
      triggerHaptic("error");
      const msg = sanitizeUserErrorMessage(
        err instanceof ApiError || err instanceof Error ? err.message : null,
        "Could not send server test event to Meta.",
      );
      setToast({ tone: "error", text: msg });
      setCapiTestResult({
        ok: false,
        status: "failed",
        httpStatus: err instanceof ApiError ? err.status : null,
        eventId: "",
        responseSummary: msg,
        error: msg,
      });
      void loadMetaLogs();
    } finally {
      setCapiTestBusy(false);
    }
  };

  const handleSectionSelect = (next: ConfigSection) => {
    triggerHaptic("light");
    setSection(next);
  };

  const updateRule = <K extends keyof SystemConfigBundle["rules"]>(
    key: K,
    value: SystemConfigBundle["rules"][K],
  ) => {
    setDraft((prev) => (prev ? { ...prev, rules: { ...prev.rules, [key]: value } } : prev));
  };

  const updateActivationFlow = <K extends keyof SystemConfigBundle["activationFlow"]>(
    key: K,
    value: SystemConfigBundle["activationFlow"][K],
  ) => {
    setDraft((prev) =>
      prev ? { ...prev, activationFlow: { ...prev.activationFlow, [key]: value } } : prev,
    );
  };

  const updateTier = <K extends keyof SystemConfigBundle["tiers"][TierId]>(
    tierId: TierId,
    key: K,
    value: SystemConfigBundle["tiers"][TierId][K],
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            tiers: {
              ...prev.tiers,
              [tierId]: { ...prev.tiers[tierId], [key]: value },
            },
          }
        : prev,
    );
  };

  const updateAction = <K extends keyof SystemConfigBundle["contributionActions"][ContributionActionType]>(
    actionId: ContributionActionType,
    key: K,
    value: SystemConfigBundle["contributionActions"][ContributionActionType][K],
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            contributionActions: {
              ...prev.contributionActions,
              [actionId]: { ...prev.contributionActions[actionId], [key]: value },
            },
          }
        : prev,
    );
  };

  const updateStoreItem = <K extends keyof SystemConfigBundle["creditStore"][CreditStoreItemType]>(
    itemId: CreditStoreItemType,
    key: K,
    value: SystemConfigBundle["creditStore"][CreditStoreItemType][K],
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            creditStore: {
              ...prev.creditStore,
              [itemId]: { ...prev.creditStore[itemId], [key]: value },
            },
          }
        : prev,
    );
  };

  return (
    <AdminLayout
      activeRoute="config"
      activeSection={section}
      onSectionChange={setSection}
      hasUnsavedChanges={isDirty}
      maxWidthClass="max-w-5xl"
    >
      {toast && (
        isDirty ? (
          <div className="no-print fixed left-4 right-4 bottom-[calc(160px+env(safe-area-inset-bottom,0px))] lg:bottom-[94px] lg:left-auto lg:right-8 lg:max-w-md z-50">
            <AlertBanner
              tone={toast.tone}
              onDismiss={() => setToast(null)}
              className="shadow-lg"
            >
              {toast.text}
            </AlertBanner>
          </div>
        ) : (
          <ToastBanner
            tone={toast.tone}
            message={toast.text}
            onDismiss={() => setToast(null)}
          />
        )
      )}

      {loading ? (
        <PageLoadingSkeleton message="Loading database config..." />
      ) : loadError || !draft ? (
        <ErrorRetryState message={loadError || "Could not load system config."} onRetry={() => void loadConfig()} />
      ) : (
        <div className="space-y-6">
          {/* Header & Live Snapshot */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-ink">
                Database Money Controls
              </p>
              <h1 className="font-display text-2xl sm:text-4xl font-semibold text-emerald-deep leading-tight break-words">
                System Configuration
              </h1>
              <p className="text-sm text-ink-muted num leading-relaxed break-words">
                All stakes, referral rewards, credits, and payout rules live in D1.
                {draft.updatedAt ? ` Last saved ${formatReadableDate(draft.updatedAt)}.` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isDirty && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDiscard}
                  className="btn-secondary btn-sm flex-1 sm:flex-none"
                >
                  <RotateCcw className="w-4 h-4" /> Discard
                </button>
              )}
              <button
                type="button"
                disabled={!isDirty || saving || Boolean(invalidSplitTier) || invalidMetaPixelId}
                onClick={() => void handleSave()}
                className="btn-primary btn-sm flex-1 sm:flex-none"
              >
                <Save className="w-4 h-4" />
                {saving ? "Saving..." : isDirty ? "Save Changes" : "All Saved"}
              </button>
            </div>
          </div>

          {/* Live Compact Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="card-surface p-3 sm:p-4 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted leading-snug">
                Starter Stake
              </div>
              <div className="font-display text-lg sm:text-xl font-bold text-emerald-deep num mt-0.5 break-words">
                {formatNgn(draft.tiers.starter.stakeNgn)}
              </div>
            </div>
            <div className="card-surface p-3 sm:p-4 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted leading-snug">
                Agent Stake
              </div>
              <div className="font-display text-lg sm:text-xl font-bold text-emerald-deep num mt-0.5 break-words">
                {formatNgn(draft.tiers.agent.stakeNgn)}
              </div>
            </div>
            <div className="card-surface p-3 sm:p-4 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted leading-snug">
                Elder Stake
              </div>
              <div className="font-display text-lg sm:text-xl font-bold text-gold-ink num mt-0.5 break-words">
                {formatNgn(draft.tiers.elder.stakeNgn)}
              </div>
            </div>
            <div className="card-surface p-3 sm:p-4 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted leading-snug">
                Min Payout
              </div>
              <div className="font-display text-lg sm:text-xl font-bold text-ink num mt-0.5 break-words">
                {formatNgn(draft.rules.minPayoutNgn)}
              </div>
            </div>
          </div>

          {/* Section Switcher — visible on ALL screen sizes since bottom nav switches admin routes */}
          <div
            role="tablist"
            aria-label="System configuration sections"
            className="grid grid-cols-2 sm:grid-cols-4 lg:inline-flex w-full lg:w-auto rounded-2xl bg-parchment border border-border-warm p-1 gap-1"
          >
            {SECTION_TABS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSectionSelect(item.id)}
                  className={`min-h-[44px] inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold leading-tight text-center transition-colors cursor-pointer ${
                    active
                      ? "bg-emerald-deep text-white shadow-xs"
                      : "text-ink-body hover:text-emerald-deep hover:bg-white/60"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </div>

          {invalidSplitTier && (
            <AlertBanner tone="error">
              <strong>{invalidSplitTier}</strong> stake flow split (Payout &amp; Stability Reserve % + Ops %) must add up to exactly
              100% before saving.
            </AlertBanner>
          )}

          {audioUrlMissing && (
            <AlertBanner tone="warning">
              The audio note step is turned ON, but the audio URL is empty. Add a valid audio path (for example{" "}
              <code className="font-mono">/audio/final-cta.ogg</code>) before saving.
            </AlertBanner>
          )}

          {invalidMetaPixelId && (
            <AlertBanner tone="error">
              Your Meta Pixel ID must contain 5 to 24 digits only (no spaces or letters).
            </AlertBanner>
          )}

          {/* SECTION 1: PROGRAM RULES */}
          {section === "rules" && (
            <div className="space-y-5 animate-step-in">
              <section className="card-surface p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">Payouts &amp; Limits</h2>
                <div className="grid sm:grid-cols-3 gap-4">
                  <NumberField
                    label="Minimum Withdrawal"
                    prefix="₦"
                    value={draft.rules.minPayoutNgn}
                    onChange={(v) => updateRule("minPayoutNgn", v)}
                    hint="Smallest Wednesday withdrawal allowed"
                  />
                  <NumberField
                    label="Manual Review Above"
                    prefix="₦"
                    value={draft.rules.manualReviewThresholdNgn}
                    onChange={(v) => updateRule("manualReviewThresholdNgn", v)}
                    hint="Amounts above this pause for operator check"
                  />
                  <NumberField
                    label="Elder Max Slots"
                    min={1}
                    value={draft.rules.elderMaxSlots}
                    onChange={(v) => updateRule("elderMaxSlots", v)}
                    hint="Caps total active Elder memberships"
                  />
                </div>
              </section>

              <section className="card-surface p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                  Growth Lock Settings
                </h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <NumberField
                    label="Growth Lock Duration"
                    min={1}
                    suffix="days"
                    value={draft.rules.growthLockDays}
                    onChange={(v) => updateRule("growthLockDays", v)}
                  />
                  <NumberField
                    label="Growth Lock Bonus"
                    suffix="%"
                    value={Math.round(draft.rules.growthLockBonusRate * 100)}
                    onChange={(v) => updateRule("growthLockBonusRate", Math.min(100, v) / 100)}
                    hint="Extra credits awarded when locking cash"
                  />
                  <NumberField
                    label="Minimum Growth Lock"
                    prefix="₦"
                    value={draft.rules.minGrowthLockNgn}
                    onChange={(v) => updateRule("minGrowthLockNgn", v)}
                  />
                </div>
              </section>

              <section className="card-surface p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                    Member Activation Flow
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Control the reading explainer, audio note gate, and single-price entry offer on the final activation and payment screen.
                  </p>
                </div>

                <div className="space-y-3">
                  <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer transition-colors active:bg-parchment/70 focus-within:border-emerald-deep">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink">Show Written Explainer Step</div>
                      <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        Walks members through how our circle works with a reading gate before final payment.
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                      <input
                        type="checkbox"
                        checked={draft.activationFlow.textEnabled}
                        onChange={(e) => updateActivationFlow("textEnabled", e.target.checked)}
                        className="h-5 w-5 accent-emerald-deep cursor-pointer"
                      />
                    </span>
                  </label>

                  <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer transition-colors active:bg-parchment/70 focus-within:border-emerald-deep">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink">Compact Explainer Mode</div>
                      <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        ON: 3 short points with a 9-second gate. OFF: full 3-section reader with 5s reveal &amp; 20s gate.
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                      <input
                        type="checkbox"
                        disabled={!draft.activationFlow.textEnabled}
                        checked={draft.activationFlow.compactTextEnabled}
                        onChange={(e) => updateActivationFlow("compactTextEnabled", e.target.checked)}
                        className="h-5 w-5 accent-emerald-deep cursor-pointer disabled:opacity-40"
                      />
                    </span>
                  </label>

                  <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer transition-colors active:bg-parchment/70 focus-within:border-emerald-deep">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink">Enable Audio Note Gate</div>
                      <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        Requires members to listen to at least 98% of the voice note before final payment. Turn ON once your audio file is uploaded.
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                      <input
                        type="checkbox"
                        checked={draft.activationFlow.audioEnabled}
                        onChange={(e) => updateActivationFlow("audioEnabled", e.target.checked)}
                        className="h-5 w-5 accent-emerald-deep cursor-pointer"
                      />
                    </span>
                  </label>

                  <label className="block space-y-1.5 pt-1 min-w-0">
                    <span className="block text-sm font-semibold text-ink">Explainer Audio URL</span>
                    <input
                      type="text"
                      value={draft.activationFlow.audioUrl}
                      onChange={(e) => updateActivationFlow("audioUrl", e.target.value)}
                      placeholder="/audio/final-cta.ogg"
                      className="input-field font-mono text-sm"
                    />
                    <span className="block text-xs text-ink-muted leading-relaxed break-words">
                      Built-in ultra-compressed voice note: <code className="font-mono">/audio/final-cta.ogg</code> (Opus + M4A fallback), or paste a hosted audio URL.
                    </span>
                  </label>

                  <div className="pt-3 border-t border-sand space-y-3">
                    <div>
                      <h3 className="text-sm font-bold text-ink">Entry Offer &amp; Discount Anchor</h3>
                      <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        Unpaid members see one single price on the final audio screen — no multi-tier selector. Agent &amp; Elder remain available inside the active dashboard as upgrades.
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <NumberField
                        label="Starter Anchor Price (Crossed-Out)"
                        prefix="₦"
                        min={0}
                        value={draft.activationFlow.anchorPriceNgn}
                        onChange={(v) => updateActivationFlow("anchorPriceNgn", v)}
                        hint="Shown crossed out above the entry price when higher than Starter's price. Set to 0 to hide the discount anchor."
                      />
                      <NumberField
                        label="Starter Entry Price (Final Charged)"
                        prefix="₦"
                        min={100}
                        value={draft.tiers.starter.stakeNgn}
                        onChange={(v) => updateTier("starter", "stakeNgn", v)}
                        hint="Live Korapay checkout price charged on the final audio screen. Syncs directly with the Starter tier."
                      />
                    </div>
                    <div className="rounded-xl bg-ivory border border-border-warm px-4 py-3 text-xs sm:text-sm text-ink-body num break-words">
                      {draft.activationFlow.anchorPriceNgn > draft.tiers.starter.stakeNgn ? (
                        <>
                          Live final-screen price:{" "}
                          <span className="line-through text-ink-muted font-semibold">
                            {formatNgn(draft.activationFlow.anchorPriceNgn)}
                          </span>{" "}
                          →{" "}
                          <strong className="text-emerald-deep">
                            {formatNgn(draft.tiers.starter.stakeNgn)}
                          </strong>{" "}
                          <span className="text-gold-ink font-semibold">
                            (Save {formatNgn(draft.activationFlow.anchorPriceNgn - draft.tiers.starter.stakeNgn)})
                          </span>
                        </>
                      ) : (
                        <>
                          Live final-screen price:{" "}
                          <strong className="text-emerald-deep">
                            {formatNgn(draft.tiers.starter.stakeNgn)}
                          </strong>{" "}
                          one-time (anchor discount hidden)
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* SECTION 2: MEMBERSHIP TIERS */}
          {section === "tiers" && (
            <div className="space-y-5 animate-step-in">
              {(["starter", "agent", "elder"] as TierId[]).map((tierId) => {
                const t = draft.tiers[tierId];
                const totalReward = t.referralInstantCashNgn;
                const cashRetained = t.stakeNgn - t.referralInstantCashNgn;
                const splitSum = t.stakeFlowReservePct + t.stakeFlowOpsPct;

                return (
                  <section
                    key={tierId}
                    className={`card-surface p-5 sm:p-6 space-y-5 border-t-4 ${TIER_ACCENT[tierId]}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-sand">
                      <div className="min-w-0">
                        <h2 className="font-display text-2xl font-semibold text-emerald-deep break-words">{t.name}</h2>
                        <p className="text-xs text-ink-muted leading-snug">{t.credential}</p>
                      </div>
                      <div className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2 text-xs num leading-relaxed break-words">
                        Referral total: <strong className="text-emerald-deep">{formatNgn(totalReward)}</strong> · Cash
                        retained:{" "}
                        <strong className={cashRetained >= 0 ? "text-emerald-deep" : "text-crimson"}>
                          {formatNgn(cashRetained)}
                        </strong>
                        {cashRetained < 0 && (
                          <span className="block text-crimson font-semibold mt-0.5">
                            Warning: referral reward exceeds capital stake.
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <NumberField
                        label="Capital Stake"
                        prefix="₦"
                        min={100}
                        value={t.stakeNgn}
                        onChange={(v) => updateTier(tierId, "stakeNgn", v)}
                        hint={
                          tierId === "starter"
                            ? draft.activationFlow.anchorPriceNgn > t.stakeNgn
                              ? `Also controls the live final-screen price (anchor: ${formatNgn(draft.activationFlow.anchorPriceNgn)}).`
                              : "Also controls the live entry price on the final activation screen."
                            : undefined
                        }
                      />
                      <NumberField
                        label="Referral Cash Reward (₦)"
                        prefix="₦"
                        value={t.referralInstantCashNgn}
                        onChange={(v) => updateTier(tierId, "referralInstantCashNgn", v)}
                      />
                      <NumberField
                        label="Team Drip Credits"
                        prefix="₦"
                        value={t.teamDripCreditsNgn}
                        onChange={(v) => updateTier(tierId, "teamDripCreditsNgn", v)}
                      />
                      <NumberField
                        label="Recovery Friends"
                        min={1}
                        value={t.recoveryReferrals}
                        onChange={(v) => updateTier(tierId, "recoveryReferrals", v)}
                      />
                      <NumberField
                        label="Daily Slots"
                        min={1}
                        value={t.dailySlots}
                        onChange={(v) => updateTier(tierId, "dailySlots", v)}
                      />
                      <NumberField
                        label="Growth Lock Min Friends"
                        value={t.growthLockMinReferrals}
                        onChange={(v) => updateTier(tierId, "growthLockMinReferrals", v)}
                      />
                    </div>

                    <div className="pt-3 border-t border-sand space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-ink">Transparent Stake Flow Split</span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold num px-2.5 py-0.5 rounded-full border shrink-0 ${
                            splitSum === 100
                              ? "bg-emerald-soft text-emerald-deep border-border-emerald"
                              : "bg-crimson-soft text-crimson border-crimson-border"
                          }`}
                        >
                          {splitSum === 100 && <Check className="w-3 h-3 stroke-[3]" />}
                          {splitSum}% / 100%
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <NumberField
                          label="Payout & Stability Reserve"
                          suffix="%"
                          value={t.stakeFlowReservePct}
                          onChange={(v) => updateTier(tierId, "stakeFlowReservePct", Math.min(100, v))}
                        />
                        <NumberField
                          label="Ops & Cards"
                          suffix="%"
                          value={t.stakeFlowOpsPct}
                          onChange={(v) => updateTier(tierId, "stakeFlowOpsPct", Math.min(100, v))}
                        />
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* SECTION 3: DAILY REWARDS & CREDIT STORE */}
          {section === "rewards" && (
            <div className="space-y-5 animate-step-in">
              <section className="card-surface p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">Daily Check-In Rewards</h2>
                <div className="space-y-4">
                  {(["checkin", "share", "refer_action"] as ContributionActionType[]).map((id) => {
                    const a = draft.contributionActions[id];
                    return (
                      <div
                        key={id}
                        className="rounded-xl bg-ivory border border-border-warm p-4 grid sm:grid-cols-3 gap-3 items-start"
                      >
                        <div className="sm:col-span-2 space-y-2 min-w-0">
                          <label className="block space-y-1 min-w-0">
                            <span className="text-xs font-bold uppercase text-ink-muted">Label</span>
                            <input
                              value={a.label}
                              onChange={(e) => updateAction(id, "label", e.target.value)}
                              className="input-field !min-h-[46px] font-semibold"
                            />
                          </label>
                          <label className="block space-y-1 min-w-0">
                            <span className="text-xs font-bold uppercase text-ink-muted">Short Description</span>
                            <input
                              value={a.description}
                              onChange={(e) => updateAction(id, "description", e.target.value)}
                              className="input-field !min-h-[46px] text-sm"
                            />
                          </label>
                        </div>
                        <NumberField
                          label="Credits Earned"
                          prefix="₦"
                          value={a.creditsNgn}
                          onChange={(v) => updateAction(id, "creditsNgn", v)}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="card-surface p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold text-emerald-deep">Credit Store Items</h2>
                <div className="space-y-4">
                  {(["slot_boost", "directory_boost"] as CreditStoreItemType[]).map((id) => {
                    const s = draft.creditStore[id];
                    return (
                      <div
                        key={id}
                        className="rounded-xl bg-ivory border border-border-warm p-4 grid sm:grid-cols-3 gap-3 items-start"
                      >
                        <div className="sm:col-span-2 space-y-2 min-w-0">
                          <label className="block space-y-1 min-w-0">
                            <span className="text-xs font-bold uppercase text-ink-muted">Item Name</span>
                            <input
                              value={s.name}
                              onChange={(e) => updateStoreItem(id, "name", e.target.value)}
                              className="input-field !min-h-[46px] font-semibold"
                            />
                          </label>
                          <label className="block space-y-1 min-w-0">
                            <span className="text-xs font-bold uppercase text-ink-muted">Effect Label</span>
                            <input
                              value={s.effectLabel}
                              onChange={(e) => updateStoreItem(id, "effectLabel", e.target.value)}
                              className="input-field !min-h-[46px] text-sm"
                            />
                          </label>
                        </div>
                        <NumberField
                          label="Cost (Credits)"
                          prefix="₦"
                          value={s.costCreditsNgn}
                          onChange={(v) => updateStoreItem(id, "costCreditsNgn", v)}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* SECTION 4: META ADS & TRACKING */}
          {section === "meta" && (
            <div className="space-y-5 animate-step-in">
              {/* Live Readiness Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="card-surface p-3.5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Browser Pixel</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ink">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        draft.metaTracking.pixelEnabled && sanitizeMetaPixelId(draft.metaTracking.pixelId)
                          ? "bg-emerald-deep"
                          : "bg-gold"
                      }`}
                    />
                    <span className="break-words leading-tight">
                      {!draft.metaTracking.pixelEnabled
                        ? "Paused"
                        : sanitizeMetaPixelId(draft.metaTracking.pixelId)
                          ? "Ready"
                          : "Needs ID"}
                    </span>
                  </div>
                </div>
                <div className="card-surface p-3.5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Chrome Breakout</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ink">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        draft.metaTracking.iabBreakoutEnabled ? "bg-emerald-deep" : "bg-sand"
                      }`}
                    />
                    <span>{draft.metaTracking.iabBreakoutEnabled ? "Active" : "Off"}</span>
                  </div>
                </div>
                <div className="card-surface p-3.5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Server CAPI</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ink">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        draft.metaTracking.capiEnabled &&
                        sanitizeMetaPixelId(draft.metaTracking.pixelId) &&
                        (metaAdmin?.hasCapiAccessToken || capiTokenDraft.trim().length > 0)
                          ? "bg-emerald-deep"
                          : "bg-gold"
                      }`}
                    />
                    <span className="break-words leading-tight">
                      {!draft.metaTracking.capiEnabled
                        ? "Off"
                        : metaAdmin?.hasCapiAccessToken || capiTokenDraft.trim().length > 0
                          ? "Ready"
                          : "Needs Token"}
                    </span>
                  </div>
                </div>
                <div className="card-surface p-3.5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">Domain Verify</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ink">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        sanitizeMetaDomainVerification(draft.metaTracking.domainVerification)
                          ? "bg-emerald-deep"
                          : "bg-sand"
                      }`}
                    />
                    <span>
                      {sanitizeMetaDomainVerification(draft.metaTracking.domainVerification)
                        ? "Added"
                        : "Optional"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Pixel & Domain Verification */}
              <section className="card-surface p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                      Meta Pixel &amp; Domain Setup
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Injected straight from the server before React loads so early visits and ad clicks are never missed.
                    </p>
                  </div>
                  <a
                    href="https://business.facebook.com/events_manager2"
                    target="_blank"
                    rel="noreferrer"
                    className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-deep hover:underline shrink-0"
                  >
                    Events Manager <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink">Enable Meta Browser Pixel</div>
                    <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Tracks PageView, ViewContent, Lead, CompleteRegistration, InitiateCheckout, and Purchase with beacon fallback on mobile.
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                    <input
                      type="checkbox"
                      checked={draft.metaTracking.pixelEnabled}
                      onChange={(e) => updateMetaTracking("pixelEnabled", e.target.checked)}
                      className="h-5 w-5 accent-emerald-deep cursor-pointer"
                    />
                  </span>
                </label>

                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5 min-w-0">
                    <span className="block text-sm font-semibold text-ink">Meta Pixel ID (Dataset ID)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={draft.metaTracking.pixelId}
                      onChange={(e) => updateMetaTracking("pixelId", e.target.value)}
                      placeholder="e.g. 123456789012345"
                      className="input-field num font-semibold"
                    />
                    <span className="block text-xs text-ink-muted leading-snug">
                      Paste the numeric Dataset / Pixel ID from Meta Events Manager.
                    </span>
                  </label>

                  <label className="block space-y-1.5 min-w-0">
                    <span className="block text-sm font-semibold text-ink">Domain Verification Code</span>
                    <input
                      type="text"
                      value={draft.metaTracking.domainVerification}
                      onChange={(e) => updateMetaTracking("domainVerification", e.target.value)}
                      placeholder="Token or full <meta> tag"
                      className="input-field font-mono text-sm"
                    />
                    <span className="block text-xs text-ink-muted leading-snug">
                      Paste either the token or the full facebook-domain-verification meta tag.
                    </span>
                  </label>
                </div>
              </section>

              {/* Android Meta WebView Breakout */}
              <section className="card-surface p-5 sm:p-6 space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                      Android Meta WebView Breakout
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Pulls Android Facebook &amp; Instagram ad visitors out of the restricted in-app browser into native Google Chrome while preserving fbclid, referral codes, and UTM parameters.
                    </p>
                  </div>
                </div>

                <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink">Open Android Ad Traffic in Chrome</div>
                    <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Prevents bank-app switching reloads and WebView drop-offs. Includes a 30-second loop guard, CAP tap-to-open bridge for Android 12–15, and a &ldquo;Stay in this browser&rdquo; option.
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                    <input
                      type="checkbox"
                      checked={draft.metaTracking.iabBreakoutEnabled}
                      onChange={(e) => updateMetaTracking("iabBreakoutEnabled", e.target.checked)}
                      className="h-5 w-5 accent-emerald-deep cursor-pointer"
                    />
                  </span>
                </label>
              </section>

              {/* Server-Side Conversions API (CAPI) */}
              <section className="card-surface p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                    Server-Side Conversions API (CAPI)
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                    Sends CompleteRegistration, InitiateCheckout, and verified Purchase events straight from Cloudflare Workers to Meta with SHA-256 hashed contact details and shared event IDs for exact deduplication.
                  </p>
                </div>

                <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink">Enable Server CAPI Delivery</div>
                    <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                      Runs safely in the background via waitUntil so signup and payment screens never slow down.
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center justify-center w-11 h-11 -mr-2 -my-1.5">
                    <input
                      type="checkbox"
                      checked={draft.metaTracking.capiEnabled}
                      onChange={(e) => updateMetaTracking("capiEnabled", e.target.checked)}
                      className="h-5 w-5 accent-emerald-deep cursor-pointer"
                    />
                  </span>
                </label>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-sm font-semibold text-ink" htmlFor="metaCapiToken">
                        CAPI Access Token
                      </label>
                      {metaAdmin?.hasCapiAccessToken && !clearCapiToken && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-soft border border-border-emerald px-2 py-0.5 text-[11px] font-bold text-emerald-deep">
                          Saved ({metaAdmin.capiTokenSource === "env" ? "env" : metaAdmin.capiAccessTokenMasked})
                        </span>
                      )}
                    </div>
                    <input
                      id="metaCapiToken"
                      type="password"
                      autoComplete="new-password"
                      value={capiTokenDraft}
                      onChange={(e) => {
                        setCapiTokenDraft(e.target.value);
                        if (clearCapiToken && e.target.value) setClearCapiToken(false);
                      }}
                      placeholder={
                        metaAdmin?.hasCapiAccessToken && !clearCapiToken
                          ? "Leave blank to keep saved token"
                          : "Paste token from Meta Events Manager"
                      }
                      className="input-field font-mono text-sm"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-ink-muted leading-snug">
                        Never exposed to browsers or public API responses.
                      </span>
                      {metaAdmin?.capiTokenSource === "db" && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearCapiToken((v) => !v);
                            setCapiTokenDraft("");
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-crimson hover:underline cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {clearCapiToken ? "Undo clear" : "Remove token"}
                        </button>
                      )}
                    </div>
                  </div>

                  <label className="block space-y-1.5 min-w-0">
                    <span className="block text-sm font-semibold text-ink">Test Event Code (optional)</span>
                    <input
                      type="text"
                      value={testEventCodeDraft}
                      onChange={(e) => setTestEventCodeDraft(e.target.value)}
                      placeholder="e.g. TEST12345"
                      className="input-field font-mono text-sm"
                    />
                    <span className="block text-xs text-ink-muted leading-snug">
                      Use temporarily while verifying in Events Manager &rarr; Test Events. Clear before live ads.
                    </span>
                  </label>
                </div>
              </section>

              {/* Testing & Delivery Logs */}
              <section className="card-surface p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-emerald-deep">
                      Test Events &amp; Server Logs
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Fire live verification events to confirm both Browser Pixel and Server CAPI delivery.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={metaLogsLoading}
                    onClick={() => void loadMetaLogs()}
                    className="btn-secondary btn-sm shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 ${metaLogsLoading ? "animate-spin" : ""}`} />
                    Refresh
                  </button>
                </div>

                {/* Browser Pixel test buttons */}
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                    Browser Pixel Tests
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PIXEL_TEST_EVENTS.map((ev) => (
                      <button
                        key={ev.name}
                        type="button"
                        onClick={() => handleTestBrowserPixel(ev.name)}
                        className="btn-secondary btn-sm text-xs"
                      >
                        Test {ev.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Server CAPI test sender */}
                <div className="rounded-xl bg-ivory border border-border-warm p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                    Server CAPI Test Event
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <select
                      value={capiTestEvent}
                      onChange={(e) => setCapiTestEvent(e.target.value as MetaEventName)}
                      className="input-field !min-h-[44px] sm:flex-1 text-sm font-semibold"
                    >
                      {PIXEL_TEST_EVENTS.map((ev) => (
                        <option key={ev.name} value={ev.name}>
                          {ev.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={capiTestBusy}
                      onClick={() => void handleSendCapiTest()}
                      className="btn-primary !min-h-[44px] shrink-0"
                    >
                      {capiTestBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      {capiTestBusy ? "Sending…" : "Send Server Test"}
                    </button>
                  </div>
                  {capiTestResult && (
                    <AlertBanner tone={capiTestResult.ok ? "success" : "error"}>
                      <span className="break-words">{capiTestResult.responseSummary}</span>
                    </AlertBanner>
                  )}
                </div>

                {/* Recent Delivery Feed */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                    Recent CAPI Deliveries ({metaLogs.length})
                  </div>
                  {metaLogs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border-warm bg-ivory/60 px-4 py-6 text-center text-sm text-ink-muted">
                      No server events logged yet. Save your Pixel ID &amp; token, then send a test event above.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {metaLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl border border-border-warm bg-ivory px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 font-bold uppercase text-[10px] border ${
                                  log.status === "sent"
                                    ? "bg-emerald-soft text-emerald-deep border-border-emerald"
                                    : log.status === "failed"
                                      ? "bg-crimson-soft text-crimson border-crimson/20"
                                      : "bg-gold-soft text-gold-ink border-border-gold"
                                }`}
                              >
                                {log.status}
                              </span>
                              <span className="font-bold text-ink">{log.event_name}</span>
                              {log.is_test === 1 && (
                                <span className="rounded-full bg-sand px-1.5 py-0.5 text-[10px] font-bold text-ink-body">
                                  TEST
                                </span>
                              )}
                              {log.value_ngn ? (
                                <span className="num font-semibold text-emerald-deep">
                                  {formatNgn(log.value_ngn)}
                                </span>
                              ) : null}
                            </div>
                            <div className="font-mono text-[11px] text-ink-muted break-all">
                              {log.event_id}
                              {log.http_status ? ` · HTTP ${log.http_status}` : ""}
                            </div>
                            {log.response_summary && (
                              <div className="text-[11px] text-ink-body break-words">
                                {log.response_summary}
                              </div>
                            )}
                          </div>
                          <div className="text-[11px] text-ink-muted shrink-0 num">
                            {formatReadableDate(log.created_at)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* Mobile Sticky Save Bar — floats neatly above the Admin Bottom Nav only when dirty */}
      {isDirty && draft && (
        <div className="fixed inset-x-3 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] lg:bottom-6 lg:left-auto lg:right-8 z-40">
          <div
            aria-live="polite"
            className="max-w-md ml-auto rounded-2xl bg-emerald-band text-white border border-white/15 shadow-2xl px-4 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 text-sm font-semibold leading-snug break-words">
              {invalidSplitTier ? (
                <span className="text-[#F6C8C8]">Fix {invalidSplitTier} split (100%)</span>
              ) : invalidMetaPixelId ? (
                <span className="text-[#F6C8C8]">Fix Meta Pixel ID (digits only)</span>
              ) : (
                <span>Unsaved changes</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={handleDiscard}
                className="min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={saving || Boolean(invalidSplitTier) || invalidMetaPixelId}
                onClick={() => void handleSave()}
                className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-bold bg-gold-cta hover:bg-gold-cta-hover disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
