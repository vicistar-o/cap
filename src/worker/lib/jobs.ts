import { getWatDateString } from "../../shared/schedule";
import { getSystemConfig } from "./config";
import { isKorapayPayoutLive, logError, logInfo } from "./env";
import { KorapayClient } from "./korapay";
import { buildCreditCreditsStmts, DomainError } from "./ledger";

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/**
 * Daily maturity job (01:00 UTC / 02:00 WAT):
 * 1. Release matured growth locks back into withdrawable cash atomically via db.batch().
 * 2. Opportunistically prune expired sessions, spent/expired reset tokens, stale rate-limit rows (24h), and old telemetry (180d).
 * Processes in ordered batches of 50 (up to 400 rows per run) to prevent queue starvation.
 */
export async function runDailyMaturityJob(db: D1Database, now: Date = new Date()) {
  const nowIso = now.toISOString();
  const cfg = await getSystemConfig(db);
  let maturedLocks = 0;

  // 1. Release matured growth locks atomically (ordered pagination loop)
  for (let round = 0; round < 8; round++) {
    const activeLocks = await db
      .prepare(
        `SELECT id, member_id, principal_ngn FROM growth_locks
         WHERE status = 'active' AND unlocks_at <= ?
         ORDER BY unlocks_at ASC
         LIMIT 50`,
      )
      .bind(nowIso)
      .all<{ id: string; member_id: string; principal_ngn: number }>();

    const locks = activeLocks.results ?? [];
    if (locks.length === 0) break;

    for (const lock of locks) {
      const results = await db.batch([
        db
          .prepare(`UPDATE growth_locks SET status = 'matured', released_at = ? WHERE id = ? AND status = 'active'`)
          .bind(nowIso, lock.id),
        db
          .prepare(
            `UPDATE members
             SET locked_cash_ngn = MAX(0, locked_cash_ngn - ?),
                 cash_balance_ngn = cash_balance_ngn + ?,
                 updated_at = ?
             WHERE id = ? AND (SELECT changes()) = 1`,
          )
          .bind(lock.principal_ngn, lock.principal_ngn, nowIso, lock.member_id),
        db
          .prepare(
            `INSERT INTO cash_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
             SELECT ?, ?, ?, (SELECT cash_balance_ngn FROM members WHERE id = ?), 'growth_lock_maturity', ?, ?, ?
             WHERE (SELECT changes()) = 1`,
          )
          .bind(
            uid("cl"),
            lock.member_id,
            lock.principal_ngn,
            lock.member_id,
            lock.id,
            `${cfg.rules.growthLockDays}-day Growth Lock returned ₦${lock.principal_ngn.toLocaleString("en-NG")} to withdrawable cash`,
            nowIso,
          ),
      ]);
      if ((results[0]?.meta?.changes ?? 0) === 1) maturedLocks++;
    }

    if (locks.length < 50) break;
  }

  // 2. Opportunistically prune expired sessions, spent/expired reset tokens, stale rate-limit rows (24h), and old telemetry (180d)
  const telemetryCutoffIso = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000).toISOString();
  const rateLimitCutoffIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).bind(nowIso),
    db.prepare(`DELETE FROM password_reset_tokens WHERE expires_at <= ? OR used_at IS NOT NULL`).bind(nowIso),
    db.prepare(`DELETE FROM login_attempts WHERE updated_at < ?`).bind(rateLimitCutoffIso),
    db.prepare(`DELETE FROM member_telemetry_events WHERE created_at < ?`).bind(telemetryCutoffIso),
  ]);

  logInfo("daily_maturity_job_complete", { releasedBonuses: 0, expiredBonuses: 0, maturedLocks });
  return { releasedBonuses: 0, expiredBonuses: 0, maturedLocks };
}

/**
 * Wednesday payday payout batch (08:00 UTC / 09:00 WAT).
 * Atomically claims each payout row BEFORE calling Korapay so concurrent cron/operator runs NEVER double-pay.
 * On ambiguous upstream errors, leaves row in 'processing' for reconciliation rather than blindly auto-refunding.
 */
export async function runWednesdayPayoutBatch(
  db: D1Database,
  env: Env,
  options: { forceAllQueued?: boolean; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const todayWat = getWatDateString(now);
  const livePayout = isKorapayPayoutLive(env);
  const korapay = new KorapayClient(env);

  const query = options.forceAllQueued
    ? db.prepare(
        `SELECT p.id, p.member_id, p.amount_ngn, p.bank_code, p.account_number, p.account_name, p.korapay_reference, m.email
         FROM payout_requests p
         JOIN members m ON m.id = p.member_id
         WHERE p.status IN ('queued_wednesday', 'approved')
         ORDER BY p.created_at ASC
         LIMIT 25`,
      )
    : db
        .prepare(
          `SELECT p.id, p.member_id, p.amount_ngn, p.bank_code, p.account_number, p.account_name, p.korapay_reference, m.email
           FROM payout_requests p
           JOIN members m ON m.id = p.member_id
           WHERE p.status IN ('queued_wednesday', 'approved')
             AND p.scheduled_batch_date <= ?
           ORDER BY p.created_at ASC
           LIMIT 25`,
        )
        .bind(todayWat);

  const rows = await query.all<{
    id: string;
    member_id: string;
    amount_ngn: number;
    bank_code: string;
    account_number: string;
    account_name: string;
    korapay_reference: string;
    email: string | null;
  }>();

  const batchList = rows.results ?? [];
  if (batchList.length > 0 && (!livePayout || !korapay.hasSecretKey())) {
    throw new DomainError(
      "Live Korapay disbursement is not configured. Queued payouts were NOT marked paid.",
      503,
    );
  }

  const paidCount = 0;
  let processingCount = 0;
  let failedCount = 0;

  for (const p of batchList) {
    // Atomic CAS claim BEFORE external transfer call
    const claim = await db
      .prepare(
        `UPDATE payout_requests SET status = 'processing'
         WHERE id = ? AND status IN ('queued_wednesday', 'approved')`,
      )
      .bind(p.id)
      .run();
    if ((claim.meta?.changes ?? 0) === 0) continue;

    try {
      const result = await korapay.disburseToBank({
        reference: p.korapay_reference,
        amountNgn: p.amount_ngn,
        narration: `CAP Wednesday payout ${todayWat}`,
        bankCode: p.bank_code,
        accountNumber: p.account_number,
        customerName: p.account_name,
        customerEmail: p.email || "member@cap-circle.ng",
      });

      await db
        .prepare(`UPDATE payout_requests SET korapay_response = ? WHERE id = ?`)
        .bind(JSON.stringify(result.raw), p.id)
        .run();
      processingCount++;
    } catch (err) {
      // Leave in 'processing' for safe reconciliation (prevents double-refund on ambiguous timeout/duplicate ref)
      logError("payout_disburse_ambiguous", err, { payoutId: p.id, ref: p.korapay_reference });
      await db
        .prepare(`UPDATE payout_requests SET korapay_response = ? WHERE id = ?`)
        .bind(err instanceof Error ? err.message : String(err), p.id)
        .run();
      failedCount++;
    }
  }

  logInfo("wednesday_payout_batch_complete", {
    livePayout,
    paidCount,
    processingCount,
    failedCount,
  });

  return { livePayout, paidCount, processingCount, failedCount, totalChecked: batchList.length };
}

// Re-export unused helper reference cleanly if needed by tests
export { buildCreditCreditsStmts };
