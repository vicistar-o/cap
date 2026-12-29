import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Layers, RotateCcw, Save, SlidersHorizontal, Sparkles } from "lucide-react";
import { sanitizeUserErrorMessage } from "../../../shared/errors";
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

  const loadConfig = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiFetch<SystemConfigBundle>("/api/operator/config");
      setSaved(data);
      setDraft(structuredClone(data));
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

  const isDirty = useMemo(() => {
    if (!saved || !draft) return false;
    return JSON.stringify({ ...saved, updatedAt: null }) !== JSON.stringify({ ...draft, updatedAt: null });
  }, [saved, draft]);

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

  const audioUrlMissing = Boolean(
    draft?.activationFlow.audioEnabled && !draft.activationFlow.audioUrl.trim(),
  );

  const handleSave = async () => {
    if (!draft || invalidSplitTier) return;
    setSaving(true);
    triggerHaptic("medium");
    try {
      const sanitizedTiers = {
        starter: { ...draft.tiers.starter, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
        agent: { ...draft.tiers.agent, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
        elder: { ...draft.tiers.elder, referralActivityCreditsNgn: 0, stakeFlowDrawPct: 0 },
      };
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
        },
      });
      setSaved(res.config);
      setDraft(structuredClone(res.config));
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
                disabled={!isDirty || saving || Boolean(invalidSplitTier)}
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
            className="grid grid-cols-3 lg:inline-flex w-full lg:w-auto rounded-2xl bg-parchment border border-border-warm p-1 gap-1"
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
                    Control the reading explainer and audio note step shown before members pick their level.
                  </p>
                </div>

                <div className="space-y-3">
                  <label className="flex items-start justify-between gap-4 rounded-xl bg-ivory border border-border-warm p-4 min-h-[56px] cursor-pointer transition-colors active:bg-parchment/70 focus-within:border-emerald-deep">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink">Show Written Explainer Step</div>
                      <div className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        Walks members through how our circle works with a reading gate before level choice.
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
                        Requires members to listen to at least 98% of the voice note before choosing their level. Turn ON once your audio file is uploaded.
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
                disabled={saving || Boolean(invalidSplitTier)}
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
