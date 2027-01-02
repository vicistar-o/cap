import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { TIERS, formatNgn, type TierId } from "../../shared/tiers";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { apiFetch } from "../lib/api";
import { clearPendingPaymentRef } from "../lib/historyGuard";
import { trackMetaPurchase } from "../lib/metaPixel";
import { trackTelemetryEvent } from "../lib/telemetry";

interface VerifyResult {
  status: "success" | "pending" | "failed" | "needs_reconciliation";
  purpose?: "initial_stake" | "tier_upgrade";
  targetTier?: TierId;
  amountNgn?: number;
  message?: string;
}

const MAX_AUTO_POLLS = 15;

export function PaymentVerifyPage() {
  const [searchParams] = useSearchParams();
  const reference = searchParams.get("reference") || "";
  const { member, refreshMember } = useAuth();
  const { config } = useSystemConfig();
  const isStillPending = !member || member.status === "pending_payment";
  const returnToFinalHref = isStillPending ? "/dashboard?step=final_commitment" : "/dashboard";
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [pollState, setPollState] = useState<{ reference: string; count: number }>({
    reference,
    count: 0,
  });
  const pollCount = pollState.reference === reference ? pollState.count : 0;
  const timerRef = useRef<number | null>(null);
  const lastTrackedStatusRef = useRef<string | null>(null);

  useEffect(() => {
    lastTrackedStatusRef.current = null;
    trackTelemetryEvent("viewed_payment_verify_page", "payment", {
      stepName: "payment_verify",
      direction: "forward",
      metadata: { reference },
    });
  }, [reference]);

  const recordVerifyOutcome = useCallback(
    (res: VerifyResult, currentPoll: number) => {
      const sig = `${reference}:${res.status}`;
      if (lastTrackedStatusRef.current === sig && res.status === "pending") return;
      lastTrackedStatusRef.current = sig;
      trackTelemetryEvent("payment_verify_result", res.status === "success" ? "conversion" : "payment", {
        stepName: "payment_verify",
        immediate: res.status === "success" || res.status === "failed",
        metadata: {
          reference,
          payment_status: res.status,
          purpose: res.purpose ?? null,
          target_tier: res.targetTier ?? null,
          amount_ngn: res.amountNgn ?? null,
          poll_count: currentPoll,
        },
      });
      if (res.status === "success") {
        clearPendingPaymentRef(member?.id);
        trackMetaPurchase({
          reference,
          memberId: member?.id,
          purpose: res.purpose,
          value: res.amountNgn ?? 0,
          tierId: res.targetTier,
          tierName: res.targetTier ? config?.tiers[res.targetTier]?.name ?? TIERS[res.targetTier].name : undefined,
          member,
        });
      }
    },
    [reference, member, config],
  );

  const check = useCallback(async (isAutoPoll = false) => {
    if (!reference) {
      setResult({ status: "failed", message: "Missing payment reference." });
      setLoading(false);
      return;
    }
    if (!isAutoPoll) setLoading(true);
    try {
      const res = await apiFetch<VerifyResult>(`/api/payments/verify/${encodeURIComponent(reference)}`);
      setResult(res);
      recordVerifyOutcome(res, pollCount);
      if (res.status === "success") {
        await refreshMember();
      }
    } catch (err) {
      setResult({
        status: "pending",
        message: err instanceof Error ? err.message : "Still confirming your payment.",
      });
    } finally {
      setLoading(false);
    }
  }, [reference, refreshMember, recordVerifyOutcome, pollCount]);

  useEffect(() => {
    let cancelled = false;
    if (!reference) {
      Promise.resolve().then(() => {
        if (!cancelled) {
          setResult({ status: "failed", message: "Missing payment reference." });
          setLoading(false);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    void apiFetch<VerifyResult>(`/api/payments/verify/${encodeURIComponent(reference)}`)
      .then(async (res) => {
        if (cancelled) return;
        setResult(res);
        recordVerifyOutcome(res, 0);
        if (res.status === "success") {
          await refreshMember();
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setResult({
            status: "pending",
            message: err instanceof Error ? err.message : "Still confirming your payment.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reference, refreshMember, recordVerifyOutcome]);

  useEffect(() => {
    if (result?.status !== "pending" || pollCount >= MAX_AUTO_POLLS) return;
    timerRef.current = window.setTimeout(() => {
      setPollState((prev) => ({
        reference,
        count: prev.reference === reference ? prev.count + 1 : 1,
      }));
      void check(true);
    }, 4000);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [result, pollCount, reference, check]);

  return (
    <div className="max-w-xl mx-auto px-4 py-14">
      <div className="card-surface p-7 sm:p-9 text-center space-y-5">
        {loading ? (
          <>
            <Clock className="w-12 h-12 text-gold mx-auto animate-pulse" />
            <h1 className="font-display text-3xl font-semibold text-emerald-deep">Confirming Your Payment...</h1>
            <p className="text-sm text-ink-muted font-mono break-all">{reference}</p>
          </>
        ) : result?.status === "success" ? (
          <>
            <CheckCircle2 className="w-14 h-14 text-emerald-deep mx-auto" />
            <h1 className="font-display text-3xl font-semibold text-emerald-deep">
              {result.purpose === "tier_upgrade" ? "Upgrade Complete!" : "Welcome to the Circle!"}
            </h1>
            <p className="text-base sm:text-lg text-ink-body num">
              Payment of <strong>{formatNgn(result.amountNgn ?? 0)}</strong> confirmed. You are now an active{" "}
              <strong>
                {result.targetTier ? config?.tiers[result.targetTier].name ?? TIERS[result.targetTier].name : "Agent"}
              </strong>
              .
            </p>
            {member && (
              <div className="rounded-xl bg-ivory border border-border-warm p-4 text-sm grid grid-cols-2 gap-3 text-left">
                <div>
                  <div className="text-ink-muted">Agent ID</div>
                  <div className="font-mono font-semibold text-ink">{member.member_code}</div>
                </div>
                <div>
                  <div className="text-ink-muted">Your Referral Code</div>
                  <div className="font-mono font-bold text-emerald-deep">{member.referral_code}</div>
                </div>
              </div>
            )}
            <div className="flex flex-col sm:flex-row justify-center gap-3 pt-1">
              <Link
                to="/dashboard"
                replace
                onClick={() =>
                  trackTelemetryEvent("clicked_payment_verify_go_dashboard", "navigation", {
                    stepName: "payment_verify",
                    metadata: { reference, payment_status: "success" },
                  })
                }
                className="btn-primary"
              >
                Do My First Check-In
              </Link>
              <Link
                to="/card"
                replace
                onClick={() =>
                  trackTelemetryEvent("clicked_payment_verify_view_card", "navigation", {
                    stepName: "payment_verify",
                    metadata: { reference, payment_status: "success" },
                  })
                }
                className="btn-secondary"
              >
                View My Agent Card
              </Link>
            </div>
          </>
        ) : result?.status === "needs_reconciliation" ? (
          <>
            <Clock className="w-14 h-14 text-gold mx-auto" />
            <h1 className="font-display text-3xl font-semibold text-gold-ink">Review Needed</h1>
            <p className="text-base text-ink-body">{result.message}</p>
            <div className="pt-1">
              <Link to={returnToFinalHref} replace className="btn-primary">
                {isStillPending ? "Back to Final Step" : "Go to Dashboard"}
              </Link>
            </div>
          </>
        ) : result?.status === "failed" ? (
          <>
            <XCircle className="w-14 h-14 text-crimson mx-auto" />
            <h1 className="font-display text-3xl font-semibold text-crimson">Payment Not Completed</h1>
            <p className="text-base text-ink-muted">{result.message || "The transaction could not be completed."}</p>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              <Link
                to={returnToFinalHref}
                replace
                onClick={() =>
                  trackTelemetryEvent("clicked_payment_verify_return_final_step", "navigation", {
                    stepName: "payment_verify",
                    metadata: { reference, payment_status: "failed" },
                  })
                }
                className="btn-primary"
              >
                {isStillPending ? "Try Payment Again" : "Return to Dashboard"}
              </Link>
            </div>
          </>
        ) : (
          <>
            <Clock className="w-14 h-14 text-gold mx-auto animate-pulse" />
            <h1 className="font-display text-3xl font-semibold text-gold-ink">Confirmation Pending</h1>
            <p className="text-base text-ink-muted">
              {result?.message || "Your bank transfer is still confirming. Banks sometimes take a couple of minutes."}
            </p>
            <div className="flex flex-col sm:flex-row justify-center gap-3 pt-1">
              <button
                onClick={() => {
                  trackTelemetryEvent("clicked_payment_verify_retry", "payment", {
                    stepName: "payment_verify",
                    metadata: { reference, poll_count: pollCount },
                  });
                  setPollState({ reference, count: 0 });
                  void check(false);
                }}
                className="btn-primary"
              >
                Check Again Now
              </button>
              <Link
                to={returnToFinalHref}
                replace
                onClick={() =>
                  trackTelemetryEvent("clicked_payment_verify_return_final_step", "navigation", {
                    stepName: "payment_verify",
                    metadata: { reference, payment_status: "pending", target: returnToFinalHref },
                  })
                }
                className="btn-secondary"
              >
                {isStillPending ? "Back to Payment Step" : "Go to Dashboard"}
              </Link>
            </div>
            {pollCount >= MAX_AUTO_POLLS && (
              <p className="text-sm text-ink-muted pt-2">
                Still waiting? Reference: <span className="font-mono font-semibold text-ink">{reference}</span>. You can check again anytime or return to try payment again.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
