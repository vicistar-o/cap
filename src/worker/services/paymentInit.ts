import { sanitizeUserErrorMessage } from "../../shared/errors";
import type { TierId } from "../../shared/tiers";
import type { InlineCheckoutPayload, MemberMe } from "../../shared/types";
import { getSystemConfig } from "../lib/config";
import { generateSecureToken } from "../lib/crypto";
import { getPublicBaseUrl, logInfo } from "../lib/env";
import { KorapayClient } from "../lib/korapay";

export interface PaymentInitResponse {
  reference: string;
  purpose: "initial_stake" | "tier_upgrade";
  fromTier: TierId | null;
  targetTier: TierId;
  amountNgn: number;
  checkoutUrl: string | null;
  inlineCheckout: InlineCheckoutPayload | null;
  warning: string | null;
}

/** Shared Korapay stake/upgrade payment initialization service (replaces 3x duplication) */
export async function initializeMemberPayment(params: {
  env: Env;
  requestUrl: string;
  member: Pick<MemberMe, "id" | "full_name" | "email" | "phone_e164">;
  purpose: "initial_stake" | "tier_upgrade";
  fromTier: TierId | null;
  targetTier: TierId;
  amountNgn: number;
}): Promise<PaymentInitResponse> {
  const { env, requestUrl, member, purpose, fromTier, targetTier, amountNgn } = params;
  const prefix = purpose === "tier_upgrade" ? "CAP-UPG" : "CAP-STK";
  const paymentRef = `${prefix}-${generateSecureToken(6).toUpperCase()}`;
  const baseUrl = getPublicBaseUrl(env, requestUrl);
  const redirectUrl = `${baseUrl}/payment/verify?reference=${encodeURIComponent(paymentRef)}`;
  const notificationUrl = `${baseUrl}/api/webhooks/korapay`;
  const korapay = new KorapayClient(env);

  let checkoutUrl: string | null = null;
  let warning: string | null = null;

  const cfg = await getSystemConfig(env.DB);
  const narration =
    purpose === "tier_upgrade" && fromTier
      ? `CAP Upgrade: ${cfg.tiers[fromTier].name} to ${cfg.tiers[targetTier].name}`
      : `CAP ${cfg.tiers[targetTier].name} Membership Capital Stake`;

  const customerEmail = member.email || `${member.phone_e164.replace("+", "")}@cap-circle.ng`;
  const metadata: Record<string, string> = {
    member_id: member.id,
    purpose,
    ...(fromTier ? { from_tier: fromTier } : {}),
    target_tier: targetTier,
  };

  const inlineCheckout: InlineCheckoutPayload | null = korapay.hasPublicKey()
    ? {
        publicKey: korapay.getPublicKey(),
        reference: paymentRef,
        amountNgn,
        currency: "NGN",
        customerName: member.full_name,
        customerEmail,
        narration,
        notificationUrl,
        metadata,
      }
    : null;

  if (korapay.hasSecretKey()) {
    try {
      const koraRes = await korapay.initializeCharge({
        amountNgn,
        reference: paymentRef,
        narration,
        redirectUrl,
        notificationUrl,
        customer: {
          name: member.full_name,
          email: customerEmail,
        },
        metadata,
      });
      checkoutUrl = koraRes.checkoutUrl;
    } catch (err) {
      const rawReason = err instanceof Error ? err.message : "Could not initialize Korapay checkout right now.";
      logInfo("korapay_server_init_skipped", {
        reference: paymentRef,
        inlineFallbackReady: Boolean(inlineCheckout),
        reason: rawReason,
      });
      if (!inlineCheckout) {
        warning = sanitizeUserErrorMessage(
          rawReason,
          "Could not start checkout right now. Please try again in a moment.",
        );
      }
    }
  } else if (!inlineCheckout) {
    warning = "Payment checkout is temporarily unavailable. Please try again shortly.";
  }

  await env.DB.prepare(
    `INSERT INTO payment_transactions (
       id, member_id, reference, purpose, from_tier, target_tier, amount_ngn,
       status, korapay_checkout_url, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'initialized', ?, ?)`,
  )
    .bind(
      `ptx-${crypto.randomUUID()}`,
      member.id,
      paymentRef,
      purpose,
      fromTier,
      targetTier,
      amountNgn,
      checkoutUrl,
      new Date().toISOString(),
    )
    .run();

  return {
    reference: paymentRef,
    purpose,
    fromTier,
    targetTier,
    amountNgn,
    checkoutUrl,
    inlineCheckout,
    warning,
  };
}
