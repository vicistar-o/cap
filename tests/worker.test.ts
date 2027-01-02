import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/worker/index";
import { hmacSha256Hex } from "../src/worker/lib/crypto";
import { runDailyMaturityJob, runWednesdayPayoutBatch } from "../src/worker/lib/jobs";
import {
  activateOrUpgradeMemberFromPayment,
  createGrowthLock,
  createPayoutRequest,
  getMemberById,
  recordDailyContribution,
  redeemCredits,
} from "../src/worker/lib/ledger";

/** Real SQLite D1-compatible adapter with genuine BEGIN/COMMIT/ROLLBACK batch() semantics */
function createTestD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(resolve("migrations/0001_initial_schema.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0002_seed_launch_circle.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0003_security_and_indexes.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0004_signup_profile_fields.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0005_system_config.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0006_password_reset_tokens.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0007_activation_flow.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0008_funnel_telemetry.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0009_nigerian_banks.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0010_referral_hardening.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0011_referral_polish.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0012_combine_referral_rewards.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0013_admin_user_management.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0014_meta_tracking.sql"), "utf8"));
  sqlite.exec(readFileSync(resolve("migrations/0015_starter_anchor_price.sql"), "utf8"));

  type StmtInternals = { __sql: string; __params: unknown[] };

  const makeStatement = (sql: string, params: unknown[] = []) => ({
    __sql: sql,
    __params: params,
    bind: (...bound: unknown[]) => makeStatement(sql, bound),
    async first<T = Record<string, unknown>>() {
      const row = sqlite.prepare(sql).get(...(params as (string | number | null)[])) as T | undefined;
      return row ?? null;
    },
    async all<T = Record<string, unknown>>() {
      const rows = sqlite.prepare(sql).all(...(params as (string | number | null)[])) as T[];
      return { results: rows, success: true, meta: {} };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...(params as (string | number | null)[]));
      return { success: true, meta: { changes: Number(info.changes ?? 0) } };
    },
  });

  return {
    sqlite,
    db: {
      prepare: (sql: string) => makeStatement(sql),
      exec: async (sql: string) => {
        sqlite.exec(sql);
        return { count: 1, duration: 0 };
      },
      batch: async (stmts: D1PreparedStatement[]) => {
        sqlite.exec("BEGIN");
        try {
          const out = [];
          for (const raw of stmts) {
            const s = raw as unknown as StmtInternals;
            const info = sqlite.prepare(s.__sql).run(...(s.__params as (string | number | null)[]));
            out.push({ results: [], success: true, meta: { changes: Number(info.changes ?? 0) } });
          }
          sqlite.exec("COMMIT");
          return out;
        } catch (err) {
          sqlite.exec("ROLLBACK");
          throw err;
        }
      },
    } as unknown as D1Database,
  };
}

function makeTestEnv(db: D1Database): Env {
  return {
    DB: db,
    APP_NAME: "Community Agent Program",
    KORAPAY_BASE_URL: "https://api.korapay.com/merchant/api/v1",
    KORAPAY_PAYOUT_LIVE: "true",
    KORAPAY_PUBLIC_KEY: "",
    KORAPAY_SECRET_KEY: "",
    SESSION_PEPPER: "",
    ASSETS: {
      fetch: async () => new Response("<!doctype html><html><body>SPA</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    } as unknown as Fetcher,
  };
}

const dummyCtx = {
  waitUntil: (p: Promise<unknown>) => void p,
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

describe("CAP Hardened Ledger, Security, Anti-Fraud, Payout & API Tests", () => {
  let d1: ReturnType<typeof createTestD1>;
  let env: Env;

  beforeEach(() => {
    d1 = createTestD1();
    env = makeTestEnv(d1.db);
  });

  it("enforces one phone = one ID, PIN rate-limit lockout, and logs in seeded Elder Babatunde", async () => {
    const healthRes = await worker.fetch(new Request("http://localhost/api/health"), env, dummyCtx);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(healthRes.headers.get("Referrer-Policy")).toBe("no-referrer");

    // Duplicate active phone join rejected
    const dupRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08030000001",
          password: "wrongPassword1",
          fullName: "Duplicate Test",
          ageBracket: "51-59",
          cityState: "Lagos",
          circleType: "community",
          tier: "starter",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(dupRes.status).toBe(409);

    // 5 consecutive wrong password attempts trigger 429 lockout
    for (let i = 0; i < 5; i++) {
      const badLogin = await worker.fetch(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: "08030000002", password: "wrongPassword" }),
        }),
        env,
        dummyCtx,
      );
      expect(badLogin.status).toBe(401);
    }
    const lockedRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000002", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    expect(lockedRes.status).toBe(429);

    // Seeded Operator/Elder login with existing 4-char password "5151" still works
    const loginRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "0803 000 0001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { member: { role: string; tier: string } };
    expect(loginJson.member.role).toBe("operator");
    expect(loginJson.member.tier).toBe("elder");
  });

  it("supports decoupled mobile-first signup (no email, no payment), blocks overwrite & payment PII leak", async () => {
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08091112233",
          password: "MamaFunke2026",
          fullName: "Mama Funke",
          gender: "female",
          birthYear: 1964,
          birthMonth: 6,
          stateOfResidence: "Oyo",
          referralCode: "FOLAKE-IB",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const joinJson = (await joinRes.json()) as {
      payment: null;
      member: {
        email: string | null;
        gender: string | null;
        birth_year: number | null;
        birth_month: number | null;
        state_of_residence: string | null;
        age_bracket: string;
        city_state: string;
      };
    };
    expect(joinJson.payment).toBeNull();
    expect(joinJson.member.email).toBeNull();
    expect(joinJson.member.gender).toBe("female");
    expect(joinJson.member.birth_year).toBe(1964);
    expect(joinJson.member.birth_month).toBe(6);
    expect(joinJson.member.state_of_residence).toBe("Oyo");
    expect(joinJson.member.age_bracket).toBe("60-69");
    expect(joinJson.member.city_state).toBe("Oyo");

    const cookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    // Change password endpoint works with alphanumeric passwords
    const chgRes = await worker.fetch(
      new Request("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ currentPassword: "MamaFunke2026", newPassword: "NewPassword99" }),
      }),
      env,
      dummyCtx,
    );
    expect(chgRes.status).toBe(200);

    const reloginBad = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08091112233", password: "MamaFunke2026" }),
      }),
      env,
      dummyCtx,
    );
    expect(reloginBad.status).toBe(401);

    const reloginOk = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08091112233", password: "NewPassword99" }),
      }),
      env,
      dummyCtx,
    );
    expect(reloginOk.status).toBe(200);

    // Newly signed-up member can access dashboard immediately
    const dashRes = await worker.fetch(
      new Request("http://localhost/api/member/dashboard", { headers: { Cookie: cookie } }),
      env,
      dummyCtx,
    );
    expect(dashRes.status).toBe(200);

    // Second /join with same pending_payment phone MUST fail (no hijack!)
    const hijackRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08091112233",
          password: "attackerPassword",
          fullName: "Attacker",
          gender: "male",
          birthYear: 1970,
          birthMonth: 1,
          stateOfResidence: "Lagos",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(hijackRes.status).toBe(409);

    // Payment init requires a verified bank account first (closes delayed self-referral bypass!)
    const unverifiedInitRes = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    expect(unverifiedInitRes.status).toBe(400);

    // Once bank is verified, payment init succeeds
    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '058', bank_name = 'GTBank', account_number = '0911223344', account_name = 'FUNKE TEST', bank_verified = 1 WHERE phone_e164 = '+2348091112233'`,
      )
      .run();

    const initPayRes = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    expect(initPayRes.status).toBe(200);
    const payJson = (await initPayRes.json()) as { reference: string };

    // Payment simulation route has been completely removed
    const simRes = await worker.fetch(
      new Request("http://localhost/api/payments/dev-simulate-success", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ reference: payJson.reference }),
      }),
      env,
      dummyCtx,
    );
    expect(simRes.status).toBe(404);

    // Protected member & operator routes strictly enforced
    const unauthDash = await worker.fetch(new Request("http://localhost/api/member/dashboard"), env, dummyCtx);
    expect(unauthDash.status).toBe(401);

    const nonOpRes = await worker.fetch(
      new Request("http://localhost/api/operator/overview", { headers: { Cookie: cookie } }),
      env,
      dummyCtx,
    );
    expect(nonOpRes.status).toBe(403);

    // Unauthenticated verify returns 401 (no PII leak!)
    const unauthVerify = await worker.fetch(
      new Request(`http://localhost/api/payments/verify/${payJson.reference}`),
      env,
      dummyCtx,
    );
    expect(unauthVerify.status).toBe(401);

    // Authenticated owner verify returns NO member PII object
    const ownerVerify = await worker.fetch(
      new Request(`http://localhost/api/payments/verify/${payJson.reference}`, {
        headers: { Cookie: cookie },
      }),
      env,
      dummyCtx,
    );
    const verifyJson = (await ownerVerify.json()) as Record<string, unknown>;
    expect(verifyJson.member).toBeUndefined();
  });

  it("handles atomic join -> payment init -> activation -> combined direct cash -> team bonus (no split Day-7 bonus)", async () => {
    const folakeBefore = (await getMemberById(d1.db, "m-folake-0002"))!;
    const babaBefore = (await getMemberById(d1.db, "m-babatunde-0001"))!;

    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08091112234",
          password: "KemiPassword1",
          fullName: "Mrs. Kemi Adewale",
          gender: "female",
          birthYear: 1970,
          birthMonth: 3,
          stateOfResidence: "Oyo",
          referralCode: "FOLAKE-IB",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const joinJson = (await joinRes.json()) as { member: { id: string }; payment: null };
    expect(joinJson.payment).toBeNull();
    const kemiCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    // Verify Kemi's bank account before payment init (matches ActivationFlow Step 2 -> Step 4)
    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '033', bank_name = 'UBA', account_number = '2099887766', account_name = 'KEMI ADEWALE', bank_verified = 1 WHERE id = ?`,
      )
      .run(joinJson.member.id);

    const payRes = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: kemiCookie },
        body: JSON.stringify({ tier: "elder" }),
      }),
      env,
      dummyCtx,
    );
    expect(payRes.status).toBe(200);
    const payJson = (await payRes.json()) as { reference: string };

    const act1 = await activateOrUpgradeMemberFromPayment(
      d1.db,
      payJson.reference,
      { simulated: true },
      "2026-12-28T10:00:00.000Z",
    );
    expect(act1.alreadyProcessed).toBe(false);

    // Strictly idempotent retry
    const act2 = await activateOrUpgradeMemberFromPayment(d1.db, payJson.reference, { simulated: true });
    expect(act2.alreadyProcessed).toBe(true);

    const folakeAfter = (await getMemberById(d1.db, "m-folake-0002"))!;
    const babaAfter = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    // Elder Folake -> Elder Kemi: min(elder, elder) = elder -> ₦18,000 direct cash immediately + ₦1,000 upline team bonus
    expect(folakeAfter.cash_balance_ngn - folakeBefore.cash_balance_ngn).toBe(18000);
    expect(babaAfter.credit_balance_ngn - babaBefore.credit_balance_ngn).toBe(1000);

    const refRow = d1.sqlite
      .prepare(`SELECT instant_amount_ngn, activity_bonus_ngn, activity_bonus_status FROM referrals WHERE referred_id = ?`)
      .get(joinJson.member.id) as { instant_amount_ngn: number; activity_bonus_ngn: number; activity_bonus_status: string };
    expect(refRow.instant_amount_ngn).toBe(18000);
    expect(refRow.activity_bonus_ngn).toBe(0);
    expect(refRow.activity_bonus_status).toBe("released");

    // Daily contributions work normally; maturity job does NOT release extra split bonus credits
    const kemi = (await getMemberById(d1.db, joinJson.member.id))!;
    await recordDailyContribution(d1.db, kemi, "checkin", null, new Date("2026-12-28T11:00:00Z"));
    await recordDailyContribution(d1.db, kemi, "share", null, new Date("2026-12-29T10:00:00Z"));
    await recordDailyContribution(d1.db, kemi, "refer_action", null, new Date("2026-12-30T10:00:00Z"));

    const mat = await runDailyMaturityJob(d1.db, new Date("2027-01-05T10:00:00Z"));
    expect(mat.releasedBonuses).toBe(0);
    expect(mat.expiredBonuses).toBe(0);
    const folakeMatured = (await getMemberById(d1.db, "m-folake-0002"))!;
    expect(folakeMatured.credit_balance_ngn).toBe(folakeAfter.credit_balance_ngn);
  });

  it("enforces self-referral guard, payout thresholds, and growth lock eligibility", async () => {
    const babaBefore = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    const nowIso = "2026-12-28T10:00:00.000Z";
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
           bank_code, bank_name, account_number, account_name, bank_verified, created_at, updated_at
         ) VALUES ('m-self-test', 'CAP-SELF-1', '+2348099990000', 'x', 'Second Phone', '51-59', 'Lagos', 'community',
                   'starter', 'pending_payment', 'member', 0, 'SELF-01', 'm-babatunde-0001',
                   '058', 'GTBank', '0123456789', 'BABATUNDE OKAFOR', 1, ?, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO payment_transactions (id, member_id, reference, purpose, target_tier, amount_ngn, status, created_at)
         VALUES ('ptx-self', 'm-self-test', 'CAP-SELF-REF', 'initial_stake', 'starter', 15000, 'initialized', ?)`,
      )
      .run(nowIso);

    await activateOrUpgradeMemberFromPayment(d1.db, "CAP-SELF-REF", {}, nowIso);
    const babaAfter = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    // Self-referral earns credits only (never cash) AND capped at min(elder, starter) = starter ₦6,000
    expect(babaAfter.cash_balance_ngn).toBe(babaBefore.cash_balance_ngn);
    expect(babaAfter.credit_balance_ngn - babaBefore.credit_balance_ngn).toBe(6000);

    // Payout threshold & manual review
    await expect(createPayoutRequest(d1.db, babaAfter, 1500)).rejects.toThrow(/Minimum withdrawal/);
    const p1 = await createPayoutRequest(d1.db, babaAfter, 10000);
    expect(p1.status).toBe("queued_wednesday");
    const p2 = await createPayoutRequest(d1.db, babaAfter, 25000);
    expect(p2.status).toBe("pending_review");

    // Without live Korapay secret key, payout batch refuses to fake-settle payouts
    await expect(runWednesdayPayoutBatch(d1.db, env, { forceAllQueued: true })).rejects.toThrow(/Live Korapay/);

    // With live Korapay secret key, payout batch claims & dispatches to Korapay (mocked fetch)
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: true, data: { reference: p1.korapayReference, status: "processing" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;
    try {
      env.KORAPAY_SECRET_KEY = "sk_test_live_dispatch";
      const batch = await runWednesdayPayoutBatch(d1.db, env, { forceAllQueued: true });
      expect(batch.processingCount).toBe(1);
      expect(batch.paidCount).toBe(0);
    } finally {
      globalThis.fetch = origFetch;
      env.KORAPAY_SECRET_KEY = "";
    }

    // Growth lock eligibility guard
    const grace = (await getMemberById(d1.db, "m-grace-0007"))!;
    await expect(createGrowthLock(d1.db, grace, 2000)).rejects.toThrow(/3\+ verified/);
  });

  it("redeems credits atomically, rejects removed draw routes & draw_entry, and guards Korapay webhooks against double-refund", async () => {
    const baba = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    const r = await redeemCredits(d1.db, baba, "slot_boost", new Date("2026-12-28T10:00:00Z"));
    expect(r.costCreditsNgn).toBe(500);

    // Removed draw_entry redemption is rejected cleanly
    await expect(
      redeemCredits(d1.db, baba, "draw_entry" as never, new Date("2026-12-28T10:00:00Z")),
    ).rejects.toThrow(/valid credit store item/);

    // Removed public draws route returns 404; unauthenticated overview returns 401 (no public financial/payout leak)
    const draws404 = await worker.fetch(new Request("http://localhost/api/public/draws"), env, dummyCtx);
    expect(draws404.status).toBe(404);
    const unauthOv = await worker.fetch(new Request("http://localhost/api/public/overview"), env, dummyCtx);
    expect(unauthOv.status).toBe(401);
    const babaLoginRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const babaOvCookie = babaLoginRes.headers.get("Set-Cookie")!.split(";")[0];
    const pubOv = (await (
      await worker.fetch(
        new Request("http://localhost/api/public/overview", { headers: { Cookie: babaOvCookie } }),
        env,
        dummyCtx,
      )
    ).json()) as { latestWeeklyWinners: unknown[]; totals: { totalDrawPrizesPaidNgn: number } };
    expect(pubOv.latestWeeklyWinners).toEqual([]);
    expect(pubOv.totals.totalDrawPrizesPaidNgn).toBe(0);

    const babaUpdated = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    await recordDailyContribution(d1.db, babaUpdated, "checkin", null, new Date("2026-12-28T10:00:00Z"));
    await recordDailyContribution(d1.db, babaUpdated, "share", null, new Date("2026-12-28T10:05:00Z"));
    await recordDailyContribution(d1.db, babaUpdated, "refer_action", null, new Date("2026-12-28T10:10:00Z"));

    // Invalid webhook signature rejected
    const secret = "test_secret_webhook_key";
    env.KORAPAY_SECRET_KEY = secret;
    const badRes = await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": "bad-sig" },
        body: JSON.stringify({ event: "charge.success", data: { reference: "X" } }),
      }),
      env,
      dummyCtx,
    );
    expect(badRes.status).toBe(401);

    // transfer.failed on already-paid payout MUST NOT refund cash
    const folakeBefore = (await getMemberById(d1.db, "m-folake-0002"))!;
    const paidRefData = { reference: "CAP-PAY-SEED-002", status: "failed", amount: 12000, currency: "NGN" };
    const paidSig = await hmacSha256Hex(JSON.stringify(paidRefData), secret);
    await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": paidSig },
        body: JSON.stringify({ event: "transfer.failed", data: paidRefData }),
      }),
      env,
      dummyCtx,
    );
    const folakeAfter = (await getMemberById(d1.db, "m-folake-0002"))!;
    expect(folakeAfter.cash_balance_ngn).toBe(folakeBefore.cash_balance_ngn);

    // transfer.failed on a processing withdrawal MUST restore member cash_balance_ngn
    const pendingPayout = await createPayoutRequest(d1.db, folakeAfter, 5000);
    const afterDebit = (await getMemberById(d1.db, "m-folake-0002"))!;
    expect(afterDebit.cash_balance_ngn).toBe(folakeAfter.cash_balance_ngn - 5000);
    const failData = { reference: pendingPayout.korapayReference, status: "failed", amount: 5000, currency: "NGN" };
    const failSig = await hmacSha256Hex(JSON.stringify(failData), secret);
    const failWhRes = await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": failSig },
        body: JSON.stringify({ event: "transfer.failed", data: failData }),
      }),
      env,
      dummyCtx,
    );
    expect(failWhRes.status).toBe(200);
    expect((await getMemberById(d1.db, "m-folake-0002"))!.cash_balance_ngn).toBe(folakeAfter.cash_balance_ngn);

    // Removed 90-day capital refund endpoints return 404 even when authenticated
    const loginRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const babaCookie = loginRes.headers.get("Set-Cookie")!.split(";")[0];
    const removedMemberRes = await worker.fetch(
      new Request("http://localhost/api/member/refund-request", {
        method: "POST",
        headers: { Cookie: babaCookie },
      }),
      env,
      dummyCtx,
    );
    expect(removedMemberRes.status).toBe(404);

    const removedOpRes = await worker.fetch(
      new Request("http://localhost/api/operator/refunds/ref-removed-1/process", {
        method: "POST",
        headers: { Cookie: babaCookie },
      }),
      env,
      dummyCtx,
    );
    expect(removedOpRes.status).toBe(404);

    // Removed operator draw routes & draw_entry redeem rejected
    const removedDrawRun = await worker.fetch(
      new Request("http://localhost/api/operator/draws/run", {
        method: "POST",
        headers: { Cookie: babaCookie },
      }),
      env,
      dummyCtx,
    );
    expect(removedDrawRun.status).toBe(404);
    const removedDrawExec = await worker.fetch(
      new Request("http://localhost/api/operator/draws/execute", {
        method: "POST",
        headers: { Cookie: babaCookie },
      }),
      env,
      dummyCtx,
    );
    expect(removedDrawExec.status).toBe(404);
    const removedDrawRedeem = await worker.fetch(
      new Request("http://localhost/api/member/credits/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: babaCookie },
        body: JSON.stringify({ itemType: "draw_entry" }),
      }),
      env,
      dummyCtx,
    );
    expect(removedDrawRedeem.status).toBe(400);

    const walletRes = await worker.fetch(
      new Request("http://localhost/api/member/wallet", { headers: { Cookie: babaCookie } }),
      env,
      dummyCtx,
    );
    expect(walletRes.status).toBe(200);
    const walletJson = (await walletRes.json()) as { refund?: unknown; refunds?: unknown };
    expect(walletJson.refund).toBeUndefined();
    expect(walletJson.refunds).toBeUndefined();
  });

  it("generates unique name-based referral codes with zero collisions under concurrent signups", async () => {
    // Pre-seed VICTOR2 manually to prove retry skips pre-existing codes safely too
    const nowIso = "2026-12-28T10:00:00.000Z";
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, created_at, updated_at
         ) VALUES ('m-preseed-v2', 'CAP-PRE-2', '+2348097770099', 'x', 'Preseeded Victor', '51-59', 'Lagos', 'community',
                   'starter', 'active', 'member', 0, 'VICTOR2', ?, ?)`,
      )
      .run(nowIso, nowIso);

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        worker.fetch(
          new Request("http://localhost/api/auth/join", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              phone: `080755500${String(idx + 10).padStart(2, "0")}`,
              password: "VictorPassword1",
              fullName: "Victor",
              gender: "male",
              birthYear: 1965,
              birthMonth: 4,
              stateOfResidence: "Delta",
            }),
          }),
          env,
          dummyCtx,
        ),
      ),
    );

    const codes: string[] = [];
    for (const res of responses) {
      expect(res.status).toBe(201);
      const json = (await res.json()) as { member: { referral_code: string } };
      codes.push(json.member.referral_code);
    }

    // All 12 codes must be strictly unique, uppercase, start with VICTOR, include bare VICTOR, and never duplicate VICTOR2
    expect(new Set(codes).size).toBe(12);
    expect(codes).toContain("VICTOR");
    expect(codes).not.toContain("VICTOR2");
    for (const code of codes) {
      expect(code).toMatch(/^VICTOR\d*$/);
    }
  });

  it("loads and updates all money rules atomically in D1 system_config (operator-only)", async () => {
    // Unauthenticated /api/public/config exposes ONLY metaTracking + publicBaseUrl (no tiers/rules/MLM economics)
    const pubOnlyRes = await worker.fetch(new Request("http://localhost/api/public/config"), env, dummyCtx);
    expect(pubOnlyRes.status).toBe(200);
    const pubOnly = (await pubOnlyRes.json()) as Record<string, unknown>;
    expect(pubOnly.tiers).toBeUndefined();
    expect(pubOnly.rules).toBeUndefined();
    expect(pubOnly.activationFlow).toBeUndefined();
    expect(pubOnly.metaTracking).toBeDefined();

    // Unauthenticated /api/member/config is guarded (401)
    const unauthMemberCfg = await worker.fetch(new Request("http://localhost/api/member/config"), env, dummyCtx);
    expect(unauthMemberCfg.status).toBe(401);

    // Log in as seeded operator Babatunde to inspect authenticated /api/member/config
    const initLogin = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const initCookie = initLogin.headers.get("Set-Cookie")!.split(";")[0];

    const pubBefore = await worker.fetch(
      new Request("http://localhost/api/member/config", { headers: { Cookie: initCookie } }),
      env,
      dummyCtx,
    );
    expect(pubBefore.status).toBe(200);
    const cfgBefore = (await pubBefore.json()) as {
      rules: { minPayoutNgn: number; elderMaxSlots: number };
      activationFlow: { anchorPriceNgn: number };
      tiers: {
        starter: {
          stakeNgn: number;
          referralInstantCashNgn: number;
          referralActivityCreditsNgn: number;
          stakeFlowDrawPct: number;
          stakeFlowReservePct: number;
          stakeFlowOpsPct: number;
        };
        agent: { stakeNgn: number };
        elder: { stakeNgn: number };
      };
    };
    expect(cfgBefore.tiers.starter.stakeNgn).toBe(11000);
    expect(cfgBefore.tiers.agent.stakeNgn).toBe(45000);
    expect(cfgBefore.tiers.elder.stakeNgn).toBe(90000);
    expect(cfgBefore.activationFlow.anchorPriceNgn).toBe(15000);
    expect(cfgBefore.tiers.starter.referralInstantCashNgn).toBe(6000);
    expect(cfgBefore.tiers.starter.referralActivityCreditsNgn).toBe(0);
    expect(cfgBefore.tiers.starter.stakeFlowDrawPct).toBe(0);
    expect(cfgBefore.tiers.starter.stakeFlowReservePct).toBe(80);
    expect(cfgBefore.tiers.starter.stakeFlowOpsPct).toBe(20);
    expect(cfgBefore.rules.minPayoutNgn).toBe(2000);

    // Unauthenticated operator config denied
    const unauth = await worker.fetch(new Request("http://localhost/api/operator/config"), env, dummyCtx);
    expect(unauth.status).toBe(401);

    // Sign in as operator
    const loginRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const opCookie = loginRes.headers.get("Set-Cookie")!.split(";")[0];

    const opGet = await worker.fetch(
      new Request("http://localhost/api/operator/config", { headers: { Cookie: opCookie } }),
      env,
      dummyCtx,
    );
    expect(opGet.status).toBe(200);
    const fullCfg = (await opGet.json()) as Record<string, Record<string, unknown>>;

    // Reject invalid split sum != 100%
    const badCfg = structuredClone(fullCfg) as {
      tiers: { starter: { stakeFlowDrawPct: number } };
    };
    badCfg.tiers.starter.stakeFlowDrawPct = 90;
    const badRes = await worker.fetch(
      new Request("http://localhost/api/operator/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify(badCfg),
      }),
      env,
      dummyCtx,
    );
    expect(badRes.status).toBe(400);

    // Save valid update (starter stake -> 12000, anchor price -> 0, min payout -> 3000)
    const nextCfg = structuredClone(fullCfg) as {
      rules: { minPayoutNgn: number };
      activationFlow: { anchorPriceNgn: number };
      tiers: { starter: { stakeNgn: number } };
    };
    nextCfg.tiers.starter.stakeNgn = 12000;
    nextCfg.activationFlow.anchorPriceNgn = 0;
    nextCfg.rules.minPayoutNgn = 3000;
    const saveRes = await worker.fetch(
      new Request("http://localhost/api/operator/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify(nextCfg),
      }),
      env,
      dummyCtx,
    );
    expect(saveRes.status).toBe(200);

    // Authenticated member config immediately reflects DB update
    const pubAfter = (await (
      await worker.fetch(
        new Request("http://localhost/api/member/config", { headers: { Cookie: opCookie } }),
        env,
        dummyCtx,
      )
    ).json()) as {
      rules: { minPayoutNgn: number };
      activationFlow: { anchorPriceNgn: number };
      tiers: { starter: { stakeNgn: number } };
    };
    expect(pubAfter.tiers.starter.stakeNgn).toBe(12000);
    expect(pubAfter.activationFlow.anchorPriceNgn).toBe(0);
    expect(pubAfter.rules.minPayoutNgn).toBe(3000);

    // Updating anchor price to a positive amount also persists cleanly
    nextCfg.activationFlow.anchorPriceNgn = 18000;
    const saveRes2 = await worker.fetch(
      new Request("http://localhost/api/operator/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify(nextCfg),
      }),
      env,
      dummyCtx,
    );
    expect(saveRes2.status).toBe(200);
    const pubAfter2 = (await (
      await worker.fetch(
        new Request("http://localhost/api/member/config", { headers: { Cookie: opCookie } }),
        env,
        dummyCtx,
      )
    ).json()) as { activationFlow: { anchorPriceNgn: number } };
    expect(pubAfter2.activationFlow.anchorPriceNgn).toBe(18000);
  });

  it("resets password via phone + birth year/month with no enumeration, rate limit, single-use token, and session revocation", async () => {
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08123334455",
          password: "OldPassword1",
          fullName: "Baba Segun",
          gender: "male",
          birthYear: 1962,
          birthMonth: 8,
          stateOfResidence: "Ogun",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const oldCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    // Wrong phone, wrong year, and wrong month MUST return identical 401 status & message
    const unknownPhone = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08190009999", birthYear: 1962, birthMonth: 8 }),
      }),
      env,
      dummyCtx,
    );
    const wrongYear = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08123334455", birthYear: 1963, birthMonth: 8 }),
      }),
      env,
      dummyCtx,
    );
    const wrongMonth = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08123334455", birthYear: 1962, birthMonth: 9 }),
      }),
      env,
      dummyCtx,
    );

    expect(unknownPhone.status).toBe(401);
    expect(wrongYear.status).toBe(401);
    expect(wrongMonth.status).toBe(401);
    const errUnknown = ((await unknownPhone.json()) as { error: string }).error;
    const errYear = ((await wrongYear.json()) as { error: string }).error;
    const errMonth = ((await wrongMonth.json()) as { error: string }).error;
    expect(errUnknown).toBe(errYear);
    expect(errYear).toBe(errMonth);

    // Rate-limit lockout after 5 wrong tries for unknown phone
    for (let i = 0; i < 4; i++) {
      const r = await worker.fetch(
        new Request("http://localhost/api/auth/forgot-password/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: "08190009999", birthYear: 1962, birthMonth: 8 }),
        }),
        env,
        dummyCtx,
      );
      expect(r.status).toBe(401);
    }
    const locked = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08190009999", birthYear: 1962, birthMonth: 8 }),
      }),
      env,
      dummyCtx,
    );
    expect(locked.status).toBe(429);

    // Matching phone + birth year/month succeeds and returns single-use reset token
    const verifyOk = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "0812 333 4455", birthYear: 1962, birthMonth: 8 }),
      }),
      env,
      dummyCtx,
    );
    expect(verifyOk.status).toBe(200);
    const { resetToken } = (await verifyOk.json()) as { resetToken: string };
    expect(resetToken.length).toBeGreaterThanOrEqual(32);

    // Reset password succeeds, sets fresh session cookie
    const resetOk = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetToken, newPassword: "NewPassword42" }),
      }),
      env,
      dummyCtx,
    );
    expect(resetOk.status).toBe(200);
    expect(resetOk.headers.get("Set-Cookie")).toContain("cap_session=");

    // Token cannot be reused
    const reuse = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetToken, newPassword: "AnotherPassword99" }),
      }),
      env,
      dummyCtx,
    );
    expect(reuse.status).toBe(400);

    // Old session cookie was revoked
    const oldMe = await worker.fetch(
      new Request("http://localhost/api/auth/me", { headers: { Cookie: oldCookie } }),
      env,
      dummyCtx,
    );
    const oldMeJson = (await oldMe.json()) as { member: unknown };
    expect(oldMeJson.member).toBeNull();

    // Old password rejected, new password accepted
    const oldLogin = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08123334455", password: "OldPassword1" }),
      }),
      env,
      dummyCtx,
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08123334455", password: "NewPassword42" }),
      }),
      env,
      dummyCtx,
    );
    expect(newLogin.status).toBe(200);
  });

  it("prevents MIME-trap HTML fallbacks and caches strict no-store headers on API and missing asset routes", async () => {
    const missingAsset = await worker.fetch(
      new Request("http://localhost/assets/index-OLDHASH.js"),
      env,
      dummyCtx,
    );
    expect(missingAsset.status).toBe(404);
    expect(missingAsset.headers.get("Content-Type") || "").not.toContain("text/html");
    expect(missingAsset.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate, max-age=0");
    expect(missingAsset.headers.get("CDN-Cache-Control")).toBe("no-store");
    expect(missingAsset.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
    expect(missingAsset.headers.get("Pragma")).toBe("no-cache");
    expect(missingAsset.headers.get("Expires")).toBe("0");

    const missingManifest = await worker.fetch(
      new Request("http://localhost/version.json"),
      env,
      dummyCtx,
    );
    expect(missingManifest.status).toBe(404);
    expect(missingManifest.headers.get("Content-Type") || "").toContain("application/json");
    expect(missingManifest.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate, max-age=0");
    expect(missingManifest.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");

    const healthRes = await worker.fetch(new Request("http://localhost/api/health"), env, dummyCtx);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("Cache-Control")).toBe("no-store, private");
    expect(healthRes.headers.get("CDN-Cache-Control")).toBe("no-store");
    expect(healthRes.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
    expect(healthRes.headers.get("Pragma")).toBe("no-cache");
    expect(healthRes.headers.get("Expires")).toBe("0");

    const spaRes = await worker.fetch(new Request("http://localhost/dashboard"), env, dummyCtx);
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get("Content-Type") || "").toContain("text/html");
    expect(spaRes.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate, max-age=0");
    expect(spaRes.headers.get("CDN-Cache-Control")).toBe("no-store");
    expect(spaRes.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
    expect(spaRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(spaRes.headers.get("X-Frame-Options")).toBe("DENY");
    // HTML responses use strict-origin-when-cross-origin for Meta Pixel Event Match Quality;
    // /api/* responses keep strict no-referrer.
    expect(spaRes.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(healthRes.headers.get("Referrer-Policy")).toBe("no-referrer");

    const headersFileRes = await worker.fetch(new Request("http://localhost/_headers"), env, dummyCtx);
    expect(headersFileRes.status).toBe(404);
    expect(headersFileRes.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate, max-age=0");

    const missingDotFile = await worker.fetch(new Request("http://localhost/missing.js"), env, dummyCtx);
    expect(missingDotFile.status).toBe(404);
    expect(missingDotFile.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate, max-age=0");
  });

  it("persists activation flow toggles in system_config, member prefs, and activation_inquiries", async () => {
    const opLogin = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const opCookie = opLogin.headers.get("Set-Cookie")!.split(";")[0];

    const pubCfg = (await (
      await worker.fetch(
        new Request("http://localhost/api/member/config", { headers: { Cookie: opCookie } }),
        env,
        dummyCtx,
      )
    ).json()) as {
      activationFlow: { textEnabled: boolean; compactTextEnabled: boolean; audioEnabled: boolean; audioUrl: string };
    };
    expect(pubCfg.activationFlow.textEnabled).toBe(true);
    expect(pubCfg.activationFlow.compactTextEnabled).toBe(true);
    expect(pubCfg.activationFlow.audioEnabled).toBe(false);
    expect(pubCfg.activationFlow.audioUrl).toBe("/audio/final-cta.mp3");

    const current = (await (
      await worker.fetch(new Request("http://localhost/api/operator/config", { headers: { Cookie: opCookie } }), env, dummyCtx)
    ).json()) as Record<string, unknown>;

    const saveRes = await worker.fetch(
      new Request("http://localhost/api/operator/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({
          ...current,
          activationFlow: {
            textEnabled: true,
            compactTextEnabled: false,
            audioEnabled: true,
            audioUrl: "/audio/custom-note.mp3",
          },
        }),
      }),
      env,
      dummyCtx,
    );
    expect(saveRes.status).toBe(200);

    const updatedPub = (await (
      await worker.fetch(
        new Request("http://localhost/api/member/config", { headers: { Cookie: opCookie } }),
        env,
        dummyCtx,
      )
    ).json()) as {
      activationFlow: { textEnabled: boolean; compactTextEnabled: boolean; audioEnabled: boolean; audioUrl: string };
    };
    expect(updatedPub.activationFlow.compactTextEnabled).toBe(false);
    expect(updatedPub.activationFlow.audioEnabled).toBe(true);
    expect(updatedPub.activationFlow.audioUrl).toBe("/audio/custom-note.mp3");

    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08145556677",
          password: "SafePassword1",
          fullName: "Mama Nkechi",
          gender: "female",
          birthYear: 1960,
          birthMonth: 4,
          stateOfResidence: "Enugu",
        }),
      }),
      env,
      dummyCtx,
    );
    const memberCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    const prefRes = await worker.fetch(
      new Request("http://localhost/api/member/activation/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          payoutPreference: "bank",
          alertChannel: "whatsapp",
          alertContact: "+2348145556677",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(prefRes.status).toBe(200);

    const badInq = await worker.fetch(
      new Request("http://localhost/api/member/activation/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ question: "" }),
      }),
      env,
      dummyCtx,
    );
    expect(badInq.status).toBe(400);

    const okInq = await worker.fetch(
      new Request("http://localhost/api/member/activation/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ question: "When does the weekly Wednesday collection start?" }),
      }),
      env,
      dummyCtx,
    );
    expect(okInq.status).toBe(201);
    const stored = d1.sqlite.prepare(`SELECT question, has_voice_note FROM activation_inquiries`).get() as {
      question: string;
      has_voice_note: number;
    };
    expect(stored.question).toContain("Wednesday collection");
    expect(stored.has_voice_note).toBe(0);
  });

  it("ingests idempotent funnel telemetry, strips PII, tracks back-navigation without losing max depth, and serves operator analytics", async () => {
    // 1. Unauthenticated ingestion rejected
    const unauthRes = await worker.fetch(
      new Request("http://localhost/api/member/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          events: [
            {
              id: "evt-unauth-1",
              flowSessionId: "ses-unauth",
              seq: 0,
              eventName: "viewed_unpaid_dashboard",
              category: "page_view",
              stepName: "dashboard_view",
            },
          ],
        }),
      }),
      env,
      dummyCtx,
    );
    expect(unauthRes.status).toBe(401);

    // 2. Join a member
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08149990011",
          password: "safe-password",
          fullName: "Grace Okafor",
          gender: "female",
          birthYear: 1962,
          birthMonth: 4,
          stateOfResidence: "Anambra",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const joinBody = (await joinRes.json()) as { member: { id: string } };
    const memberCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    // 3. Send rich batch including sensitive keys that MUST be stripped + forward & hardware-back transitions
    const batchEvents = [
      {
        id: "evt-1",
        flowSessionId: "ses-alpha",
        attemptId: "att-1",
        seq: 0,
        eventName: "viewed_unpaid_dashboard",
        category: "page_view",
        stepName: "dashboard_view",
        deviceClass: "mobile",
        viewport: "390x844",
      },
      {
        id: "evt-2",
        flowSessionId: "ses-alpha",
        attemptId: "att-1",
        seq: 1,
        eventName: "activation_flow_opened",
        category: "funnel_step",
        stepName: "payout_method",
        direction: "forward",
        stepDurationMs: 4200,
      },
      {
        id: "evt-3",
        flowSessionId: "ses-alpha",
        attemptId: "att-1",
        seq: 2,
        eventName: "bank_verification_succeeded",
        category: "verification",
        stepName: "bank_verifying",
        direction: "forward",
        metadata: {
          bank_name: "Access Bank Nigeria",
          bank_code: "044",
          account_number: "0123456789", // MUST be stripped!
          phone: "+2348149990011", // MUST be stripped!
          password: "secret", // MUST be stripped!
          account_number_last4: "6789",
          has_verified_account: true,
          verified_account_name: "GRACE OKAFOR",
        },
      },
      {
        id: "evt-4",
        flowSessionId: "ses-alpha",
        attemptId: "att-1",
        seq: 3,
        eventName: "audio_qualified_98pct",
        category: "engagement",
        stepName: "final_commitment",
        direction: "forward",
        metadata: { position_seconds: 24 },
      },
      {
        id: "evt-5",
        flowSessionId: "ses-alpha",
        attemptId: "att-1",
        seq: 4,
        eventName: "navigated_back_hardware",
        category: "navigation",
        fromStep: "final_commitment",
        toStep: "bank_entry",
        stepName: "bank_entry",
        direction: "back",
        stepDurationMs: 5500,
      },
    ];

    const ingRes = await worker.fetch(
      new Request("http://localhost/api/member/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ events: batchEvents }),
      }),
      env,
      dummyCtx,
    );
    expect(ingRes.status).toBe(200);
    const ingBody = (await ingRes.json()) as { ok: boolean; accepted: number; skippedDuplicates: number };
    expect(ingBody.accepted).toBe(5);
    expect(ingBody.skippedDuplicates).toBe(0);

    // 4. Re-sending duplicate batch must NOT double-count
    const dupRes = await worker.fetch(
      new Request("http://localhost/api/member/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ events: batchEvents }),
      }),
      env,
      dummyCtx,
    );
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as { accepted: number; skippedDuplicates: number };
    expect(dupBody.accepted).toBe(0);
    expect(dupBody.skippedDuplicates).toBe(5);

    // 5. Verify sensitive fields stripped from stored metadata_json
    const bankEvt = d1.sqlite
      .prepare(`SELECT metadata_json FROM member_telemetry_events WHERE id = 'evt-3'`)
      .get() as { metadata_json: string };
    expect(bankEvt.metadata_json).not.toContain("0123456789");
    expect(bankEvt.metadata_json).not.toContain("+2348149990011");
    expect(bankEvt.metadata_json).not.toContain("secret");
    expect(bankEvt.metadata_json).toContain("6789");

    // 6. Regular member cannot access operator telemetry endpoints
    const nonOpRes = await worker.fetch(
      new Request("http://localhost/api/operator/telemetry/summary", {
        headers: { Cookie: memberCookie },
      }),
      env,
      dummyCtx,
    );
    expect(nonOpRes.status).toBe(403);

    // 7. Promote member to operator & inspect summary + members + timeline
    d1.sqlite.prepare(`UPDATE members SET role = 'operator' WHERE id = ?`).run(joinBody.member.id);

    const sumRes = await worker.fetch(
      new Request("http://localhost/api/operator/telemetry/summary", {
        headers: { Cookie: memberCookie },
      }),
      env,
      dummyCtx,
    );
    expect(sumRes.status).toBe(200);
    const sumBody = (await sumRes.json()) as {
      totals: Record<string, number>;
      byMaxStep: Array<{ step_name: string; member_count: number }>;
    };
    expect(sumBody.totals.tracked_members).toBe(1);
    expect(sumBody.totals.total_events).toBe(5); // Not 10!
    expect(sumBody.totals.total_flow_opens).toBe(1);
    expect(sumBody.totals.total_back_navigations).toBe(1);
    expect(sumBody.totals.total_hardware_backs).toBe(1);
    expect(sumBody.totals.members_bank_verified).toBe(1);
    expect(sumBody.totals.members_audio_qualified).toBe(1);

    const detailRes = await worker.fetch(
      new Request(`http://localhost/api/operator/telemetry/members/${joinBody.member.id}?order=asc`, {
        headers: { Cookie: memberCookie },
      }),
      env,
      dummyCtx,
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      funnelState: { current_step: string; max_step_reached: string; max_step_depth: number; audio_max_position_sec: number };
      events: Array<{ id: string }>;
    };
    expect(detail.funnelState.current_step).toBe("bank_entry");
    expect(detail.funnelState.max_step_reached).toBe("final_commitment");
    expect(detail.funnelState.max_step_depth).toBe(9);
    expect(detail.funnelState.audio_max_position_sec).toBe(24);
    expect(detail.events.map((e) => e.id)).toEqual(["evt-1", "evt-2", "evt-3", "evt-4", "evt-5"]);

    // 8. Daily cron prunes events older than 180 days while keeping funnel state
    const oldIso = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000).toISOString();
    d1.sqlite.prepare(`UPDATE member_telemetry_events SET created_at = ? WHERE id = 'evt-1'`).run(oldIso);
    await runDailyMaturityJob(d1.db);
    const remaining = d1.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM member_telemetry_events WHERE id = 'evt-1'`)
      .get() as { cnt: number };
    expect(remaining.cnt).toBe(0);
    const stateStillThere = d1.sqlite
      .prepare(`SELECT total_events FROM member_funnel_state WHERE member_id = ?`)
      .get(joinBody.member.id) as { total_events: number };
    expect(stateStillThere.total_events).toBe(5);
  });

  it("serves Nigerian banks straight from D1, guards operator bank sync, and updates member profile cleanly", async () => {
    // 1. Seed 2 sample banks directly into D1 and verify GET /api/public/banks returns them ordered alphabetically
    const nowIso = new Date().toISOString();
    d1.sqlite
      .prepare(`INSERT INTO nigerian_banks (code, name, slug, updated_at) VALUES (?, ?, ?, ?)`)
      .run("057", "Zenith Bank Plc", "zenith", nowIso);
    d1.sqlite
      .prepare(`INSERT INTO nigerian_banks (code, name, slug, updated_at) VALUES (?, ?, ?, ?)`)
      .run("044", "Access Bank Nigeria", "access", nowIso);

    const seededRes = await worker.fetch(new Request("http://localhost/api/public/banks"), env, dummyCtx);
    expect(seededRes.status).toBe(200);
    const seededBody = (await seededRes.json()) as { banks: Array<{ code: string; name: string }> };
    expect(seededBody.banks.map((b) => b.code)).toEqual(["044", "057"]);

    // 2. When D1 table is empty and no Korapay key is set, auto-seeds verified fallback rows into D1
    d1.sqlite.prepare(`DELETE FROM nigerian_banks`).run();
    const fallbackRes = await worker.fetch(new Request("http://localhost/api/public/banks"), env, dummyCtx);
    expect(fallbackRes.status).toBe(200);
    const fallbackBody = (await fallbackRes.json()) as { banks: Array<{ code: string; name: string }> };
    expect(fallbackBody.banks.length).toBeGreaterThanOrEqual(35);
    const dbCount = d1.sqlite.prepare(`SELECT COUNT(*) AS cnt FROM nigerian_banks`).get() as { cnt: number };
    expect(dbCount.cnt).toBe(fallbackBody.banks.length);

    // 3. Regular member blocked from /api/operator/banks/sync (403); operator succeeds (200)
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08147778899",
          password: "safe-password",
          fullName: "Chidi Eze",
          gender: "male",
          birthYear: 1960,
          birthMonth: 7,
          stateOfResidence: "Enugu",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const joinBody = (await joinRes.json()) as { member: { id: string } };
    const memberCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    const forbiddenSync = await worker.fetch(
      new Request("http://localhost/api/operator/banks/sync", {
        method: "POST",
        headers: { Cookie: memberCookie },
      }),
      env,
      dummyCtx,
    );
    expect(forbiddenSync.status).toBe(403);

    // 4. PUT /api/member/profile regression test (previously crashed on misplaced bank telemetry block)
    const profileRes = await worker.fetch(
      new Request("http://localhost/api/member/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          businessName: "Eze Provisions",
          cityState: "Enugu North",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(profileRes.status).toBe(200);
    const profileBody = (await profileRes.json()) as {
      ok: boolean;
      member: { business_name: string; city_state: string };
    };
    expect(profileBody.ok).toBe(true);
    expect(profileBody.member.business_name).toBe("Eze Provisions");
    expect(profileBody.member.city_state).toBe("Enugu North");

    // Promote to operator and verify /api/operator/banks/sync returns 200
    d1.sqlite.prepare(`UPDATE members SET role = 'operator' WHERE id = ?`).run(joinBody.member.id);
    const opSync = await worker.fetch(
      new Request("http://localhost/api/operator/banks/sync", {
        method: "POST",
        headers: { Cookie: memberCookie },
      }),
      env,
      dummyCtx,
    );
    expect(opSync.status).toBe(200);
    const syncBody = (await opSync.json()) as { ok: boolean; count: number; source: string };
    expect(syncBody.ok).toBe(true);
    expect(syncBody.count).toBe(fallbackBody.banks.length);
  });

  it("accepts 1965 birth year dynamically and never leaks raw Zod validation syntax", async () => {
    // 1. Exact failing case from production screenshot: born Dec 1965
    const join1965 = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08103234894",
          password: "jesus",
          fullName: "Victor",
          gender: "male",
          birthYear: 1965,
          birthMonth: 12,
          stateOfResidence: "Zamfara",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(join1965.status).toBe(201);

    // 2. Too-young (2025) and too-old (1900) return friendly messages, never "<=1952" or "Too big:"
    for (const badYear of [2025, 1900]) {
      const badRes = await worker.fetch(
        new Request("http://localhost/api/auth/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: "08109991122",
            password: "pass",
            fullName: "Test User",
            birthYear: badYear,
            birthMonth: 12,
          }),
        }),
        env,
        dummyCtx,
      );
      expect(badRes.status).toBe(400);
      const body = (await badRes.json()) as { error: string };
      expect(body.error).toContain("Please enter a valid birth year between 1920");
      expect(body.error).not.toMatch(/too big|too small|<=1952|expected number/i);
    }

    // 3. Malformed types never leak raw Zod messages
    const badTypes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08109991133",
          password: "pass",
          fullName: "Test User",
          birthYear: "not-a-year",
          gender: "invalid",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(badTypes.status).toBe(400);
    const badTypesBody = (await badTypes.json()) as { error: string };
    expect(badTypesBody.error).not.toMatch(/invalid input|invalid option|expected |received /i);

    // 4. Forgot-password verify accepts 1965 / Dec cleanly
    const forgotOk = await worker.fetch(
      new Request("http://localhost/api/auth/forgot-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08103234894",
          birthYear: 1965,
          birthMonth: 12,
        }),
      }),
      env,
      dummyCtx,
    );
    expect(forgotOk.status).toBe(200);
  });

  it("blocks webhook ₦0/NaN/underpayment bypasses and protects solvency with min(referrer, referred) tier rule", async () => {
    const secret = "sk_test_webhook_guard";

    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08094440001",
          password: "pass1234",
          fullName: "Adeola Ojo",
          referralCode: "FOLAKE-IB.", // WhatsApp trailing dot sanitized cleanly!
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const { member: adeola } = (await joinRes.json()) as { member: { id: string } };
    const cookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '057', bank_name = 'Zenith Bank', account_number = '2199001122', account_name = 'ADEOLA OJO', bank_verified = 1 WHERE id = ?`,
      )
      .run(adeola.id);

    // Test 1: ₦0 webhook amount -> needs_reconciliation, zero activation, zero referral cash
    const init0 = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "elder" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: refZero } = (await init0.json()) as { reference: string };
    const zeroData = { reference: refZero, status: "success", amount: 0, currency: "NGN" };
    const zeroSig = await hmacSha256Hex(JSON.stringify(zeroData), secret);
    env.KORAPAY_SECRET_KEY = secret;
    await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": zeroSig },
        body: JSON.stringify({ event: "charge.success", data: zeroData }),
      }),
      env,
      dummyCtx,
    );
    env.KORAPAY_SECRET_KEY = "";
    expect((await getMemberById(d1.db, adeola.id))!.status).toBe("pending_payment");
    expect(
      (d1.sqlite.prepare(`SELECT status FROM payment_transactions WHERE reference = ?`).get(refZero) as { status: string }).status,
    ).toBe("needs_reconciliation");

    // Test 2: Underpayment (amount: 90000, amount_paid: 15000) -> needs_reconciliation (blocks Math.max bug!)
    const initUnder = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "elder" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: refUnder } = (await initUnder.json()) as { reference: string };
    const underData = { reference: refUnder, status: "success", amount: 90000, amount_paid: 15000, currency: "NGN" };
    const underSig = await hmacSha256Hex(JSON.stringify(underData), secret);
    env.KORAPAY_SECRET_KEY = secret;
    await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": underSig },
        body: JSON.stringify({ event: "charge.success", data: underData }),
      }),
      env,
      dummyCtx,
    );
    env.KORAPAY_SECRET_KEY = "";
    expect((await getMemberById(d1.db, adeola.id))!.status).toBe("pending_payment");

    // Test 3: Valid Starter ₦11,000 payment referred by Elder Folake -> Folake earns min(elder, starter) = ₦6,000 direct cash (not ₦18,000!)
    const folakeBefore = (await getMemberById(d1.db, "m-folake-0002"))!;
    const initStarter = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: refStarter } = (await initStarter.json()) as { reference: string };
    const okData = { reference: refStarter, status: "success", amount: 11000, amount_paid: 11000, currency: "NGN" };
    const okSig = await hmacSha256Hex(JSON.stringify(okData), secret);
    env.KORAPAY_SECRET_KEY = secret;
    await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": okSig },
        body: JSON.stringify({ event: "charge.success", data: okData }),
      }),
      env,
      dummyCtx,
    );
    env.KORAPAY_SECRET_KEY = "";
    const folakeAfter = (await getMemberById(d1.db, "m-folake-0002"))!;
    expect(folakeAfter.cash_balance_ngn - folakeBefore.cash_balance_ngn).toBe(6000);
    const adeolaActive = (await getMemberById(d1.db, adeola.id))!;
    expect(adeolaActive.status).toBe("active");
    expect(adeolaActive.capital_stake_ngn).toBe(11000);

    // Test 4: Upgrade payment does NOT re-trigger referral cash AND concurrent duplicate upgrade goes to needs_reconciliation
    const upg1 = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ targetTier: "agent" }),
      }),
      env,
      dummyCtx,
    );
    const upg2 = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ targetTier: "agent" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: upgRef1 } = (await upg1.json()) as { reference: string };
    const { reference: upgRef2 } = (await upg2.json()) as { reference: string };

    const u1 = await activateOrUpgradeMemberFromPayment(d1.db, upgRef1, {});
    expect(u1.alreadyProcessed).toBe(false);
    expect(u1.needsReconciliation).toBeUndefined();
    const u2 = await activateOrUpgradeMemberFromPayment(d1.db, upgRef2, {});
    expect(u2.needsReconciliation).toBe(true);
    expect((await getMemberById(d1.db, adeola.id))!.capital_stake_ngn).toBe(45000); // Not double-inflated to 75000!
    expect((await getMemberById(d1.db, "m-folake-0002"))!.cash_balance_ngn).toBe(folakeAfter.cash_balance_ngn);
  });

  it("blocks duplicate bank linking, self-referral L1 team drip farming, same-day 3-click Day-7 gaming, and pending Elder cap bypass", async () => {
    const nowIso = "2026-12-28T10:00:00.000Z";

    // 1. /api/member/bank/resolve rejects linking another member's verified bank account (409)
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08095550001",
          password: "pass1234",
          fullName: "Adeola Alt",
          referralCode: "ELDER-BABA",
        }),
      }),
      env,
      dummyCtx,
    );
    const altCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: true,
          data: { bank_code: "058", account_number: "0123456789", account_name: "BABATUNDE OKAFOR" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;
    try {
      env.KORAPAY_SECRET_KEY = "sk_test_resolve";
      const dupBankRes = await worker.fetch(
        new Request("http://localhost/api/member/bank/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: altCookie },
          body: JSON.stringify({ bankCode: "058", accountNumber: "0123456789" }),
        }),
        env,
        dummyCtx,
      );
      expect(dupBankRes.status).toBe(409);
    } finally {
      globalThis.fetch = origFetch;
      env.KORAPAY_SECRET_KEY = "";
    }

    // 2. Self-referral L1 chain (Babatunde -> m-alt-b [is_self_referral=1] -> m-real-c) MUST NOT pay team drip to Babatunde!
    const babaBefore = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
           bank_code, bank_name, account_number, account_name, bank_verified, created_at, updated_at
         ) VALUES ('m-alt-b', 'CAP-ALT-B', '+2348095550002', 'x', 'Alt B', '51-59', 'Lagos', 'community',
                   'agent', 'active', 'member', 45000, 'ALTB', 'm-babatunde-0001',
                   '058', 'GTBank', '0123456789', 'BABATUNDE OKAFOR', 1, ?, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO referrals (
           id, referrer_id, referred_id, referrer_tier, referred_tier, is_self_referral, self_referral_reason,
           instant_amount_ngn, instant_paid_as, instant_released_at, activity_bonus_ngn, activity_bonus_status,
           activity_window_ends_at, activity_min_contributions, created_at
         ) VALUES ('ref-self-ab', 'm-babatunde-0001', 'm-alt-b', 'elder', 'agent', 1, 'Matching payout bank account',
                   9000, 'credits', ?, 0, 'expired', '2027-01-04T10:00:00.000Z', 3, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
           bank_code, bank_name, account_number, account_name, bank_verified, created_at, updated_at
         ) VALUES ('m-real-c', 'CAP-REAL-C', '+2348095550003', 'x', 'Real Friend C', '51-59', 'Ibadan', 'community',
                   'agent', 'pending_payment', 'member', 0, 'REALC', 'm-alt-b',
                   '011', 'First Bank', '3099887711', 'REAL FRIEND C', 1, ?, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO payment_transactions (id, member_id, reference, purpose, target_tier, amount_ngn, status, created_at)
         VALUES ('ptx-real-c', 'm-real-c', 'CAP-REAL-C-1', 'initial_stake', 'agent', 45000, 'initialized', ?)`,
      )
      .run(nowIso);

    await activateOrUpgradeMemberFromPayment(d1.db, "CAP-REAL-C-1", {}, nowIso);
    // Babatunde's credit balance must NOT receive team_drip from flagged alt account B!
    expect((await getMemberById(d1.db, "m-babatunde-0001"))!.credit_balance_ngn).toBe(babaBefore.credit_balance_ngn);

    // 3. No split Day-7 bonus exists anymore — referral records activity_bonus_ngn = 0 & status = 'released' immediately
    const realC = (await getMemberById(d1.db, "m-real-c"))!;
    await recordDailyContribution(d1.db, realC, "checkin", null, new Date("2026-12-28T11:00:00Z"));
    await recordDailyContribution(d1.db, realC, "share", null, new Date("2026-12-28T11:01:00Z"));
    await recordDailyContribution(d1.db, realC, "refer_action", null, new Date("2026-12-28T11:02:00Z"));

    const altBeforeMat = (await getMemberById(d1.db, "m-alt-b"))!;
    await runDailyMaturityJob(d1.db, new Date("2027-01-05T10:00:00Z"));
    expect((await getMemberById(d1.db, "m-alt-b"))!.credit_balance_ngn).toBe(altBeforeMat.credit_balance_ngn);
    const refBC = d1.sqlite
      .prepare(`SELECT activity_bonus_ngn, activity_bonus_status FROM referrals WHERE referred_id = 'm-real-c'`)
      .get() as { activity_bonus_ngn: number; activity_bonus_status: string };
    expect(refBC.activity_bonus_ngn).toBe(0);
    expect(refBC.activity_bonus_status).toBe("released");

    // 4. Elder slot cap is enforced for pending_payment signups whose member.tier is ALREADY 'elder'
    d1.sqlite.prepare(`UPDATE system_config SET elder_max_slots = 2 WHERE id = 'default'`).run(); // 2 seeded Elders already active
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, bank_code, account_number, bank_verified, created_at, updated_at
         ) VALUES ('m-elder-over', 'CAP-ELD-OVER', '+2348095550009', 'x', 'Over Cap Elder', '60-69', 'Lagos', 'community',
                   'elder', 'pending_payment', 'member', 0, 'OVERCAP', '044', '0711223399', 1, ?, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO payment_transactions (id, member_id, reference, purpose, target_tier, amount_ngn, status, created_at)
         VALUES ('ptx-elder-over', 'm-elder-over', 'CAP-OVER-CAP', 'initial_stake', 'elder', 90000, 'initialized', ?)`,
      )
      .run(nowIso);
    const overOutcome = await activateOrUpgradeMemberFromPayment(d1.db, "CAP-OVER-CAP", {}, nowIso);
    expect(overOutcome.needsReconciliation).toBe(true);
    expect((await getMemberById(d1.db, "m-elder-over"))!.status).toBe("pending_payment");
  });

  it("serves privacy-hardened /api/public/referral/:code and accurate /api/member/circle & /dashboard", async () => {
    // 1. Public referral lookup: shortened name only, no tier/circleName leak, sanitizes punctuation, 404 on unknown
    const pubRefRes = await worker.fetch(
      new Request("http://localhost/api/public/referral/folake-ib."),
      env,
      dummyCtx,
    );
    expect(pubRefRes.status).toBe(200);
    const pubRef = (await pubRefRes.json()) as Record<string, unknown>;
    expect(pubRef.referralCode).toBe("FOLAKE-IB");
    expect(pubRef.displayName).toBe("Chief Mrs. Folake A.");
    expect(pubRef.city).toBe("Ibadan");
    expect(pubRef.tier).toBeUndefined();
    expect(pubRef.circleName).toBeUndefined();

    const missingRefRes = await worker.fetch(
      new Request("http://localhost/api/public/referral/DOESNOTEXIST"),
      env,
      dummyCtx,
    );
    expect(missingRefRes.status).toBe(404);

    // 2. Public config exposes dynamic publicBaseUrl matching the request origin
    const cfgRes = await worker.fetch(new Request("https://future-domain.example/api/public/config"), env, dummyCtx);
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as { publicBaseUrl?: string };
    expect(cfgJson.publicBaseUrl).toBe("https://future-domain.example");

    // 3. Authenticated /api/member/circle for Elder Babatunde: totals, L2 PII masking, distinct days
    const loginRes = await worker.fetch(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "08030000001", password: "5151" }),
      }),
      env,
      dummyCtx,
    );
    const babaCookie = loginRes.headers.get("Set-Cookie")!.split(";")[0];

    const circleRes = await worker.fetch(
      new Request("http://localhost/api/member/circle", { headers: { Cookie: babaCookie } }),
      env,
      dummyCtx,
    );
    expect(circleRes.status).toBe(200);
    const circle = (await circleRes.json()) as {
      level1Total: number;
      level2Total: number;
      teamDripTotalNgn: number;
      level1: Array<{ id: string; contributions_in_window: number; status: string; activity_min_contributions: number }>;
      level2: Array<Record<string, unknown>>;
    };
    expect(circle.level1Total).toBe(4);
    expect(circle.level2Total).toBe(2);
    expect(circle.teamDripTotalNgn).toBe(2000);
    const graceRow = circle.level1.find((r) => r.id === "m-grace-0007")!;
    expect(graceRow.contributions_in_window).toBe(2);
    expect(graceRow.status).toBe("active");
    expect(graceRow.activity_min_contributions).toBe(3);
    // Level 2 stranger PII masked (shortened name + short city, no member_code)
    for (const l2 of circle.level2) {
      expect(l2.member_code).toBeUndefined();
      expect(String(l2.full_name)).toMatch(/\.$/);
      expect(String(l2.city_state)).not.toContain(",");
    }

    // 4. Operator overview selfReferralAudit exposes instant_paid_as accurately (real assertion!)
    d1.sqlite
      .prepare(
        `UPDATE referrals SET is_self_referral = 1, self_referral_reason = 'Test audit check' WHERE id = 'ref-004'`,
      )
      .run();
    const opRes = await worker.fetch(
      new Request("http://localhost/api/operator/overview", { headers: { Cookie: babaCookie } }),
      env,
      dummyCtx,
    );
    expect(opRes.status).toBe(200);
    const opJson = (await opRes.json()) as {
      selfReferralAudit: Array<{ id: string; instant_paid_as: string; self_referral_reason: string }>;
    };
    const flaggedRow = opJson.selfReferralAudit.find((s) => s.id === "ref-004");
    expect(flaggedRow).toBeDefined();
    expect(flaggedRow?.instant_paid_as).toBe("cash");

    // 5. Real /api/member/dashboard referral stats & omitted capital refund field
    const dashRes = await worker.fetch(
      new Request("http://localhost/api/member/dashboard", { headers: { Cookie: babaCookie } }),
      env,
      dummyCtx,
    );
    expect(dashRes.status).toBe(200);
    const dashJson = (await dashRes.json()) as {
      contributions: {
        weeklyDrawEligible: boolean;
        extraDrawTicketsThisWeek: number;
      };
      referrals: {
        verifiedCount: number;
        selfReferralCount: number;
        pendingActivityBonusCount: number;
        totalInstantCashEarnedNgn: number;
        totalInstantCreditsEarnedNgn: number;
        totalActivityCreditsEarnedNgn: number;
        totalTeamDripCreditsNgn: number;
      };
      refund?: unknown;
    };
    expect(dashJson.contributions.weeklyDrawEligible).toBe(false);
    expect(dashJson.contributions.extraDrawTicketsThisWeek).toBe(0);
    expect(dashJson.referrals.verifiedCount).toBe(3); // 4 minus ref-004 flagged above
    expect(dashJson.referrals.selfReferralCount).toBe(1);
    expect(dashJson.referrals.pendingActivityBonusCount).toBe(0);
    expect(dashJson.referrals.totalInstantCashEarnedNgn).toBe(48000);
    expect(dashJson.referrals.totalInstantCreditsEarnedNgn).toBe(0);
    expect(dashJson.referrals.totalTeamDripCreditsNgn).toBe(2000);
    expect(dashJson.refund).toBeUndefined();
  });

  it("handles delayed charge.success after failed tx, amount_paid=null in /verify, instantAmount=0 no team drip, and 404-only fixed-window referral rate limit", async () => {
    const nowIso = "2026-12-28T10:00:00.000Z";
    const secret = "sk_test_delayed_nip";

    // 1. Delayed NIP transfer: tx marked 'failed' -> genuine charge.success arrives later -> activates cleanly!
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08096660001",
          password: "pass1234",
          fullName: "Chinedu Obi",
          referralCode: "FOLAKE-IB",
        }),
      }),
      env,
      dummyCtx,
    );
    const { member: chinedu } = (await joinRes.json()) as { member: { id: string } };
    const chineduCookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];
    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '057', bank_name = 'Zenith', account_number = '2188776655', account_name = 'CHINEDU OBI', bank_verified = 1 WHERE id = ?`,
      )
      .run(chinedu.id);

    const initRes = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: chineduCookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: delayedRef } = (await initRes.json()) as { reference: string };

    // Simulate checkout timeout marking tx 'failed'
    d1.sqlite.prepare(`UPDATE payment_transactions SET status = 'failed' WHERE reference = ?`).run(delayedRef);

    // Delayed charge.success arrives with amount_paid: "" (empty string) and amount: 11000 -> MUST activate!
    const okData = { reference: delayedRef, status: "success", amount: 11000, amount_paid: "", currency: "NGN" };
    const okSig = await hmacSha256Hex(JSON.stringify(okData), secret);
    env.KORAPAY_SECRET_KEY = secret;
    await worker.fetch(
      new Request("http://localhost/api/webhooks/korapay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-korapay-signature": okSig },
        body: JSON.stringify({ event: "charge.success", data: okData }),
      }),
      env,
      dummyCtx,
    );
    env.KORAPAY_SECRET_KEY = "";
    expect((await getMemberById(d1.db, chinedu.id))!.status).toBe("active");

    // 2. Korapay verifyCharge returning amount_paid: null MUST NOT coerce to 0 and reject valid payment
    const join2 = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08096660002",
          password: "pass1234",
          fullName: "Nkechi Eze",
        }),
      }),
      env,
      dummyCtx,
    );
    const { member: nkechi } = (await join2.json()) as { member: { id: string } };
    const nkechiCookie = join2.headers.get("Set-Cookie")!.split(";")[0];
    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '044', bank_name = 'Access', account_number = '0766554433', account_name = 'NKECHI EZE', bank_verified = 1 WHERE id = ?`,
      )
      .run(nkechi.id);
    const init2 = await worker.fetch(
      new Request("http://localhost/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: nkechiCookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    const { reference: refNullPaid } = (await init2.json()) as { reference: string };

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: true,
          data: { status: "success", reference: refNullPaid, amount: 11000, amount_paid: null, currency: "ngn" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;
    try {
      env.KORAPAY_SECRET_KEY = "sk_test_verify_null";
      const verRes = await worker.fetch(
        new Request(`http://localhost/api/payments/verify/${refNullPaid}`, { headers: { Cookie: nkechiCookie } }),
        env,
        dummyCtx,
      );
      expect(verRes.status).toBe(200);
      const verJson = (await verRes.json()) as { status: string };
      expect(verJson.status).toBe("success");
      expect((await getMemberById(d1.db, nkechi.id))!.status).toBe("active");
    } finally {
      globalThis.fetch = origFetch;
      env.KORAPAY_SECRET_KEY = "";
    }

    // 3. instantAmount === 0 MUST NOT pay upline team drip
    d1.sqlite
      .prepare(`UPDATE tier_configs SET referral_instant_cash_ngn = 0, referral_activity_credits_ngn = 0 WHERE id = 'starter'`)
      .run();
    const babaBeforeZero = (await getMemberById(d1.db, "m-babatunde-0001"))!;
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state, circle_type,
           tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
           bank_code, bank_name, account_number, account_name, bank_verified, created_at, updated_at
         ) VALUES ('m-zero-inst', 'CAP-Z-1', '+2348096660003', 'x', 'Zero Instant Test', '51-59', 'Lagos', 'community',
                   'starter', 'pending_payment', 'member', 0, 'ZEROINST', 'm-folake-0002',
                   '011', 'First Bank', '3077665544', 'ZERO INSTANT TEST', 1, ?, ?)`,
      )
      .run(nowIso, nowIso);
    d1.sqlite
      .prepare(
        `INSERT INTO payment_transactions (id, member_id, reference, purpose, target_tier, amount_ngn, status, created_at)
         VALUES ('ptx-z-1', 'm-zero-inst', 'CAP-Z-INST', 'initial_stake', 'starter', 15000, 'initialized', ?)`,
      )
      .run(nowIso);
    await activateOrUpgradeMemberFromPayment(d1.db, "CAP-Z-INST", {}, nowIso);
    expect((await getMemberById(d1.db, "m-babatunde-0001"))!.credit_balance_ngn).toBe(babaBeforeZero.credit_balance_ngn);

    // 4. /api/public/referral/:code writes 0 rows on valid hits (CGNAT-safe) and rate-limits after 30 404 misses
    const validLookup = await worker.fetch(
      new Request("http://localhost/api/public/referral/FOLAKE-IB", {
        headers: { "CF-Connecting-IP": "102.89.1.50" },
      }),
      env,
      dummyCtx,
    );
    expect(validLookup.status).toBe(200);
    const missRowsAfterValid = d1.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM login_attempts WHERE phone_e164 LIKE 'ref_miss:102.89.1.50:%'`)
      .get() as { cnt: number };
    expect(missRowsAfterValid.cnt).toBe(0);

    for (let i = 0; i < 30; i++) {
      const missRes = await worker.fetch(
        new Request(`http://localhost/api/public/referral/BADCODE${i}`, {
          headers: { "CF-Connecting-IP": "102.89.1.50" },
        }),
        env,
        dummyCtx,
      );
      expect(missRes.status).toBe(404);
    }
    const throttled = await worker.fetch(
      new Request("http://localhost/api/public/referral/FOLAKE-IB", {
        headers: { "CF-Connecting-IP": "102.89.1.50" },
      }),
      env,
      dummyCtx,
    );
    expect(throttled.status).toBe(429);

    // 5. Unauthenticated /api/member/circle returns 401
    const unauthCircle = await worker.fetch(new Request("http://localhost/api/member/circle"), env, dummyCtx);
    expect(unauthCircle.status).toBe(401);
  });

  it("rewrites canonical, og:url, og:image, and twitter:image dynamically per request origin", async () => {
    const htmlFixture = readFileSync(resolve("index.html"), "utf8");
    const htmlEnv: Env = {
      ...env,
      ASSETS: {
        fetch: async () =>
          new Response(htmlFixture, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
      } as unknown as Fetcher,
    };

    const rootRes = await worker.fetch(new Request("https://future-domain.example/"), htmlEnv, dummyCtx);
    expect(rootRes.status).toBe(200);
    const rootHtml = await rootRes.text();
    expect(rootHtml).toContain('<link rel="canonical" href="https://future-domain.example/" />');
    expect(rootHtml).toContain('<meta property="og:url" content="https://future-domain.example/" />');
    expect(rootHtml).toContain('<meta property="og:image" content="https://future-domain.example/og-card.png" />');
    expect(rootHtml).toContain('<meta property="og:image:type" content="image/png" />');
    expect(rootHtml).toContain('<meta name="twitter:image" content="https://future-domain.example/og-card.png" />');
    expect(rootHtml).not.toContain("velocitywork.xyz");

    const joinRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/join?ref=MAMAADE"),
      htmlEnv,
      dummyCtx,
    );
    expect(joinRes.status).toBe(200);
    const joinHtml = await joinRes.text();
    expect(joinHtml).toContain('<link rel="canonical" href="https://community.velocitywork.xyz/join" />');
    expect(joinHtml).toContain('<meta property="og:url" content="https://community.velocitywork.xyz/join" />');
    expect(joinHtml).toContain('<meta property="og:image" content="https://community.velocitywork.xyz/og-card.png" />');
    expect(joinHtml).toContain('<meta name="twitter:image" content="https://community.velocitywork.xyz/og-card.png" />');
    expect(joinHtml).not.toContain("?ref=MAMAADE");

    const indexHtmlRes = await worker.fetch(new Request("https://alt.example.org/index.html"), htmlEnv, dummyCtx);
    expect(indexHtmlRes.status).toBe(200);
    const indexHtmlText = await indexHtmlRes.text();
    expect(indexHtmlText).toContain('<link rel="canonical" href="https://alt.example.org/" />');
    expect(indexHtmlText).toContain('<meta property="og:image" content="https://alt.example.org/og-card.png" />');

    const headRes = await worker.fetch(
      new Request("https://alt.example.org/", { method: "HEAD" }),
      htmlEnv,
      dummyCtx,
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe("");

    const missingAssetRes = await worker.fetch(new Request("https://alt.example.org/missing.png"), htmlEnv, dummyCtx);
    expect(missingAssetRes.status).toBe(404);

    // Server-side 301 redirect for removed /draws route, real 404 + noindex on unknown routes, robots/sitemap, workers.dev noindex
    const drawsRedirect = await worker.fetch(new Request("https://alt.example.org/draws"), htmlEnv, dummyCtx);
    expect(drawsRedirect.status).toBe(301);
    expect(drawsRedirect.headers.get("Location")).toBe("/");

    const unknownRoute = await worker.fetch(new Request("https://alt.example.org/nonexistent-page"), htmlEnv, dummyCtx);
    expect(unknownRoute.status).toBe(404);
    const unknownHtml = await unknownRoute.text();
    expect(unknownHtml).toContain('<meta name="robots" content="noindex, nofollow" />');

    const httpRes = await worker.fetch(new Request("http://community.velocitywork.xyz/privacy"), htmlEnv, dummyCtx);
    expect(httpRes.status).toBe(200);
    const httpHtml = await httpRes.text();
    expect(httpHtml).toContain('<link rel="canonical" href="https://community.velocitywork.xyz/privacy" />');
    expect(httpHtml).toContain("<title>Privacy Policy");

    const workersDevRes = await worker.fetch(
      new Request("https://community-agent-program.ogazievictorchi.workers.dev/"),
      htmlEnv,
      dummyCtx,
    );
    expect(workersDevRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    const robotsRes = await worker.fetch(new Request("https://alt.example.org/robots.txt"), htmlEnv, dummyCtx);
    expect(robotsRes.status).toBe(200);
    expect(await robotsRes.text()).toContain("Sitemap: https://alt.example.org/sitemap.xml");

    const sitemapRes = await worker.fetch(new Request("https://alt.example.org/sitemap.xml"), htmlEnv, dummyCtx);
    expect(sitemapRes.status).toBe(200);
    expect(await sitemapRes.text()).toContain("https://alt.example.org/privacy");
  });

  it("never strands members on /api/member/bank/resolve when Korapay NIBSS fails (network, 503, or 422), while still blocking duplicate active bank accounts", async () => {
    const joinRes = await worker.fetch(
      new Request("http://localhost/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "08097770011",
          password: "pass1234",
          fullName: "Ngozi Nwosu",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const cookie = joinRes.headers.get("Set-Cookie")!.split(";")[0];

    const origFetch = globalThis.fetch;
    try {
      // 1. Network failure / TLS reset -> graceful fallback, 200 OK, member saved & verified
      globalThis.fetch = (async () => {
        throw new Error("Network connection failed: TLS handshake reset");
      }) as unknown as typeof fetch;

      const netFailRes = await worker.fetch(
        new Request("http://localhost/api/member/bank/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ bankCode: "044", accountNumber: "0099887766" }),
        }),
        env,
        dummyCtx,
      );
      expect(netFailRes.status).toBe(200);
      const netJson = (await netFailRes.json()) as {
        ok: boolean;
        accountName: string;
        verifiedByNibss: boolean;
        member: { bank_verified: number; account_number: string; bank_code: string };
      };
      expect(netJson.ok).toBe(true);
      expect(netJson.verifiedByNibss).toBe(false);
      expect(netJson.accountName).toBe("NGOZI NWOSU");
      expect(netJson.member.bank_verified).toBe(1);
      expect(netJson.member.account_number).toBe("0099887766");

      // 2. Upstream 422 / unsupported MFB -> still gracefully falls back instead of stranding
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ status: false, message: "Could not resolve account" }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        })) as unknown as typeof fetch;

      const mfbRes = await worker.fetch(
        new Request("http://localhost/api/member/bank/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ bankCode: "50211", accountNumber: "2044556677" }),
        }),
        env,
        dummyCtx,
      );
      expect(mfbRes.status).toBe(200);
      const mfbJson = (await mfbRes.json()) as { ok: boolean; accountName: string; verifiedByNibss: boolean };
      expect(mfbJson.ok).toBe(true);
      expect(mfbJson.verifiedByNibss).toBe(false);
      expect(mfbJson.accountName).toBe("NGOZI NWOSU");

      // 3. Even during a Korapay outage, linking another ACTIVE member's exact bank account still returns 409
      const dupRes = await worker.fetch(
        new Request("http://localhost/api/member/bank/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ bankCode: "058", accountNumber: "0123456789" }),
        }),
        env,
        dummyCtx,
      );
      expect(dupRes.status).toBe(409);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
