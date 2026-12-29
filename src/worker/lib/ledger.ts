import { isLikelySameAccountHolder } from "../../shared/format";
import { normalizeNigerianPhone } from "../../shared/phone";
import {
  getEffectiveReferralTier,
  getTierRank,
  type ContributionActionType,
  type CreditStoreItemType,
  type TierId,
} from "../../shared/tiers";
import { addDaysIso, getNextWednesdayWat, getWatDateString, getWatWeekKey } from "../../shared/schedule";
import type { MemberMe } from "../../shared/types";
import { getSystemConfig } from "./config";
import { generateSecureToken } from "./crypto";

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export class DomainError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function getMemberById(db: D1Database, id: string): Promise<MemberMe | null> {
  const row = await db
    .prepare(
      `SELECT id, member_code, phone_e164, phone_verified_at, full_name, email,
              gender, birth_year, birth_month, state_of_residence, age_bracket, city_state,
              circle_type, circle_name, business_name, business_category, directory_listed, directory_boost_until,
              tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
              cash_balance_ngn, locked_cash_ngn, credit_balance_ngn,
              bank_code, bank_name, account_number, account_name, bank_verified,
              physical_card_status, physical_card_address, activated_at, refund_eligible_at, created_at
       FROM members WHERE id = ?`,
    )
    .bind(id)
    .first<MemberMe>();
  return row ?? null;
}

export async function getElderSlotsUsed(db: D1Database): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM members WHERE tier = 'elder' AND status = 'active'`)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

/** Atomic helper statements for cash credit (uses subquery balance_after so batch stays consistent) */
export function buildCreditCashStmts(
  db: D1Database,
  memberId: string,
  amountNgn: number,
  entryType: string,
  referenceId: string | null,
  description: string,
  nowIso: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(`UPDATE members SET cash_balance_ngn = cash_balance_ngn + ?, updated_at = ? WHERE id = ?`)
      .bind(amountNgn, nowIso, memberId),
    db
      .prepare(
        `INSERT INTO cash_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
         VALUES (?, ?, ?, (SELECT cash_balance_ngn FROM members WHERE id = ?), ?, ?, ?, ?)`,
      )
      .bind(uid("cl"), memberId, amountNgn, memberId, entryType, referenceId, description, nowIso),
  ];
}

/** Atomic helper statements for credit award */
export function buildCreditCreditsStmts(
  db: D1Database,
  memberId: string,
  amountNgn: number,
  entryType: string,
  referenceId: string | null,
  description: string,
  nowIso: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(`UPDATE members SET credit_balance_ngn = credit_balance_ngn + ?, updated_at = ? WHERE id = ?`)
      .bind(amountNgn, nowIso, memberId),
    db
      .prepare(
        `INSERT INTO credit_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
         VALUES (?, ?, ?, (SELECT credit_balance_ngn FROM members WHERE id = ?), ?, ?, ?, ?)`,
      )
      .bind(uid("crl"), memberId, amountNgn, memberId, entryType, referenceId, description, nowIso),
  ];
}

/** Atomic credit cash + ledger insert via db.batch() */
export async function creditCash(
  db: D1Database,
  memberId: string,
  amountNgn: number,
  entryType: string,
  referenceId: string | null,
  description: string,
  nowIso: string = new Date().toISOString(),
): Promise<number> {
  if (amountNgn <= 0) return 0;
  await db.batch(buildCreditCashStmts(db, memberId, amountNgn, entryType, referenceId, description, nowIso));
  const row = await db
    .prepare(`SELECT cash_balance_ngn FROM members WHERE id = ?`)
    .bind(memberId)
    .first<{ cash_balance_ngn: number }>();
  if (!row) throw new DomainError("Member account not found", 404);
  return row.cash_balance_ngn;
}

/** Atomic credit credits + ledger insert via db.batch() */
export async function creditCredits(
  db: D1Database,
  memberId: string,
  amountNgn: number,
  entryType: string,
  referenceId: string | null,
  description: string,
  nowIso: string = new Date().toISOString(),
): Promise<number> {
  if (amountNgn <= 0) return 0;
  await db.batch(buildCreditCreditsStmts(db, memberId, amountNgn, entryType, referenceId, description, nowIso));
  const row = await db
    .prepare(`SELECT credit_balance_ngn FROM members WHERE id = ?`)
    .bind(memberId)
    .first<{ credit_balance_ngn: number }>();
  if (!row) throw new DomainError("Member account not found", 404);
  return row.credit_balance_ngn;
}

/** Team bonus: when a legitimately referred member earns real cash, their active Agent/Elder upline earns team bonus credits (idempotent) */
export async function awardTeamDripIfEligible(
  db: D1Database,
  earningMemberId: string,
  referenceId: string,
  reasonLabel: string,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  // Verify the (upline -> earner) referral link is legitimate (is_self_referral = 0) and upline is active.
  const link = await db
    .prepare(
      `SELECT e.full_name AS earner_name, u.id AS upline_id, u.tier AS upline_tier
       FROM members e
       JOIN referrals r ON r.referred_id = e.id AND r.referrer_id = e.referred_by_id
       JOIN members u ON u.id = r.referrer_id
       WHERE e.id = ?
         AND r.is_self_referral = 0
         AND u.status = 'active'`,
    )
    .bind(earningMemberId)
    .first<{ earner_name: string; upline_id: string; upline_tier: TierId }>();

  if (!link) return false;

  const cfg = await getSystemConfig(db);
  const teamDripAmount = cfg.tiers[link.upline_tier].teamDripCreditsNgn;
  if (teamDripAmount <= 0) return false;

  // Idempotent atomic batch: INSERT OR IGNORE hits idx_credit_ledger_team_drip_unique on retries;
  // UPDATE members only runs if the ledger row was newly inserted.
  const results = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO credit_ledger (
           id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
         )
         SELECT ?, ?, ?, credit_balance_ngn + ?, 'team_drip', ?, ?, ?
         FROM members WHERE id = ?`,
      )
      .bind(
        uid("crl"),
        link.upline_id,
        teamDripAmount,
        teamDripAmount,
        referenceId,
        `Team bonus — ${link.earner_name} ${reasonLabel}`,
        nowIso,
        link.upline_id,
      ),
    db
      .prepare(
        `UPDATE members
         SET credit_balance_ngn = credit_balance_ngn + ?, updated_at = ?
         WHERE id = ? AND (SELECT changes()) = 1`,
      )
      .bind(teamDripAmount, nowIso, link.upline_id),
  ]);
  return (results[0]?.meta?.changes ?? 0) === 1;
}

/**
 * Detect self-referral across member ID, phone, alert contact, current OR historical bank account,
 * cross-bank NUBAN + name match, and sorted-token verified NIBSS account holder name
 * (handles Nigerian bank word-order differences while avoiding 2-word common-name false positives).
 */
export async function detectSelfReferral(
  db: D1Database,
  referrerId: string,
  referredId: string,
): Promise<{ isSelf: boolean; reason: string | null }> {
  if (referrerId === referredId) {
    return { isSelf: true, reason: "Same member account" };
  }
  const [referrer, referred, refHistoryRes, newHistoryRes] = await Promise.all([
    db
      .prepare(
        `SELECT phone_e164, alert_contact, bank_code, account_number, account_name, bank_verified,
                birth_year, birth_month, state_of_residence, city_state
         FROM members WHERE id = ?`,
      )
      .bind(referrerId)
      .first<{
        phone_e164: string;
        alert_contact: string | null;
        bank_code: string | null;
        account_number: string | null;
        account_name: string | null;
        bank_verified: number;
        birth_year: number | null;
        birth_month: number | null;
        state_of_residence: string | null;
        city_state: string | null;
      }>(),
    db
      .prepare(
        `SELECT phone_e164, alert_contact, bank_code, account_number, account_name, bank_verified,
                birth_year, birth_month, state_of_residence, city_state
         FROM members WHERE id = ?`,
      )
      .bind(referredId)
      .first<{
        phone_e164: string;
        alert_contact: string | null;
        bank_code: string | null;
        account_number: string | null;
        account_name: string | null;
        bank_verified: number;
        birth_year: number | null;
        birth_month: number | null;
        state_of_residence: string | null;
        city_state: string | null;
      }>(),
    db
      .prepare(`SELECT bank_code, account_number, account_name FROM member_bank_history WHERE member_id = ?`)
      .bind(referrerId)
      .all<{ bank_code: string; account_number: string; account_name: string | null }>(),
    db
      .prepare(`SELECT bank_code, account_number, account_name FROM member_bank_history WHERE member_id = ?`)
      .bind(referredId)
      .all<{ bank_code: string; account_number: string; account_name: string | null }>(),
  ]);

  if (!referrer || !referred) return { isSelf: false, reason: null };

  if (referrer.phone_e164 === referred.phone_e164) {
    return { isSelf: true, reason: "Matching phone number" };
  }

  // Check alert_contact overlap with either member's phone or alert_contact
  const refAlertPhone = referrer.alert_contact ? normalizeNigerianPhone(referrer.alert_contact) : null;
  const newAlertPhone = referred.alert_contact ? normalizeNigerianPhone(referred.alert_contact) : null;
  if (
    (newAlertPhone && newAlertPhone === referrer.phone_e164) ||
    (refAlertPhone && refAlertPhone === referred.phone_e164) ||
    (refAlertPhone && newAlertPhone && refAlertPhone === newAlertPhone)
  ) {
    return { isSelf: true, reason: "Matching alert phone number" };
  }

  // Secondary identity signal for disambiguating common 2-word Nigerian names
  const hasSecondarySignal = Boolean(
    (referrer.birth_year && referred.birth_year && referrer.birth_year === referred.birth_year) ||
      (referrer.state_of_residence &&
        referred.state_of_residence &&
        referrer.state_of_residence.trim().toLowerCase() === referred.state_of_residence.trim().toLowerCase()),
  );

  // Collect current + historical bank links and verified account names for both accounts
  const refBanks = new Set<string>();
  const refNubans = new Set<string>();
  const refRawNames: string[] = [];
  if (referrer.bank_code && referrer.account_number) {
    const code = referrer.bank_code.trim();
    const num = referrer.account_number.trim();
    refBanks.add(`${code}:${num}`);
    refNubans.add(num);
  }
  if (referrer.bank_verified && referrer.account_name) {
    refRawNames.push(referrer.account_name);
  }
  for (const h of refHistoryRes.results ?? []) {
    refBanks.add(`${h.bank_code.trim()}:${h.account_number.trim()}`);
    refNubans.add(h.account_number.trim());
    if (h.account_name) refRawNames.push(h.account_name);
  }

  const newPairs: Array<{ code: string; num: string; name: string | null }> = [];
  const newRawNames: string[] = [];
  if (referred.bank_code && referred.account_number) {
    newPairs.push({
      code: referred.bank_code.trim(),
      num: referred.account_number.trim(),
      name: referred.account_name,
    });
  }
  if (referred.bank_verified && referred.account_name) {
    newRawNames.push(referred.account_name);
  }
  for (const h of newHistoryRes.results ?? []) {
    newPairs.push({ code: h.bank_code.trim(), num: h.account_number.trim(), name: h.account_name });
    if (h.account_name) newRawNames.push(h.account_name);
  }

  for (const pair of newPairs) {
    if (refBanks.has(`${pair.code}:${pair.num}`)) {
      return { isSelf: true, reason: "Matching payout bank account" };
    }
    // Cross-bank NUBAN match counts when paired with matching holder name (prevents unrelated NUBAN checksum collisions)
    if (
      refNubans.has(pair.num) &&
      pair.name &&
      refRawNames.some((rn) => isLikelySameAccountHolder(rn, pair.name, true))
    ) {
      return { isSelf: true, reason: "Matching bank account number" };
    }
  }
  for (const newName of newRawNames) {
    if (refRawNames.some((refName) => isLikelySameAccountHolder(refName, newName, hasSecondarySignal))) {
      return { isSelf: true, reason: "Matching verified bank account name" };
    }
  }

  return { isSelf: false, reason: null };
}

/**
 * Atomically & idempotently activates a new member or completes a tier upgrade from a verified payment reference.
 * - Enforces Elder slot cap for BOTH new pending_payment Elder signups AND upgrades inside the atomic SQL guard.
 * - Uses a SINGLE atomic db.batch() for initial_stake (member activation + tx success + referral + instant payout + team drip).
 * - Never overwrites 'needs_reconciliation' or an already-active member's tier/stake on duplicate references.
 * - Caps referral payout tier at min(referrer.tier, referred.tier) to guarantee pool solvency.
 */
export async function activateOrUpgradeMemberFromPayment(
  db: D1Database,
  paymentReference: string,
  verifiedPayload: Record<string, unknown>,
  nowIso: string = new Date().toISOString(),
): Promise<{
  alreadyProcessed: boolean;
  needsReconciliation?: boolean;
  purpose: string;
  targetTier: TierId;
  memberId: string;
}> {
  const tx = await db
    .prepare(
      `SELECT id, member_id, reference, purpose, from_tier, target_tier, amount_ngn, status
       FROM payment_transactions WHERE reference = ?`,
    )
    .bind(paymentReference)
    .first<{
      id: string;
      member_id: string;
      reference: string;
      purpose: "initial_stake" | "tier_upgrade";
      from_tier: TierId | null;
      target_tier: TierId;
      amount_ngn: number;
      status: "initialized" | "success" | "failed" | "needs_reconciliation";
    }>();

  if (!tx) {
    throw new DomainError("Payment reference not found", 404);
  }
  if (tx.status === "success") {
    return { alreadyProcessed: true, purpose: tx.purpose, targetTier: tx.target_tier, memberId: tx.member_id };
  }
  if (tx.status === "needs_reconciliation") {
    return {
      alreadyProcessed: true,
      needsReconciliation: true,
      purpose: tx.purpose,
      targetTier: tx.target_tier,
      memberId: tx.member_id,
    };
  }
  // Allow both 'initialized' AND delayed 'failed' (e.g. Nigerian NIP bank transfer settling after checkout timeout)
  if (tx.status !== "initialized" && tx.status !== "failed") {
    return { alreadyProcessed: true, purpose: tx.purpose, targetTier: tx.target_tier, memberId: tx.member_id };
  }

  // Helper: safely mark needs_reconciliation while checking for concurrent webhook + /verify race that already succeeded
  const markNeedsReconciliationOrSuccess = async (reason: string) => {
    const upd = await db
      .prepare(
        `UPDATE payment_transactions SET status = 'needs_reconciliation', korapay_payload = ?, verified_at = ?
         WHERE id = ? AND status IN ('initialized', 'failed')`,
      )
      .bind(JSON.stringify({ ...verifiedPayload, reconciliation_reason: reason }), nowIso, tx.id)
      .run();
    if ((upd.meta?.changes ?? 0) === 0) {
      const freshTx = await db
        .prepare(`SELECT status FROM payment_transactions WHERE id = ?`)
        .bind(tx.id)
        .first<{ status: string }>();
      if (freshTx?.status === "success") {
        return { alreadyProcessed: true, purpose: tx.purpose, targetTier: tx.target_tier, memberId: tx.member_id };
      }
      return {
        alreadyProcessed: true,
        needsReconciliation: freshTx?.status === "needs_reconciliation",
        purpose: tx.purpose,
        targetTier: tx.target_tier,
        memberId: tx.member_id,
      };
    }
    return {
      alreadyProcessed: false,
      needsReconciliation: true,
      purpose: tx.purpose,
      targetTier: tx.target_tier,
      memberId: tx.member_id,
    };
  };

  const member = await getMemberById(db, tx.member_id);
  if (!member) {
    return markNeedsReconciliationOrSuccess("member_missing");
  }

  const cfg = await getSystemConfig(db);
  const needsElderSlot = tx.target_tier === "elder" && !(member.tier === "elder" && member.status === "active");

  // Validate Elder slot cap BEFORE claiming success (also enforced atomically inside SQL batch below)
  if (needsElderSlot) {
    const used = await getElderSlotsUsed(db);
    if (used >= cfg.rules.elderMaxSlots) {
      return markNeedsReconciliationOrSuccess("elder_cap_reached");
    }
  }

  const payloadJson = JSON.stringify(verifiedPayload);

  if (tx.purpose === "initial_stake") {
    // Only pending_payment accounts can complete initial_stake (blocks refunded/suspended/already-active duplicate refs)
    if (member.status !== "pending_payment") {
      return markNeedsReconciliationOrSuccess(`member_status_${member.status}`);
    }

    const physicalCardStatus = tx.target_tier === "elder" ? "eligible" : "not_applicable";
    const stmts: D1PreparedStatement[] = [];

    // Stmt 0: Atomically activate pending_payment member (with actual paid tx.amount_ngn & atomic Elder cap guard)
    if (needsElderSlot) {
      stmts.push(
        db
          .prepare(
            `UPDATE members
             SET status = 'active',
                 tier = ?,
                 capital_stake_ngn = ?,
                 physical_card_status = ?,
                 activated_at = ?,
                 refund_eligible_at = NULL,
                 updated_at = ?
             WHERE id = ?
               AND status = 'pending_payment'
               AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status IN ('initialized', 'failed'))
               AND (SELECT COUNT(*) FROM members WHERE tier = 'elder' AND status = 'active') < ?`,
          )
          .bind(
            tx.target_tier,
            tx.amount_ngn,
            physicalCardStatus,
            nowIso,
            nowIso,
            member.id,
            tx.id,
            cfg.rules.elderMaxSlots,
          ),
      );
    } else {
      stmts.push(
        db
          .prepare(
            `UPDATE members
             SET status = 'active',
                 tier = ?,
                 capital_stake_ngn = ?,
                 physical_card_status = ?,
                 activated_at = ?,
                 refund_eligible_at = NULL,
                 updated_at = ?
             WHERE id = ?
               AND status = 'pending_payment'
               AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status IN ('initialized', 'failed'))`,
          )
          .bind(
            tx.target_tier,
            tx.amount_ngn,
            physicalCardStatus,
            nowIso,
            nowIso,
            member.id,
            tx.id,
          ),
      );
    }

    // Stmt 1: Mark transaction 'success' ONLY if Stmt 0 activated the member
    stmts.push(
      db
        .prepare(
          `UPDATE payment_transactions
           SET status = 'success', korapay_payload = ?, verified_at = ?
           WHERE id = ? AND status IN ('initialized', 'failed') AND (SELECT changes()) = 1`,
        )
        .bind(payloadJson, nowIso, tx.id),
    );

    // Pre-resolve referral & upline eligibility so the ENTIRE pipeline commits inside this ONE atomic db.batch()
    if (member.referred_by_id) {
      const [referrer, existingRef] = await Promise.all([
        db
          .prepare(
            `SELECT m.id, m.tier, m.status, m.full_name, m.referred_by_id
             FROM members m
             WHERE m.id = ?`,
          )
          .bind(member.referred_by_id)
          .first<{
            id: string;
            tier: TierId;
            status: string;
            full_name: string;
            referred_by_id: string | null;
          }>(),
        db.prepare(`SELECT id FROM referrals WHERE referred_id = ?`).bind(member.id).first<{ id: string }>(),
      ]);

      if (referrer && referrer.status === "active" && !existingRef) {
        const selfCheck = await detectSelfReferral(db, referrer.id, member.id);
        // Solvency guard (C1): cap referral payout at min(referrer.tier, referred.tier)
        const effectiveTier = getEffectiveReferralTier(referrer.tier, tx.target_tier);
        const effTierCfg = cfg.tiers[effectiveTier];
        const combinedRewardNgn =
          effTierCfg.referralInstantCashNgn + effTierCfg.referralActivityCreditsNgn;
        const instantAmount = combinedRewardNgn;
        const activityBonus = 0;
        const activityStatus: "locked" | "released" | "expired" = selfCheck.isSelf ? "expired" : "released";
        const activityReleasedAt = selfCheck.isSelf ? null : nowIso;
        const refId = uid("ref");
        const windowEndsAt = addDaysIso(nowIso, cfg.rules.activityBonusWindowDays ?? 7);
        const paidAs: "cash" | "credits" = selfCheck.isSelf ? "credits" : "cash";

        // Stmt 2: Insert referral row ONLY if Stmt 1 succeeded
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO referrals (
                 id, referrer_id, referred_id, referrer_tier, referred_tier,
                 is_self_referral, self_referral_reason,
                 instant_amount_ngn, instant_paid_as, instant_released_at,
                 activity_bonus_ngn, activity_bonus_status, activity_window_ends_at,
                 activity_bonus_released_at, activity_min_contributions, created_at
               )
               SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
               WHERE (SELECT changes()) = 1`,
            )
            .bind(
              refId,
              referrer.id,
              member.id,
              referrer.tier,
              tx.target_tier,
              selfCheck.isSelf ? 1 : 0,
              selfCheck.reason,
              instantAmount,
              paidAs,
              nowIso,
              activityBonus,
              activityStatus,
              windowEndsAt,
              activityReleasedAt,
              cfg.rules.activityBonusMinContributions ?? 3,
              nowIso,
            ),
        );

        // Stmts 3 & 4: Instant reward (cash or self-guard credits) gated on Stmt 2 inserting 1 row
        if (instantAmount > 0) {
          if (selfCheck.isSelf) {
            stmts.push(
              db
                .prepare(
                  `UPDATE members
                   SET credit_balance_ngn = credit_balance_ngn + ?, updated_at = ?
                   WHERE id = ? AND (SELECT changes()) = 1`,
                )
                .bind(instantAmount, nowIso, referrer.id),
              db
                .prepare(
                  `INSERT INTO credit_ledger (
                     id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
                   )
                   SELECT ?, ?, ?, (SELECT credit_balance_ngn FROM members WHERE id = ?), 'referral_instant_self_guard', ?, ?, ?
                   WHERE (SELECT changes()) = 1`,
                )
                .bind(
                  uid("crl"),
                  referrer.id,
                  instantAmount,
                  referrer.id,
                  refId,
                  `Same-person guard (${selfCheck.reason}) — credits only for ${member.full_name}`,
                  nowIso,
                ),
            );
          } else {
            stmts.push(
              db
                .prepare(
                  `UPDATE members
                   SET cash_balance_ngn = cash_balance_ngn + ?, updated_at = ?
                   WHERE id = ? AND (SELECT changes()) = 1`,
                )
                .bind(instantAmount, nowIso, referrer.id),
              db
                .prepare(
                  `INSERT INTO cash_ledger (
                     id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
                   )
                   SELECT ?, ?, ?, (SELECT cash_balance_ngn FROM members WHERE id = ?), 'referral_instant', ?, ?, ?
                   WHERE (SELECT changes()) = 1`,
                )
                .bind(
                  uid("cl"),
                  referrer.id,
                  instantAmount,
                  referrer.id,
                  refId,
                  `Direct referral cash reward — ${member.full_name} joined as ${cfg.tiers[tx.target_tier].name}`,
                  nowIso,
                ),
            );
          }
        }

        // Stmts 5 & 6: Upline Team Drip inside the SAME atomic batch (requires real cash earned + non-self + active upline)
        if (!selfCheck.isSelf && instantAmount > 0 && referrer.referred_by_id) {
          const uplineLink = await db
            .prepare(
              `SELECT u.id, u.tier
               FROM referrals r_up
               JOIN members u ON u.id = r_up.referrer_id
               WHERE r_up.referred_id = ?
                 AND r_up.referrer_id = ?
                 AND r_up.is_self_referral = 0
                 AND u.status = 'active'`,
            )
            .bind(referrer.id, referrer.referred_by_id)
            .first<{ id: string; tier: TierId }>();

          const dripAmount = uplineLink ? cfg.tiers[uplineLink.tier].teamDripCreditsNgn : 0;
          if (uplineLink && dripAmount > 0) {
            stmts.push(
              db
                .prepare(
                  `INSERT OR IGNORE INTO credit_ledger (
                     id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at
                   )
                   SELECT ?, ?, ?, credit_balance_ngn + ?, 'team_drip', ?, ?, ?
                   FROM members
                   WHERE id = ? AND (SELECT changes()) = 1`,
                )
                .bind(
                  uid("crl"),
                  uplineLink.id,
                  dripAmount,
                  dripAmount,
                  refId,
                  `Team bonus — ${referrer.full_name} earned a referral reward`,
                  nowIso,
                  uplineLink.id,
                ),
              db
                .prepare(
                  `UPDATE members
                   SET credit_balance_ngn = credit_balance_ngn + ?, updated_at = ?
                   WHERE id = ? AND (SELECT changes()) = 1`,
                )
                .bind(dripAmount, nowIso, uplineLink.id),
            );
          }
        }
      }
    }

    const batchResults = await db.batch(stmts);
    const txClaimed = (batchResults[1]?.meta?.changes ?? 0) === 1;
    if (!txClaimed) {
      return markNeedsReconciliationOrSuccess("activation_conflict_or_elder_cap");
    }
  } else {
    // Tier upgrade — requires active member at expected pre-upgrade tier (blocks double-upgrade stake inflation & refunded upgrades)
    if (member.status !== "active" || !tx.from_tier || getTierRank(tx.target_tier) <= getTierRank(member.tier)) {
      return markNeedsReconciliationOrSuccess("upgrade_tier_or_status_mismatch");
    }

    const expectedFromTier = tx.from_tier;
    const newPhysicalCardStatus =
      tx.target_tier === "elder" && member.physical_card_status === "not_applicable"
        ? "eligible"
        : member.physical_card_status;

    const upgradeMemberStmt = needsElderSlot
      ? db
          .prepare(
            `UPDATE members
             SET tier = ?,
                 capital_stake_ngn = capital_stake_ngn + ?,
                 physical_card_status = ?,
                 updated_at = ?
             WHERE id = ?
               AND status = 'active'
               AND tier = ?
               AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status IN ('initialized', 'failed'))
               AND (SELECT COUNT(*) FROM members WHERE tier = 'elder' AND status = 'active') < ?`,
          )
          .bind(
            tx.target_tier,
            tx.amount_ngn,
            newPhysicalCardStatus,
            nowIso,
            member.id,
            expectedFromTier,
            tx.id,
            cfg.rules.elderMaxSlots,
          )
      : db
          .prepare(
            `UPDATE members
             SET tier = ?,
                 capital_stake_ngn = capital_stake_ngn + ?,
                 physical_card_status = ?,
                 updated_at = ?
             WHERE id = ?
               AND status = 'active'
               AND tier = ?
               AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status IN ('initialized', 'failed'))`,
          )
          .bind(tx.target_tier, tx.amount_ngn, newPhysicalCardStatus, nowIso, member.id, expectedFromTier, tx.id);

    const batchResults = await db.batch([
      upgradeMemberStmt,
      db
        .prepare(
          `UPDATE payment_transactions
           SET status = 'success', korapay_payload = ?, verified_at = ?
           WHERE id = ? AND status IN ('initialized', 'failed') AND (SELECT changes()) = 1`,
        )
        .bind(payloadJson, nowIso, tx.id),
    ]);

    if ((batchResults[1]?.meta?.changes ?? 0) === 0) {
      return markNeedsReconciliationOrSuccess("upgrade_conflict_or_elder_cap");
    }
  }

  return { alreadyProcessed: false, purpose: tx.purpose, targetTier: tx.target_tier, memberId: tx.member_id };
}

export async function recordDailyContribution(
  db: D1Database,
  member: MemberMe,
  actionType: ContributionActionType,
  note?: string | null,
  now: Date = new Date(),
): Promise<{
  id: string;
  actionType: ContributionActionType;
  creditsEarnedNgn: number;
  newCreditBalanceNgn: number;
  usedToday: number;
  totalSlotsToday: number;
  thisWeekCount: number;
  weeklyDrawEligible: boolean;
}> {
  if (member.status !== "active") {
    throw new DomainError("Your membership must be active to log daily contributions.", 403);
  }

  const cfg = await getSystemConfig(db);
  const watDate = getWatDateString(now);
  const watWeek = getWatWeekKey(now);
  const nowIso = now.toISOString();
  const baseSlots = cfg.tiers[member.tier].dailySlots;

  const boostRow = await db
    .prepare(`SELECT COALESCE(SUM(extra_slots), 0) AS extra FROM daily_slot_boosts WHERE member_id = ? AND wat_date = ?`)
    .bind(member.id, watDate)
    .first<{ extra: number }>();

  const totalSlotsToday = baseSlots + Number(boostRow?.extra ?? 0);
  const action = cfg.contributionActions[actionType];
  const id = uid("dc");

  // Atomic conditional insert prevents concurrent POSTs from bypassing daily slot limits
  const insertRes = await db
    .prepare(
      `INSERT INTO daily_contributions (id, member_id, action_type, wat_date, wat_week, credits_earned_ngn, note, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM daily_contributions WHERE member_id = ? AND wat_date = ?) < ?`,
    )
    .bind(id, member.id, actionType, watDate, watWeek, action.creditsNgn, note?.trim() || null, nowIso, member.id, watDate, totalSlotsToday)
    .run();

  if ((insertRes.meta?.changes ?? 0) === 0) {
    throw new DomainError(
      `You have completed all ${totalSlotsToday} daily contribution slot${totalSlotsToday === 1 ? "" : "s"} for today. Come back tomorrow or spend ₦${cfg.creditStore.slot_boost.costCreditsNgn.toLocaleString("en-NG")} credits for extra slots.`,
      400,
    );
  }

  const newCreditBalanceNgn = await creditCredits(
    db,
    member.id,
    action.creditsNgn,
    `contribution_${actionType}`,
    id,
    `${action.label} (${watDate})`,
    nowIso,
  );

  const [usedRow, weekRow] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM daily_contributions WHERE member_id = ? AND wat_date = ?`)
      .bind(member.id, watDate)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM daily_contributions WHERE member_id = ? AND wat_week = ?`)
      .bind(member.id, watWeek)
      .first<{ cnt: number }>(),
  ]);

  const thisWeekCount = Number(weekRow?.cnt ?? 0);

  return {
    id,
    actionType,
    creditsEarnedNgn: action.creditsNgn,
    newCreditBalanceNgn,
    usedToday: Number(usedRow?.cnt ?? 1),
    totalSlotsToday,
    thisWeekCount,
    weeklyDrawEligible: false,
  };
}

export async function redeemCredits(
  db: D1Database,
  member: MemberMe,
  itemType: CreditStoreItemType,
  now: Date = new Date(),
): Promise<{
  itemType: CreditStoreItemType;
  costCreditsNgn: number;
  newCreditBalanceNgn: number;
  message: string;
}> {
  if (member.status !== "active") {
    throw new DomainError("Your membership must be active to spend credits.", 403);
  }

  if (itemType !== "slot_boost" && itemType !== "directory_boost") {
    throw new DomainError("Select a valid credit store item.", 400);
  }

  const cfg = await getSystemConfig(db);
  const item = cfg.creditStore[itemType];
  if (!item) {
    throw new DomainError("Select a valid credit store item.", 400);
  }
  const watDate = getWatDateString(now);
  const nowIso = now.toISOString();
  const refId = uid("redeem");

  // Guard balance atomically inside batch with conditional effect statement
  const debitStmt = db
    .prepare(
      `UPDATE members SET credit_balance_ngn = credit_balance_ngn - ?, updated_at = ?
       WHERE id = ? AND credit_balance_ngn >= ?`,
    )
    .bind(item.costCreditsNgn, nowIso, member.id, item.costCreditsNgn);

  const ledgerStmt = db
    .prepare(
      `INSERT INTO credit_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
       SELECT ?, ?, ?, (SELECT credit_balance_ngn FROM members WHERE id = ?), ?, ?, ?, ?
       WHERE (SELECT changes()) = 1`,
    )
    .bind(
      uid("crl"),
      member.id,
      -item.costCreditsNgn,
      member.id,
      `credit_store_${itemType}`,
      refId,
      `${item.name} (${item.effectLabel})`,
      nowIso,
    );

  let effectStmt: D1PreparedStatement;
  let message: string;

  if (itemType === "slot_boost") {
    effectStmt = db
      .prepare(
        `INSERT INTO daily_slot_boosts (id, member_id, wat_date, extra_slots, credits_spent_ngn, created_at)
         SELECT ?, ?, ?, 2, ?, ? WHERE (SELECT changes()) = 1`,
      )
      .bind(refId, member.id, watDate, item.costCreditsNgn, nowIso);
    message = `Added +2 extra daily contribution slots for today.`;
  } else {
    const currentBoost =
      member.directory_boost_until && new Date(member.directory_boost_until).getTime() > now.getTime()
        ? member.directory_boost_until
        : nowIso;
    const boostUntil = addDaysIso(currentBoost, 7);
    effectStmt = db
      .prepare(
        `UPDATE members SET directory_boost_until = ?, directory_listed = 1, updated_at = ?
         WHERE id = ? AND (SELECT changes()) = 1`,
      )
      .bind(boostUntil, nowIso, member.id);
    message = `Your shop listing is now featured at the top of Member Shops for 7 more days.`;
  }

  const results = await db.batch([debitStmt, ledgerStmt, effectStmt]);
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    throw new DomainError("You do not have enough credits for this item yet.", 400);
  }

  const updated = await db
    .prepare(`SELECT credit_balance_ngn FROM members WHERE id = ?`)
    .bind(member.id)
    .first<{ credit_balance_ngn: number }>();

  return {
    itemType,
    costCreditsNgn: item.costCreditsNgn,
    newCreditBalanceNgn: Number(updated?.credit_balance_ngn ?? 0),
    message,
  };
}

export async function createPayoutRequest(
  db: D1Database,
  member: MemberMe,
  amountNgn: number,
  now: Date = new Date(),
) {
  if (member.status !== "active") {
    throw new DomainError("Your membership must be active to withdraw cash.", 403);
  }
  const cfg = await getSystemConfig(db);
  const rounded = Math.floor(amountNgn);
  if (!Number.isFinite(rounded) || rounded < cfg.rules.minPayoutNgn) {
    throw new DomainError(`Minimum withdrawal is ₦${cfg.rules.minPayoutNgn.toLocaleString("en-NG")}.`, 400);
  }
  if (!member.bank_verified || !member.bank_code || !member.account_number || !member.account_name) {
    throw new DomainError("Please verify your Nigerian bank account before requesting a withdrawal.", 400);
  }

  const nowIso = now.toISOString();
  const id = uid("pay");
  const korapayReference = `CAP-PAY-${generateSecureToken(6).toUpperCase()}`;
  const requiresReview = rounded > cfg.rules.manualReviewThresholdNgn ? 1 : 0;
  const status = requiresReview ? "pending_review" : "queued_wednesday";
  const scheduledBatchDate = getNextWednesdayWat(now);

  const results = await db.batch([
    db
      .prepare(
        `UPDATE members SET cash_balance_ngn = cash_balance_ngn - ?, updated_at = ?
         WHERE id = ? AND cash_balance_ngn >= ?`,
      )
      .bind(rounded, nowIso, member.id, rounded),
    db
      .prepare(
        `INSERT INTO cash_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
         SELECT ?, ?, ?, (SELECT cash_balance_ngn FROM members WHERE id = ?), 'payout_request', ?, ?, ?
         WHERE (SELECT changes()) = 1`,
      )
      .bind(
        uid("cl"),
        member.id,
        -rounded,
        member.id,
        id,
        requiresReview
          ? `Withdrawal (>₦${cfg.rules.manualReviewThresholdNgn.toLocaleString("en-NG")} review, 24–48 hrs) — ${member.bank_name} ${member.account_number}`
          : `Wednesday ${scheduledBatchDate} payday — ${member.bank_name} ${member.account_number}`,
        nowIso,
      ),
    db
      .prepare(
        `INSERT INTO payout_requests (
           id, member_id, amount_ngn, bank_code, bank_name, account_number, account_name,
           status, requires_manual_review, scheduled_batch_date, korapay_reference, created_at
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT changes()) = 1`,
      )
      .bind(
        id,
        member.id,
        rounded,
        member.bank_code,
        member.bank_name || member.bank_code,
        member.account_number,
        member.account_name,
        status,
        requiresReview,
        scheduledBatchDate,
        korapayReference,
        nowIso,
      ),
  ]);

  if ((results[0]?.meta?.changes ?? 0) === 0) {
    throw new DomainError("Your withdrawable cash balance is not enough for this amount.", 400);
  }

  return {
    id,
    amountNgn: rounded,
    status,
    requiresManualReview: Boolean(requiresReview),
    scheduledBatchDate,
    korapayReference,
  };
}

export async function getGrowthLockEligibility(
  db: D1Database,
  member: MemberMe,
): Promise<{ eligible: boolean; reason: string; verifiedReferrals: number; drawWins: number }> {
  const refRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM referrals r
       JOIN members rm ON rm.id = r.referred_id
       WHERE r.referrer_id = ? AND r.is_self_referral = 0 AND rm.status = 'active'`,
    )
    .bind(member.id)
    .first<{ cnt: number }>();

  const cfg = await getSystemConfig(db);
  const verifiedReferrals = Number(refRow?.cnt ?? 0);
  const minRefs = cfg.tiers[member.tier].growthLockMinReferrals;

  if (minRefs === 0) {
    return {
      eligible: true,
      reason: `${cfg.tiers[member.tier].name} members qualify right away.`,
      verifiedReferrals,
      drawWins: 0,
    };
  }
  if (verifiedReferrals >= minRefs) {
    return {
      eligible: true,
      reason: `Eligible with ${verifiedReferrals} verified friend${verifiedReferrals === 1 ? "" : "s"} invited.`,
      verifiedReferrals,
      drawWins: 0,
    };
  }
  return {
    eligible: false,
    reason: `${cfg.tiers[member.tier].name} tier opens Growth Lock at ${minRefs}+ verified referral${minRefs === 1 ? "" : "s"} (you have ${verifiedReferrals}).`,
    verifiedReferrals,
    drawWins: 0,
  };
}

export async function createGrowthLock(
  db: D1Database,
  member: MemberMe,
  principalNgn: number,
  now: Date = new Date(),
) {
  if (member.status !== "active") {
    throw new DomainError("Your membership must be active to use Growth Lock.", 403);
  }
  const eligibility = await getGrowthLockEligibility(db, member);
  if (!eligibility.eligible) {
    throw new DomainError(eligibility.reason, 403);
  }

  const cfg = await getSystemConfig(db);
  const rounded = Math.floor(principalNgn);
  if (!Number.isFinite(rounded) || rounded < cfg.rules.minGrowthLockNgn) {
    throw new DomainError(`Minimum Growth Lock is ₦${cfg.rules.minGrowthLockNgn.toLocaleString("en-NG")}.`, 400);
  }

  const nowIso = now.toISOString();
  const unlocksAt = addDaysIso(nowIso, cfg.rules.growthLockDays);
  const bonusCreditsNgn = Math.round(rounded * cfg.rules.growthLockBonusRate);
  const bonusPct = Math.round(cfg.rules.growthLockBonusRate * 100);
  const lockId = uid("gl");

  const results = await db.batch([
    db
      .prepare(
        `UPDATE members
         SET cash_balance_ngn = cash_balance_ngn - ?,
             locked_cash_ngn = locked_cash_ngn + ?,
             credit_balance_ngn = credit_balance_ngn + ?,
             updated_at = ?
         WHERE id = ? AND cash_balance_ngn >= ?`,
      )
      .bind(rounded, rounded, bonusCreditsNgn, nowIso, member.id, rounded),
    db
      .prepare(
        `INSERT INTO cash_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
         SELECT ?, ?, ?, (SELECT cash_balance_ngn FROM members WHERE id = ?), 'growth_lock', ?, ?, ?
         WHERE (SELECT changes()) = 1`,
      )
      .bind(uid("cl"), member.id, -rounded, member.id, lockId, `Optional ${cfg.rules.growthLockDays}-day Growth Lock (returns ${unlocksAt.slice(0, 10)})`, nowIso),
    db
      .prepare(
        `INSERT INTO growth_locks (id, member_id, principal_ngn, bonus_credits_ngn, status, locked_at, unlocks_at, created_at)
         SELECT ?, ?, ?, ?, 'active', ?, ?, ? WHERE (SELECT changes()) = 1`,
      )
      .bind(lockId, member.id, rounded, bonusCreditsNgn, nowIso, unlocksAt, nowIso),
    db
      .prepare(
        `INSERT INTO credit_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at)
         SELECT ?, ?, ?, (SELECT credit_balance_ngn FROM members WHERE id = ?), 'growth_lock_bonus', ?, ?, ?
         WHERE (SELECT changes()) = 1`,
      )
      .bind(
        uid("crl"),
        member.id,
        bonusCreditsNgn,
        member.id,
        lockId,
        `+${bonusPct}% Growth Lock bonus credits on ₦${rounded.toLocaleString("en-NG")}`,
        nowIso,
      ),
  ]);

  if ((results[0]?.meta?.changes ?? 0) === 0) {
    throw new DomainError("Your withdrawable cash balance is not enough for this lock.", 400);
  }

  return {
    id: lockId,
    principalNgn: rounded,
    bonusCreditsNgn,
    unlocksAt,
  };
}
