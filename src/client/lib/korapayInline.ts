import { sanitizeUserErrorMessage } from "../../shared/errors";
import type { InlineCheckoutPayload } from "../../shared/types";

const KORAPAY_SCRIPT_URL = "https://korablobstorage.blob.core.windows.net/modal-bucket/korapay-collections.min.js";

interface KorapayModalOptions {
  key: string;
  reference: string;
  amount: number;
  currency: "NGN";
  customer: { name: string; email: string };
  notification_url?: string;
  narration?: string;
  channels?: string[];
  default_channel?: string;
  metadata?: Record<string, string>;
  onSuccess?: (data: { reference?: string; status?: string }) => void;
  onFailed?: (data: { reference?: string; message?: string }) => void;
  onClose?: () => void;
}

declare global {
  interface Window {
    Korapay?: {
      initialize: (options: KorapayModalOptions) => void;
    };
  }
}

let scriptPromise: Promise<void> | null = null;
const SCRIPT_LOAD_TIMEOUT_MS = 25000;

function loadKorapayScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Checkout is only available in the browser."));
  }
  if (window.Korapay?.initialize) {
    return Promise.resolve();
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer: { id: number | undefined } = { id: undefined };
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (timer.id !== undefined) window.clearTimeout(timer.id);
      if (err) {
        scriptPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };

    timer.id = window.setTimeout(() => {
      finish(new Error("Korapay checkout took too long to load. Please check your connection and try again."));
    }, SCRIPT_LOAD_TIMEOUT_MS);

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${KORAPAY_SCRIPT_URL}"]`);
    if (existing) {
      if (window.Korapay?.initialize) {
        finish();
        return;
      }
      existing.addEventListener(
        "load",
        () => {
          if (window.Korapay?.initialize) {
            finish();
          } else {
            existing.remove();
            finish(new Error("Korapay checkout loaded unexpectedly. Please refresh and try again."));
          }
        },
        { once: true },
      );
      existing.addEventListener(
        "error",
        () => {
          existing.remove();
          finish(new Error("Could not load Korapay checkout. Please check your internet connection and try again."));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = KORAPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.Korapay?.initialize) {
        finish();
      } else {
        script.remove();
        finish(new Error("Korapay checkout loaded unexpectedly. Please refresh and try again."));
      }
    };
    script.onerror = () => {
      script.remove();
      finish(new Error("Could not load Korapay checkout. Please check your internet connection and try again."));
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

/** Silently warm up Korapay's inline script so checkout opens immediately on tap */
export function preloadKorapayScript(): void {
  void loadKorapayScript().catch(() => {
    // Will retry with a visible message if the user actually launches checkout
  });
}

export async function openKorapayInlineCheckout(
  payload: InlineCheckoutPayload,
  callbacks: {
    onSuccess: (reference: string) => void;
    onFailed: (message?: string) => void;
    onClose?: () => void;
  },
): Promise<void> {
  await loadKorapayScript();
  if (!window.Korapay?.initialize) {
    throw new Error("Korapay checkout is not ready yet. Please try again.");
  }

  let succeeded = false;

  window.Korapay.initialize({
    key: payload.publicKey,
    reference: payload.reference,
    amount: payload.amountNgn,
    currency: payload.currency,
    customer: {
      name: payload.customerName,
      email: payload.customerEmail,
    },
    narration: payload.narration,
    notification_url: payload.notificationUrl,
    channels: ["bank_transfer", "card", "pay_with_bank"],
    default_channel: "bank_transfer",
    metadata: payload.metadata,
    onSuccess: (data) => {
      if (succeeded) return;
      succeeded = true;
      callbacks.onSuccess(data?.reference || payload.reference);
    },
    onFailed: (data) => {
      callbacks.onFailed(
        sanitizeUserErrorMessage(data?.message, "Payment was not completed. Please try again."),
      );
    },
    onClose: () => {
      if (succeeded) return;
      callbacks.onClose?.();
    },
  });
}
