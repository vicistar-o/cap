import React, { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, Lock, ShieldCheck, Wallet } from "lucide-react";
import { NIGERIAN_BANKS_FALLBACK, sortNigerianBanks, type NigerianBank } from "../../shared/banks";
import { formatCurrencyDelta } from "../../shared/format";
import { getLockStatusLabel, getPayoutStatusLabel } from "../../shared/labels";
import { formatReadableDate } from "../../shared/schedule";
import { PROGRAM_RULES, formatNgn } from "../../shared/tiers";
import type { WalletResponse } from "../../shared/types";
import { AlertBanner, ToastBanner } from "../components/ui/AlertBanner";
import { EmptyState, ErrorRetryState, PageLoadingSkeleton } from "../components/ui/AsyncState";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PageHeader, StatTile, StatusBadge, Tabs } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { ApiError, apiFetch } from "../lib/api";

type WalletTab = "withdraw" | "lock" | "history";
type HistoryTab = "payouts" | "cash" | "credits";

export function WalletPage() {
  const { refreshMember } = useAuth();
  const { config } = useSystemConfig();
  const [data, setData] = useState<WalletResponse | null>(null);
  const [banks, setBanks] = useState<NigerianBank[]>(NIGERIAN_BANKS_FALLBACK);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tab, setTab] = useState<WalletTab>("withdraw");
  const [historyTab, setHistoryTab] = useState<HistoryTab>("payouts");

  // Bank form (collapsed when already verified)
  const [editingBank, setEditingBank] = useState(false);
  const [bankCode, setBankCode] = useState("058");
  const [accountNumber, setAccountNumber] = useState("");

  // Forms & dialogs
  const [payoutAmount, setPayoutAmount] = useState("");
  const [lockAmount, setLockAmount] = useState("");
  const [confirmLock, setConfirmLock] = useState(false);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [w, b] = await Promise.all([
        apiFetch<WalletResponse>("/api/member/wallet"),
        apiFetch<{ banks: NigerianBank[] }>("/api/public/banks").catch(() => ({ banks: NIGERIAN_BANKS_FALLBACK })),
      ]);
      setData(w);
      setBanks(b.banks?.length ? sortNigerianBanks(b.banks) : NIGERIAN_BANKS_FALLBACK);
      if (w.member.bank_code) setBankCode(w.member.bank_code);
      if (w.member.account_number) setAccountNumber(w.member.account_number);
      setEditingBank(w.member.bank_verified !== 1);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load your money details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      apiFetch<WalletResponse>("/api/member/wallet"),
      apiFetch<{ banks: NigerianBank[] }>("/api/public/banks").catch(() => ({ banks: NIGERIAN_BANKS_FALLBACK })),
    ])
      .then(([w, b]) => {
        if (cancelled) return;
        setData(w);
        setBanks(b.banks?.length ? sortNigerianBanks(b.banks) : NIGERIAN_BANKS_FALLBACK);
        if (w.member.bank_code) setBankCode(w.member.bank_code);
        if (w.member.account_number) setAccountNumber(w.member.account_number);
        setEditingBank(w.member.bank_verified !== 1);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load your money details.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleResolveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; accountName: string }>("/api/member/bank/resolve", {
        body: { bankCode, accountNumber },
      });
      setToast({ tone: "success", text: `Bank account verified: ${res.accountName}` });
      setEditingBank(false);
      await load();
      await refreshMember();
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not verify bank account." });
    } finally {
      setBusy(false);
    }
  };

  const handlePayoutRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const amountNgn = Math.floor(Number(payoutAmount));
      const res = await apiFetch<{ ok: boolean; payout: { requiresManualReview: boolean; scheduledBatchDate: string } }>(
        "/api/member/payouts",
        { body: { amountNgn } },
      );
      setPayoutAmount("");
      setToast({
        tone: "success",
        text: res.payout.requiresManualReview
          ? `Withdrawal of ${formatNgn(amountNgn)} submitted for quick 24–48 hr review before Wednesday payday.`
          : `Withdrawal of ${formatNgn(amountNgn)} scheduled for Wednesday, ${formatReadableDate(res.payout.scheduledBatchDate)}.`,
      });
      await load();
      await refreshMember();
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not submit withdrawal." });
    } finally {
      setBusy(false);
    }
  };

  const executeGrowthLock = async () => {
    setBusy(true);
    try {
      const principalNgn = Math.floor(Number(lockAmount));
      const res = await apiFetch<{ ok: boolean; lock: { bonusCreditsNgn: number; unlocksAt: string } }>(
        "/api/member/growth-locks",
        { body: { principalNgn } },
      );
      setLockAmount("");
      setConfirmLock(false);
      setToast({
        tone: "success",
        text: `Growth Lock started! +${formatNgn(res.lock.bonusCreditsNgn)} credits added. Cash returns on ${formatReadableDate(res.lock.unlocksAt)}.`,
      });
      await load();
      await refreshMember();
    } catch (err) {
      setConfirmLock(false);
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not start Growth Lock." });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageLoadingSkeleton message="Loading your wallet..." />;
  if (loadError || !data) {
    return <ErrorRetryState message={loadError || "Could not load your wallet."} onRetry={() => void load()} />;
  }

  const { member } = data;
  const minPayoutNgn = config?.rules.minPayoutNgn ?? PROGRAM_RULES.MIN_PAYOUT_NGN;
  const reviewThresholdNgn = config?.rules.manualReviewThresholdNgn ?? PROGRAM_RULES.MANUAL_REVIEW_THRESHOLD_NGN;
  const minLockNgn = config?.rules.minGrowthLockNgn ?? PROGRAM_RULES.MIN_GROWTH_LOCK_NGN;
  const lockDays = config?.rules.growthLockDays ?? PROGRAM_RULES.GROWTH_LOCK_DAYS;
  const lockBonusRate = config?.rules.growthLockBonusRate ?? PROGRAM_RULES.GROWTH_LOCK_BONUS_RATE;
  const lockBonusPct = Math.round(lockBonusRate * 100);
  const quickPayoutAmounts = Array.from(new Set([minPayoutNgn, Math.max(minPayoutNgn * 2, 5000), Math.max(minPayoutNgn * 5, 10000)])).filter(
    (amt) => amt >= minPayoutNgn && amt <= member.cash_balance_ngn,
  );

  const parsedPayout = Number(payoutAmount || 0);
  const parsedLock = Number(lockAmount || 0);
  const lockBonusPreview = parsedLock >= minLockNgn ? Math.round(parsedLock * lockBonusRate) : 0;
  const willReview = parsedPayout > reviewThresholdNgn;
  const needsMoreForPayout = Math.max(0, minPayoutNgn - member.cash_balance_ngn);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-7">
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      <ConfirmDialog
        open={confirmLock}
        title={`Start ${lockDays}-Day Growth Lock?`}
        description={`You will set aside ${formatNgn(parsedLock)} for ${lockDays} days and receive +${formatNgn(lockBonusPreview)} bonus credits immediately. Your cash returns to your withdrawable balance after ${lockDays} days.`}
        confirmLabel={`Yes, Lock for ${lockDays} Days`}
        tone="gold"
        busy={busy}
        onConfirm={() => void executeGrowthLock()}
        onCancel={() => setConfirmLock(false)}
      />

      <PageHeader
        title="Money & Payouts"
        subtitle={`Wednesday payday · ${formatNgn(minPayoutNgn)} minimum · 24–48 hr check above ${formatNgn(reviewThresholdNgn)}.`}
      />

      <div className="grid sm:grid-cols-3 gap-4">
        <StatTile tone="emerald" label="Withdrawable Cash" value={formatNgn(member.cash_balance_ngn)} />
        <StatTile tone="gold" label="Credits Balance" value={formatNgn(member.credit_balance_ngn)} />
        <StatTile label={`Set Aside (${lockDays}-Day Lock)`} value={formatNgn(member.locked_cash_ngn)} />
      </div>

      <Tabs<WalletTab>
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "withdraw", label: "Withdraw" },
          { id: "lock", label: "Growth Lock" },
          { id: "history", label: "History" },
        ]}
      />

      {/* TAB 1: Withdraw & Bank Account */}
      {tab === "withdraw" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <section className="card-surface p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-deep">
                <Building2 className="w-5 h-5" />
                <h2 className="font-display text-2xl font-semibold">Your Bank Account</h2>
              </div>
              {member.bank_verified === 1 && !editingBank && (
                <button
                  type="button"
                  onClick={() => setEditingBank(true)}
                  className="text-sm font-semibold text-emerald-deep underline cursor-pointer"
                >
                  Change
                </button>
              )}
            </div>

            {member.bank_verified === 1 && !editingBank ? (
              <div className="rounded-xl bg-emerald-soft border border-border-emerald p-4 flex items-start gap-2.5 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-emerald-deep text-base">{member.account_name}</div>
                  <div className="text-ink-body num">{member.bank_name} · {member.account_number}</div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleResolveBank} className="space-y-3">
                <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className="input-field" aria-label="Select Nigerian bank">
                  {banks.map((b) => (
                    <option key={b.code} value={b.code}>{b.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder="10-digit bank account number"
                  className="input-field font-mono num"
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="btn-secondary flex-1">
                    {busy ? "Verifying..." : "Verify Bank Account"}
                  </button>
                  {member.bank_verified === 1 && (
                    <button type="button" onClick={() => setEditingBank(false)} className="btn-secondary btn-sm">
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>

          <section className="card-surface p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-deep">
              <Wallet className="w-5 h-5" />
              <h2 className="font-display text-2xl font-semibold">Request Withdrawal</h2>
            </div>
            <p className="text-sm text-ink-muted">
              Next payday: <strong>Wednesday, {formatReadableDate(data.nextWednesdayWat)}</strong>.
            </p>

            {member.bank_verified !== 1 ? (
              <AlertBanner tone="warning">Verify your bank account first to enable withdrawals.</AlertBanner>
            ) : needsMoreForPayout > 0 ? (
              <AlertBanner tone="info">
                You need <strong className="num">{formatNgn(needsMoreForPayout)}</strong> more in withdrawable cash to reach the{" "}
                <strong className="num">{formatNgn(minPayoutNgn)}</strong> minimum.
              </AlertBanner>
            ) : (
              <form onSubmit={handlePayoutRequest} className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {quickPayoutAmounts.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPayoutAmount(String(amt))}
                      className="px-3 py-1.5 rounded-lg border border-border-warm bg-ivory hover:bg-emerald-soft text-sm font-semibold num cursor-pointer"
                    >
                      {formatNgn(amt)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPayoutAmount(String(member.cash_balance_ngn))}
                    className="px-3 py-1.5 rounded-lg border border-border-emerald bg-emerald-soft text-emerald-deep text-sm font-semibold cursor-pointer"
                  >
                    All ({formatNgn(member.cash_balance_ngn)})
                  </button>
                </div>

                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-ink-muted">₦</span>
                  <input
                    type="number"
                    min={minPayoutNgn}
                    max={member.cash_balance_ngn}
                    required
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(e.target.value)}
                    placeholder={`Amount (min ${minPayoutNgn.toLocaleString("en-NG")})`}
                    className="input-field !pl-9 num"
                  />
                </div>
                {willReview && (
                  <AlertBanner tone="warning">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      Amounts above {formatNgn(reviewThresholdNgn)} are reviewed within 24–48 hours before Wednesday release.
                    </span>
                  </AlertBanner>
                )}
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy ? "Submitting..." : "Request Wednesday Payout"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Optional Growth Lock */}
      {tab === "lock" && (
        <div className="max-w-2xl">
          <section className="card-surface p-6 space-y-4 bg-paper-warm border-border-gold">
            <div className="flex items-center gap-2 text-gold-ink">
              <Lock className="w-5 h-5" />
              <h2 className="font-display text-2xl font-semibold">
                Optional {lockDays}-Day Lock (+{lockBonusPct}%)
              </h2>
            </div>
            <p className="text-sm text-ink-body">
              Always a choice, never required. <strong>{data.growthLockEligibility.reason}</strong>
            </p>
            <div className="space-y-3">
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-ink-muted">₦</span>
                <input
                  type="number"
                  min={minLockNgn}
                  disabled={!data.growthLockEligibility.eligible}
                  value={lockAmount}
                  onChange={(e) => setLockAmount(e.target.value)}
                  placeholder={`Amount to lock (min ${minLockNgn.toLocaleString("en-NG")})`}
                  className="input-field !pl-9 num"
                />
              </div>
              {lockBonusPreview > 0 && (
                <div className="text-sm font-semibold text-gold-ink num">
                  Instant bonus: +{formatNgn(lockBonusPreview)} credits right away
                </div>
              )}
              <button
                type="button"
                disabled={
                  busy ||
                  !data.growthLockEligibility.eligible ||
                  parsedLock < minLockNgn ||
                  parsedLock > member.cash_balance_ngn
                }
                onClick={() => setConfirmLock(true)}
                className="btn-gold w-full"
              >
                Continue to Lock
              </button>
            </div>
            {data.growthLocks.length > 0 && (
              <div className="pt-3 border-t border-border-gold/50 space-y-2">
                {data.growthLocks.map((gl) => (
                  <div key={gl.id} className="rounded-xl bg-paper border border-border-warm p-3 flex items-center justify-between gap-2 text-sm">
                    <span className="num">
                      <strong>{formatNgn(gl.principal_ngn)}</strong> → +{formatNgn(gl.bonus_credits_ngn)} credits
                    </span>
                    <StatusBadge status={getLockStatusLabel(gl.status, lockDays)} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: History — stacked mobile cards / desktop tables */}
      {tab === "history" && (
        <section className="card-surface overflow-hidden">
          <div className="p-4 border-b border-border-warm">
            <Tabs<HistoryTab>
              active={historyTab}
              onChange={setHistoryTab}
              tabs={[
                { id: "payouts", label: "Payouts", count: data.payouts.length },
                { id: "cash", label: "Cash History", count: data.cashLedger.length },
                { id: "credits", label: "Credits History", count: data.creditLedger.length },
              ]}
            />
          </div>

          {historyTab === "payouts" && (
            data.payouts.length === 0 ? (
              <EmptyState title="No payouts yet" description="Your Wednesday withdrawals will appear here." />
            ) : (
              <>
                <div className="md:hidden divide-y divide-sand">
                  {data.payouts.map((p) => (
                    <div key={p.id} className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-lg text-emerald-deep num">{formatNgn(p.amount_ngn)}</span>
                        <StatusBadge status={getPayoutStatusLabel(p.status)} />
                      </div>
                      <div className="text-sm text-ink-body num">{p.bank_name} · {p.account_number}</div>
                      <div className="text-xs text-ink-muted">Batch: {formatReadableDate(p.scheduled_batch_date)}</div>
                    </div>
                  ))}
                </div>
                <table className="hidden md:table w-full text-left text-sm">
                  <thead>
                    <tr className="bg-ivory text-ink-muted border-b border-border-warm">
                      <th className="py-3 px-6 font-semibold">Amount</th>
                      <th className="py-3 px-4 font-semibold">Bank Account</th>
                      <th className="py-3 px-4 font-semibold">Batch Date</th>
                      <th className="py-3 px-6 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sand">
                    {data.payouts.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3.5 px-6 font-bold text-emerald-deep num">{formatNgn(p.amount_ngn)}</td>
                        <td className="py-3.5 px-4 num">{p.bank_name} · {p.account_number}</td>
                        <td className="py-3.5 px-4">{formatReadableDate(p.scheduled_batch_date)}</td>
                        <td className="py-3.5 px-6"><StatusBadge status={getPayoutStatusLabel(p.status)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )
          )}

          {historyTab === "cash" && (
            data.cashLedger.length === 0 ? (
              <EmptyState title="No cash activity yet" description="Referral rewards and payouts will appear here." />
            ) : (
              <div className="divide-y divide-sand">
                {data.cashLedger.map((row) => (
                  <div key={row.id} className="p-4 sm:px-6 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-medium text-ink">{row.description}</div>
                      <div className="text-xs text-ink-muted mt-0.5">{formatReadableDate(row.created_at)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-bold num ${row.delta_ngn >= 0 ? "text-emerald-deep" : "text-crimson"}`}>
                        {formatCurrencyDelta(row.delta_ngn)}
                      </div>
                      <div className="text-xs text-ink-muted num">Bal: {formatNgn(row.balance_after_ngn)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {historyTab === "credits" && (
            data.creditLedger.length === 0 ? (
              <EmptyState
                title="No credits activity yet"
                description="Daily check-ins and team bonuses will appear here."
              />
            ) : (
              <div className="divide-y divide-sand">
                {data.creditLedger.map((row) => (
                  <div key={row.id} className="p-4 sm:px-6 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-medium text-ink">{row.description}</div>
                      <div className="text-xs text-ink-muted mt-0.5">{formatReadableDate(row.created_at)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-bold num ${row.delta_ngn >= 0 ? "text-gold-ink" : "text-crimson"}`}>
                        {formatCurrencyDelta(row.delta_ngn)}
                      </div>
                      <div className="text-xs text-ink-muted num">Bal: {formatNgn(row.balance_after_ngn)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
}
