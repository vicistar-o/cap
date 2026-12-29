import { Hono } from "hono";
import { buildPurchaseEventId } from "../../shared/meta";
import { sha256Hex, verifyKorapaySignature } from "../lib/crypto";
import { type AppEnv, getPublicBaseUrl, logError, logInfo, scheduleBackground } from "../lib/env";
import { activateOrUpgradeMemberFromPayment, buildCreditCashStmts } from "../lib/ledger";
import { getMemberForMetaCapi, sendMetaCapiEvent } from "../lib/metaCapi";

export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.post("/korapay", async (c) => {
  const signature = c.req.header("x-korapay-signature");
  const rawBody = await c.req.text();

  let payload: {
    event?: string;
    data?: {
      reference?: string;
      status?: string;
      amount?: number;
      amount_paid?: number;
      currency?: string;
      [key: string]: unknown;
    };
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const secretKey = c.env.KORAPAY_SECRET_KEY || "";
  const isValid = await verifyKorapaySignature(payload.data, signature, secretKey);
  if (!isValid) {
    logError("korapay_webhook_invalid_signature", "HMAC signature mismatch", {
      webhookEvent: payload.event,
      reference: payload.data?.reference,
    });
    return c.json({ error: "Invalid webhook signature" }, 401);
  }

  const eventType = payload.event || "unknown";
  const reference = payload.data?.reference || "";
  const payloadHash = await sha256Hex(rawBody);
  const nowIso = new Date().toISOString();
  const webhookId = `wh-${crypto.randomUUID()}`;

  // Deduplicate identical webhook deliveries
  const inserted = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO webhook_events (id, provider, event_type, reference, payload_hash, processed_at, raw_payload)
     VALUES (?, 'korapay', ?, ?, ?, ?, ?)`,
  )
    .bind(webhookId, eventType, reference || null, payloadHash, nowIso, rawBody.slice(0, 8192))
    .run();

  if ((inserted.meta?.changes ?? 0) === 0) {
    return c.json({ received: true, duplicate: true });
  }

  logInfo("korapay_webhook_received", { eventType, reference });

  try {
    if (eventType === "charge.success" && reference) {
      const tx = await c.env.DB.prepare(
        `SELECT member_id, purpose, target_tier, amount_ngn FROM payment_transactions WHERE reference = ?`,
      )
        .bind(reference)
        .first<{ member_id: string; purpose: "initial_stake" | "tier_upgrade"; target_tier: string; amount_ngn: number }>();

      if (tx) {
        const ap = payload.data?.amount_paid;
        const hasAmountPaid = ap !== undefined && ap !== null && String(ap).trim() !== "";
        const rawPaid = hasAmountPaid ? Number(ap) : Number(payload.data?.amount);
        const currency = String(payload.data?.currency ?? "").trim().toUpperCase();
        if (currency !== "NGN" || !Number.isFinite(rawPaid) || rawPaid < tx.amount_ngn) {
          await c.env.DB.prepare(
            `UPDATE payment_transactions SET status = 'needs_reconciliation', korapay_payload = ?, verified_at = ?
             WHERE reference = ? AND status IN ('initialized', 'failed')`,
          )
            .bind(JSON.stringify({ ...payload.data, reconciliation_reason: "amount_or_currency_mismatch" }), nowIso, reference)
            .run();
        } else {
          const outcome = await activateOrUpgradeMemberFromPayment(c.env.DB, reference, payload.data ?? {}, nowIso);
          if (!outcome.alreadyProcessed && !outcome.needsReconciliation) {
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
                    clientIp: m.meta_client_ip,
                    userAgent: m.meta_user_agent,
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
        }
      }
    } else if (eventType === "charge.failed" && reference) {
      await c.env.DB.prepare(
        `UPDATE payment_transactions SET status = 'failed', korapay_payload = ?
         WHERE reference = ? AND status = 'initialized'`,
      )
        .bind(JSON.stringify(payload.data ?? {}), reference)
        .run();
    } else if (eventType === "transfer.success" && reference) {
      await c.env.DB.prepare(
        `UPDATE payout_requests SET status = 'paid', paid_at = ?, korapay_response = ?
         WHERE korapay_reference = ? AND status IN ('processing', 'approved', 'queued_wednesday')`,
      )
        .bind(nowIso, JSON.stringify(payload.data ?? {}), reference)
        .run();
    } else if (eventType === "transfer.failed" && reference) {
      const payout = await c.env.DB.prepare(
        `SELECT id, member_id, amount_ngn, status FROM payout_requests WHERE korapay_reference = ?`,
      )
        .bind(reference)
        .first<{ id: string; member_id: string; amount_ngn: number; status: string }>();

      if (payout && !["paid", "failed", "rejected"].includes(payout.status)) {
        // Atomic conditional status flip + cash refund in one batch
        const results = await c.env.DB.batch([
          c.env.DB.prepare(
            `UPDATE payout_requests SET status = 'failed', korapay_response = ?
             WHERE id = ? AND status NOT IN ('paid', 'failed', 'rejected')`,
          ).bind(JSON.stringify(payload.data ?? {}), payout.id),
          ...buildCreditCashStmts(
            c.env.DB,
            payout.member_id,
            payout.amount_ngn,
            "payout_refund",
            payout.id,
            `Korapay transfer failed — returned to cash balance (${reference})`,
            nowIso,
          ).map((stmt, idx) =>
            idx === 0
              ? c.env.DB.prepare(
                  `UPDATE members SET cash_balance_ngn = cash_balance_ngn + ?, updated_at = ?
                   WHERE id = ? AND (SELECT changes()) = 1`,
                ).bind(payout.amount_ngn, nowIso, payout.member_id)
              : stmt,
          ),
        ]);
        logInfo("korapay_transfer_failed_refunded", { payoutId: payout.id, changed: results[0]?.meta?.changes ?? 0 });
      }
    }
  } catch (err) {
    // Remove dedupe record on transient processing error so Korapay can safely retry
    await c.env.DB.prepare(`DELETE FROM webhook_events WHERE id = ?`).bind(webhookId).run();
    logError("korapay_webhook_processing_error", err, { eventType, reference });
    return c.json({ error: "Temporary webhook processing error" }, 500);
  }

  return c.json({ received: true });
});
