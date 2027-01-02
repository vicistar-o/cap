import { Hono } from "hono";
import { z } from "zod";
import { sanitizeUserErrorMessage } from "../../shared/errors";
import { buildInitiateCheckoutEventId, buildPurchaseEventId } from "../../shared/meta";
import { getTierRank, type TierId } from "../../shared/tiers";
import { getSystemConfig } from "../lib/config";
import { type AppEnv, getPublicBaseUrl, scheduleBackground } from "../lib/env";
import { KorapayClient, KorapayError } from "../lib/korapay";
import { activateOrUpgradeMemberFromPayment, getElderSlotsUsed } from "../lib/ledger";
import {
  extractClientIp,
  getMemberForMetaCapi,
  parseCookieValue,
  sendMetaCapiEvent,
} from "../lib/metaCapi";
import { safeJsonBody } from "../middleware/security";
import { initializeMemberPayment } from "../services/paymentInit";
import { requireAuth } from "./auth";

export const paymentRoutes = new Hono<AppEnv>();

const metaAttributionSchema = z
  .object({
    fbc: z.string().trim().max(255).optional().nullable(),
    fbp: z.string().trim().max(255).optional().nullable(),
    fbclid: z.string().trim().max(255).optional().nullable(),
    utmSource: z.string().trim().max(120).optional().nullable(),
    utmMedium: z.string().trim().max(120).optional().nullable(),
    utmCampaign: z.string().trim().max(180).optional().nullable(),
    utmContent: z.string().trim().max(180).optional().nullable(),
    eventSourceUrl: z.string().trim().max(512).optional().nullable(),
  })
  .optional()
  .nullable();

const initStakeSchema = z.object({
  tier: z.enum(["starter", "agent", "elder"]).optional(),
  metaAttribution: metaAttributionSchema,
});

const initUpgradeSchema = z.object({
  targetTier: z.enum(["agent", "elder"]),
  metaAttribution: metaAttributionSchema,
});

async function enrichAttributionAndTrackCheckout(
  c: { env: Env; req: { url: string; header: (name: string) => string | undefined; raw: Request } },
  memberId: string,
  targetTier: TierId,
  purpose: "initial_stake" | "tier_upgrade",
  reference: string,
  amountNgn: number,
  tierName: string,
  metaAttribution?: z.infer<typeof metaAttributionSchema>,
) {
  const cookieHeader = c.req.header("Cookie");
  const fbc = (metaAttribution?.fbc || parseCookieValue(cookieHeader, "_fbc") || "").trim().slice(0, 255) || null;
  const fbp = (metaAttribution?.fbp || parseCookieValue(cookieHeader, "_fbp") || "").trim().slice(0, 255) || null;
  const fbclid = (metaAttribution?.fbclid || "").trim().slice(0, 255) || null;
  const ip = extractClientIp(c.req.raw.headers);
  const ua = (c.req.header("User-Agent") || "").trim().slice(0, 512) || null;

  await c.env.DB.prepare(
    `UPDATE members
     SET meta_fbc = COALESCE(meta_fbc, ?),
         meta_fbp = COALESCE(meta_fbp, ?),
         meta_fbclid = COALESCE(meta_fbclid, ?),
         meta_client_ip = COALESCE(?, meta_client_ip),
         meta_user_agent = COALESCE(?, meta_user_agent)
     WHERE id = ?`,
  )
    .bind(fbc, fbp, fbclid, ip, ua, memberId)
    .run()
    .catch(() => {});

  const m = await getMemberForMetaCapi(c.env.DB, memberId);
  if (!m) return;
  await sendMetaCapiEvent(c.env.DB, c.env, {
    eventId: buildInitiateCheckoutEventId(reference),
    eventName: "InitiateCheckout",
    eventSourceUrl: metaAttribution?.eventSourceUrl || `${getPublicBaseUrl(c.env, c.req.url)}/dashboard?step=final_commitment`,
    valueNgn: amountNgn,
    currency: "NGN",
    user: {
      memberId: m.id,
      phoneE164: m.phone_e164,
      fullName: m.full_name,
      email: m.email,
      gender: m.gender,
      state: m.state_of_residence ?? m.city_state,
      city: m.city_state,
      fbc: fbc || m.meta_fbc,
      fbp: fbp || m.meta_fbp,
      clientIp: ip || m.meta_client_ip,
      userAgent: ua || m.meta_user_agent,
    },
    customData: {
      content_ids: [targetTier],
      content_name: `${tierName} (${purpose === "tier_upgrade" ? "Upgrade" : "Membership"})`,
      content_type: "product",
      num_items: 1,
      order_id: reference,
    },
  });
}

paymentRoutes.post("/initialize-stake", requireAuth, async (c) => {
  const member = c.get("member")!;
  if (member.status === "active") {
    return c.json({ error: "Your membership is already active." }, 400);
  }
  if (member.status !== "pending_payment") {
    return c.json({ error: "This membership cannot be activated. Please contact support if you need help." }, 403);
  }
  if (member.bank_verified !== 1 || !member.bank_code || !member.account_number) {
    return c.json(
      { error: "Please verify your Nigerian payout bank account first before choosing your membership level." },
      400,
    );
  }
  const body = (await safeJsonBody(c)) ?? {};
  const parsed = initStakeSchema.safeParse(body);
  const targetTier: TierId = parsed.success && parsed.data.tier ? parsed.data.tier : member.tier;

  const cfg = await getSystemConfig(c.env.DB);
  if (targetTier === "elder") {
    const used = await getElderSlotsUsed(c.env.DB);
    if (used >= cfg.rules.elderMaxSlots) {
      return c.json({ error: `All ${cfg.rules.elderMaxSlots} Elder slots have been claimed.` }, 409);
    }
  }

  const payment = await initializeMemberPayment({
    env: c.env,
    requestUrl: c.req.url,
    member,
    purpose: "initial_stake",
    fromTier: null,
    targetTier,
    amountNgn: cfg.tiers[targetTier].stakeNgn,
  });

  scheduleBackground(
    c,
    enrichAttributionAndTrackCheckout(
      c,
      member.id,
      targetTier,
      "initial_stake",
      payment.reference,
      payment.amountNgn,
      cfg.tiers[targetTier].name,
      parsed.success ? parsed.data.metaAttribution : undefined,
    ),
  );

  return c.json(payment);
});

paymentRoutes.post("/initialize-upgrade", requireAuth, async (c) => {
  const member = c.get("member")!;
  if (member.status !== "active") {
    return c.json({ error: "Please activate your membership before upgrading." }, 400);
  }
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = initUpgradeSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Select a valid upgrade tier." }, 400);
  }

  const cfg = await getSystemConfig(c.env.DB);
  const targetTier = parsed.data.targetTier;
  if (getTierRank(targetTier) <= getTierRank(member.tier)) {
    return c.json({ error: `You are already ${cfg.tiers[member.tier].name} or higher.` }, 400);
  }
  if (targetTier === "elder") {
    const used = await getElderSlotsUsed(c.env.DB);
    if (used >= cfg.rules.elderMaxSlots) {
      return c.json({ error: `All ${cfg.rules.elderMaxSlots} Elder slots have been claimed.` }, 409);
    }
  }

  const upgradeCost = Math.max(0, cfg.tiers[targetTier].stakeNgn - cfg.tiers[member.tier].stakeNgn);
  const payment = await initializeMemberPayment({
    env: c.env,
    requestUrl: c.req.url,
    member,
    purpose: "tier_upgrade",
    fromTier: member.tier,
    targetTier,
    amountNgn: upgradeCost,
  });

  scheduleBackground(
    c,
    enrichAttributionAndTrackCheckout(
      c,
      member.id,
      targetTier,
      "tier_upgrade",
      payment.reference,
      payment.amountNgn,
      cfg.tiers[targetTier].name,
      parsed.data.metaAttribution,
    ),
  );

  return c.json(payment);
});

/** Authenticated & ownership-checked verification (never leaks member PII in response) */
paymentRoutes.get("/verify/:reference", requireAuth, async (c) => {
  const caller = c.get("member")!;
  const reference = (c.req.param("reference") ?? "").trim();

  const tx = await c.env.DB.prepare(
    `SELECT id, member_id, reference, purpose, target_tier, amount_ngn, status
     FROM payment_transactions WHERE reference = ?`,
  )
    .bind(reference)
    .first<{
      id: string;
      member_id: string;
      reference: string;
      purpose: "initial_stake" | "tier_upgrade";
      target_tier: TierId;
      amount_ngn: number;
      status: "initialized" | "success" | "failed" | "needs_reconciliation";
    }>();

  if (!tx || (tx.member_id !== caller.id && caller.role !== "operator")) {
    return c.json({ error: "Payment reference not found for your account." }, 404);
  }

  if (tx.status === "success") {
    return c.json({ status: "success", purpose: tx.purpose, targetTier: tx.target_tier, amountNgn: tx.amount_ngn });
  }
  if (tx.status === "needs_reconciliation") {
    return c.json({
      status: "needs_reconciliation",
      purpose: tx.purpose,
      targetTier: tx.target_tier,
      amountNgn: tx.amount_ngn,
      message: "Your payment was received and is awaiting operator review (for example, if the Elder slot cap was reached).",
    });
  }

  const korapay = new KorapayClient(c.env);
  if (!korapay.hasSecretKey()) {
    return c.json({ status: tx.status, message: "Payment gateway is not configured in this environment." });
  }

  try {
    const verified = await korapay.verifyCharge(reference);
    const paidAmount =
      verified.amountPaid !== undefined && verified.amountPaid !== null ? verified.amountPaid : verified.amount;
    if (
      verified.status === "success" &&
      verified.currency.toUpperCase() === "NGN" &&
      Number.isFinite(paidAmount) &&
      paidAmount >= tx.amount_ngn
    ) {
      const outcome = await activateOrUpgradeMemberFromPayment(c.env.DB, reference, verified.raw);
      if (outcome.needsReconciliation) {
        const cfg = await getSystemConfig(c.env.DB);
        return c.json({
          status: "needs_reconciliation",
          purpose: tx.purpose,
          targetTier: tx.target_tier,
          amountNgn: tx.amount_ngn,
          message: `Your payment arrived right as all ${cfg.rules.elderMaxSlots} Elder slots filled or needs manual reconciliation. Our team will complete or refund your payment right away.`,
        });
      }
      if (!outcome.alreadyProcessed) {
        scheduleBackground(
          c,
          (async () => {
            const m = await getMemberForMetaCapi(c.env.DB, tx.member_id);
            if (!m) return;
            await sendMetaCapiEvent(c.env.DB, c.env, {
              eventId: buildPurchaseEventId(reference),
              eventName: "Purchase",
              eventSourceUrl: `${getPublicBaseUrl(c.env, c.req.url)}/payment/verify?reference=${encodeURIComponent(reference)}`,
              valueNgn: tx.amount_ngn,
              currency: "NGN",
              user: {
                memberId: m.id,
                phoneE164: m.phone_e164,
                fullName: m.full_name,
                email: m.email,
                gender: m.gender,
                state: m.state_of_residence ?? m.city_state,
                city: m.city_state,
                fbc: m.meta_fbc,
                fbp: m.meta_fbp,
                clientIp: extractClientIp(c.req.raw.headers) || m.meta_client_ip,
                userAgent: c.req.header("User-Agent") || m.meta_user_agent,
              },
              customData: {
                content_ids: [tx.target_tier],
                content_name: `${tx.target_tier} (${tx.purpose === "tier_upgrade" ? "Upgrade" : "Membership"})`,
                content_type: "product",
                num_items: 1,
                order_id: reference,
              },
            });
          })(),
        );
      }
      return c.json({ status: "success", purpose: tx.purpose, targetTier: tx.target_tier, amountNgn: tx.amount_ngn });
    }
    if (verified.status === "success") {
      await c.env.DB.prepare(
        `UPDATE payment_transactions SET status = 'needs_reconciliation', korapay_payload = ?, verified_at = ?
         WHERE id = ? AND status IN ('initialized', 'failed')`,
      )
        .bind(
          JSON.stringify({ ...verified.raw, reconciliation_reason: "amount_or_currency_mismatch" }),
          new Date().toISOString(),
          tx.id,
        )
        .run();
      return c.json({
        status: "needs_reconciliation",
        purpose: tx.purpose,
        targetTier: tx.target_tier,
        amountNgn: tx.amount_ngn,
        message: "The payment amount or currency did not match the selected level and has been flagged for operator review.",
      });
    }
    if (verified.status === "failed" || verified.status === "expired") {
      await c.env.DB.prepare(
        `UPDATE payment_transactions SET status = 'failed', korapay_payload = ? WHERE id = ? AND status = 'initialized'`,
      )
        .bind(JSON.stringify(verified.raw), tx.id)
        .run();
      return c.json({ status: "failed", message: "Payment was not completed." });
    }
    return c.json({ status: "pending", message: "Payment is still confirming. Please wait a few moments." });
  } catch (err) {
    const isAuthBlocked = err instanceof KorapayError && (err.status === 401 || err.status === 403);
    return c.json(
      {
        status: "pending",
        message: isAuthBlocked
          ? "Waiting for Korapay confirmation. If you already transferred, your membership will activate automatically once Korapay sends confirmation."
          : sanitizeUserErrorMessage(
              err,
              "Your payment is still being confirmed. Please wait a moment and check again.",
            ),
      },
      200,
    );
  }
});
