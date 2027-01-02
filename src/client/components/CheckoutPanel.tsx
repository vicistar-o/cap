import { useEffect, useRef, useState } from "react";
import { CreditCard, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { TIERS, formatNgn, type TierId } from "../../shared/tiers";
import type { InlineCheckoutPayload } from "../../shared/types";
import { useSystemConfig } from "../context/ConfigContext";
import {
  createFlowHistoryLadder,
  isKorapayOverlayOpen,
  registerCapturePopHandler,
  type FlowHistoryLadder,
} from "../lib/historyGuard";
import { openKorapayInlineCheckout } from "../lib/korapayInline";
import { trackMetaInitiateCheckout } from "../lib/metaPixel";
import { flushTelemetry, trackTelemetryEvent } from "../lib/telemetry";
import { AlertBanner } from "./ui/AlertBanner";

export interface CheckoutPanelData {
  reference: string;
  targetTier: TierId;
  amountNgn: number;
  checkoutUrl: string | null;
  inlineCheckout?: InlineCheckoutPayload | null;
  warning: string | null;
}

export function CheckoutPanel({
  payment,
  busy = false,
  title = "Complete Your Capital Stake",
  onRetry,
}: {
  payment: CheckoutPanelData;
  busy?: boolean;
  title?: string;
  onRetry?: () => void;
}) {
  const navigate = useNavigate();
  const { config } = useSystemConfig();
  const tierName = config?.tiers[payment.targetTier].name ?? TIERS[payment.targetTier].name;
  const [openingModal, setOpeningModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const openingModalRef = useRef(openingModal);
  const korapayLadderRef = useRef<FlowHistoryLadder | null>(null);

  useEffect(() => {
    openingModalRef.current = openingModal;
  }, [openingModal]);

  // #4: Reset openingModal on bfcache restore if Korapay overlay is not mounted
  useEffect(() => {
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted && !isKorapayOverlayOpen()) {
        openingModalRef.current = false;
        setOpeningModal(false);
        const ladder = korapayLadderRef.current;
        if (ladder) {
          korapayLadderRef.current = null;
          void ladder.unwindToBase();
        }
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  useEffect(() => {
    if (!openingModal) return;
    const openedAtPath = window.location.pathname;
    let ladder = korapayLadderRef.current;
    if (!ladder) {
      ladder = createFlowHistoryLadder("capCheckoutKorapay");
      ladder.seed(1);
      korapayLadderRef.current = ladder;
    }

    const unregister = registerCapturePopHandler(() => {
      if (openingModalRef.current || isKorapayOverlayOpen()) {
        trackTelemetryEvent("hardware_back_blocked_korapay", "navigation", {
          stepName: "checkout",
          direction: "back",
          metadata: { reference: payment.reference },
        });
        ladder.rearmCurrent("korapay_active");
        return true;
      }
      return false;
    }, 120);

    return () => {
      unregister();
      if (korapayLadderRef.current === ladder) {
        korapayLadderRef.current = null;
        if (window.location.pathname === openedAtPath && ladder.getDepth() > 0) {
          void ladder.unwindToBase();
        } else {
          ladder.destroy();
        }
      }
    };
  }, [openingModal, payment.reference]);

  useEffect(() => {
    trackTelemetryEvent("viewed_checkout_panel", "payment", {
      stepName: "checkout",
      metadata: {
        reference: payment.reference,
        target_tier: payment.targetTier,
        amount_ngn: payment.amountNgn,
        has_inline: Boolean(payment.inlineCheckout),
        has_hosted: Boolean(payment.checkoutUrl),
      },
    });
  }, [payment.reference, payment.targetTier, payment.amountNgn, payment.inlineCheckout, payment.checkoutUrl]);

  const handleOpenInline = async () => {
    if (!payment.inlineCheckout) return;
    setModalError(null);
    // #5: Seed gesture-backed history guard synchronously inside click handler before any await
    if (!korapayLadderRef.current) {
      const ladder = createFlowHistoryLadder("capCheckoutKorapay");
      ladder.seed(1);
      korapayLadderRef.current = ladder;
    }
    openingModalRef.current = true;
    setOpeningModal(true);
    trackMetaInitiateCheckout({
      reference: payment.reference,
      value: payment.amountNgn,
      tierId: payment.targetTier,
      tierName,
    });
    trackTelemetryEvent("clicked_pay_korapay_inline", "payment", {
      stepName: "checkout",
      immediate: true,
      metadata: {
        reference: payment.reference,
        target_tier: payment.targetTier,
        amount_ngn: payment.amountNgn,
      },
    });
    try {
      await openKorapayInlineCheckout(payment.inlineCheckout, {
        onSuccess: (ref) => {
          trackTelemetryEvent("korapay_inline_completed", "conversion", {
            stepName: "checkout",
            direction: "forward",
            immediate: true,
            metadata: {
              reference: ref,
              target_tier: payment.targetTier,
              amount_ngn: payment.amountNgn,
              payment_status: "inline_success",
            },
          });
          openingModalRef.current = false;
          setOpeningModal(false);
          const ladder = korapayLadderRef.current;
          korapayLadderRef.current = null;
          void (ladder ? ladder.unwindToBase() : Promise.resolve()).then(() => {
            navigate(`/payment/verify?reference=${encodeURIComponent(ref)}`);
          });
        },
        onFailed: (msg) => {
          trackTelemetryEvent("korapay_inline_failed", "payment", {
            stepName: "checkout",
            immediate: true,
            metadata: {
              reference: payment.reference,
              target_tier: payment.targetTier,
              amount_ngn: payment.amountNgn,
              payment_status: "failed",
              error_message: (msg || "").slice(0, 140),
            },
          });
          setOpeningModal(false);
          setModalError(msg || "Payment was not completed. Please try again.");
        },
        onClose: () => {
          trackTelemetryEvent("korapay_inline_closed", "payment", {
            stepName: "checkout",
            metadata: {
              reference: payment.reference,
              target_tier: payment.targetTier,
              amount_ngn: payment.amountNgn,
            },
          });
          setOpeningModal(false);
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not open Korapay checkout.";
      trackTelemetryEvent("korapay_inline_error", "error", {
        stepName: "checkout",
        metadata: {
          reference: payment.reference,
          target_tier: payment.targetTier,
          error_message: msg.slice(0, 140),
        },
      });
      setOpeningModal(false);
      setModalError(msg);
    }
  };

  return (
    <div className="card-surface p-6 sm:p-8 space-y-5">
      <div className="flex items-start gap-3 text-emerald-deep">
        <ShieldCheck className="w-8 h-8 shrink-0 mt-0.5" />
        <div>
          <h2 className="font-display text-2xl font-semibold">{title}</h2>
          <p className="text-sm text-ink-muted">
            Reference: <span className="font-mono font-semibold text-ink">{payment.reference}</span>
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-parchment/70 border border-border-warm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-ink-muted">Selected Level</div>
          <div className="font-display text-2xl font-bold text-ink">{tierName}</div>
        </div>
        <div className="sm:text-right">
          <div className="text-sm font-medium text-ink-muted">One-time capital stake</div>
          <div className="font-display text-3xl font-bold text-emerald-deep num">{formatNgn(payment.amountNgn)}</div>
        </div>
      </div>

      <div className="rounded-xl bg-emerald-soft/70 border border-border-emerald p-4 text-sm text-ink-body">
        Pay safely with <strong>Bank Transfer</strong> (instant virtual account), <strong>Debit Card</strong>, or{" "}
        <strong>Pay with Bank</strong> via Korapay. Your seat activates immediately so you are ready for Wednesday
        collections.
      </div>

      {modalError && <AlertBanner tone="error">{modalError}</AlertBanner>}

      {payment.warning && (
        <AlertBanner tone="warning">
          <div className="space-y-2">
            <div>
              <strong>Korapay notice:</strong> {payment.warning}
            </div>
            {onRetry && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  trackTelemetryEvent("clicked_retry_checkout_link", "payment", {
                    stepName: "checkout",
                    metadata: { reference: payment.reference, target_tier: payment.targetTier },
                  });
                  onRetry();
                }}
                className="inline-flex items-center gap-1.5 font-semibold underline cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Retry Checkout Link
              </button>
            )}
          </div>
        </AlertBanner>
      )}

      <div className="space-y-3">
        {payment.inlineCheckout ? (
          <button
            type="button"
            disabled={busy || openingModal}
            onClick={() => void handleOpenInline()}
            className="btn-primary w-full btn-lg"
          >
            <CreditCard className="w-5 h-5" />
            {openingModal ? "Opening Secure Checkout..." : "Pay With Korapay (Transfer / Card)"}
          </button>
        ) : payment.checkoutUrl ? (
          <a
            href={payment.checkoutUrl}
            onClick={() => {
              trackMetaInitiateCheckout({
                reference: payment.reference,
                value: payment.amountNgn,
                tierId: payment.targetTier,
                tierName,
              });
              trackTelemetryEvent("clicked_pay_korapay_hosted", "payment", {
                stepName: "checkout",
                immediate: true,
                metadata: {
                  reference: payment.reference,
                  target_tier: payment.targetTier,
                  amount_ngn: payment.amountNgn,
                },
              });
              void flushTelemetry(true);
            }}
            className="btn-primary w-full btn-lg"
          >
            Pay With Korapay (Transfer / Card)
            <ExternalLink className="w-5 h-5" />
          </a>
        ) : null}

        {payment.inlineCheckout && payment.checkoutUrl && (
          <a
            href={payment.checkoutUrl}
            onClick={() => {
              trackMetaInitiateCheckout({
                reference: payment.reference,
                value: payment.amountNgn,
                tierId: payment.targetTier,
                tierName,
              });
              trackTelemetryEvent("clicked_pay_korapay_hosted", "payment", {
                stepName: "checkout",
                immediate: true,
                metadata: {
                  reference: payment.reference,
                  target_tier: payment.targetTier,
                  amount_ngn: payment.amountNgn,
                },
              });
              void flushTelemetry(true);
            }}
            className="btn-secondary w-full text-sm"
          >
            Open Hosted Checkout Page Instead
            <ExternalLink className="w-4 h-4" />
          </a>
        )}

        <Link
          to={`/payment/verify?reference=${encodeURIComponent(payment.reference)}`}
          onClick={() => {
            trackTelemetryEvent("clicked_i_have_paid_verify", "payment", {
              stepName: "checkout",
              direction: "forward",
              immediate: true,
              metadata: {
                reference: payment.reference,
                target_tier: payment.targetTier,
                amount_ngn: payment.amountNgn,
              },
            });
          }}
          className="btn-secondary w-full"
        >
          I Have Paid — Verify My Payment
        </Link>
      </div>
    </div>
  );
}
