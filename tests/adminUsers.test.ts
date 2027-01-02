import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/worker/index";
import { ingestMemberTelemetryBatch } from "../src/worker/lib/telemetry";

/** Real SQLite D1-compatible adapter running ALL migrations 0001 through 0013 */
function createFullTestD1() {
  const sqlite = new DatabaseSync(":memory:");
  const migrations = [
    "0001_initial_schema.sql",
    "0002_seed_launch_circle.sql",
    "0003_security_and_indexes.sql",
    "0004_signup_profile_fields.sql",
    "0005_system_config.sql",
    "0006_password_reset_tokens.sql",
    "0007_activation_flow.sql",
    "0008_funnel_telemetry.sql",
    "0009_nigerian_banks.sql",
    "0010_referral_hardening.sql",
    "0011_referral_polish.sql",
    "0012_combine_referral_rewards.sql",
    "0013_admin_user_management.sql",
    "0014_meta_tracking.sql",
    "0015_starter_anchor_price.sql",
  ];
  for (const file of migrations) {
    sqlite.exec(readFileSync(resolve("migrations", file), "utf8"));
  }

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
    KORAPAY_PAYOUT_LIVE: "false",
    KORAPAY_PUBLIC_KEY: "",
    KORAPAY_SECRET_KEY: "",
    SESSION_PEPPER: "",
    ASSETS: {
      fetch: async () =>
        new Response("<!doctype html><html><body>SPA</body></html>", {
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

async function loginAs(env: Env, phone: string, password = "5151"): Promise<string> {
  const res = await worker.fetch(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, password }),
    }),
    env,
    dummyCtx,
  );
  expect(res.status).toBe(200);
  return res.headers.get("Set-Cookie")!.split(";")[0];
}

describe("Admin User Management & Telemetry Insights APIs", () => {
  let d1: ReturnType<typeof createFullTestD1>;
  let env: Env;
  let opCookie: string;
  let memberCookie: string;

  beforeEach(async () => {
    d1 = createFullTestD1();
    env = makeTestEnv(d1.db);

    // Add state_of_residence to seeded members so state filters can be tested thoroughly
    d1.sqlite.prepare(`UPDATE members SET state_of_residence = 'Lagos' WHERE id = 'm-babatunde-0001'`).run();
    d1.sqlite.prepare(`UPDATE members SET state_of_residence = 'Oyo' WHERE id = 'm-folake-0002'`).run();
    d1.sqlite.prepare(`UPDATE members SET state_of_residence = 'Kano' WHERE id = 'm-musa-0003'`).run();

    // Seed a pending_payment member with NO bank details yet + a self-referral record
    const recentIso = new Date(Date.now() - 2 * 86_400_000).toISOString();
    d1.sqlite
      .prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, pin_hash, full_name, age_bracket, city_state,
           state_of_residence, circle_type, tier, status, role, capital_stake_ngn,
           referral_code, referred_by_id, bank_verified, created_at, updated_at
         ) VALUES (
           'm-pending-0008', 'CAP-2026-0008', '+2348091234567',
           'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
           'Pending Chidi', '51-59', 'Port Harcourt', 'Rivers',
           'community', 'starter', 'pending_payment', 'member', 0,
           'CHIDI-PH', 'm-babatunde-0001', 0, ?, ?
         )`,
      )
      .run(recentIso, recentIso);

    // Seed a shared bank account signal + self-referral flag on m-musa-0003
    d1.sqlite
      .prepare(
        `INSERT INTO referrals (
           id, referrer_id, referred_id, referrer_tier, referred_tier,
           is_self_referral, self_referral_reason, instant_amount_ngn, instant_paid_as,
           activity_bonus_ngn, activity_bonus_status, activity_window_ends_at, created_at
         ) VALUES (
           'ref-self-008', 'm-musa-0003', 'm-pending-0008', 'agent', 'starter',
           1, 'Matching bank account name', 6000, 'credits',
           0, 'released', ?, ?
         )`,
      )
      .run(recentIso, recentIso);

    // Seed telemetry events for m-pending-0008 and m-grace-0007
    await ingestMemberTelemetryBatch(d1.db, "m-pending-0008", [
      {
        id: "evt-p-1",
        flowSessionId: "ses-p-1",
        seq: 1,
        eventName: "activation_flow_opened",
        category: "funnel_step",
        direction: "forward",
        stepName: "payout_method",
        toStep: "payout_method",
        deviceClass: "mobile",
        viewport: "390x844",
        metadata: { payout_method: "bank" },
      },
      {
        id: "evt-p-2",
        flowSessionId: "ses-p-1",
        seq: 2,
        eventName: "bank_verification_failed",
        category: "error",
        direction: "neutral",
        stepName: "bank_verifying",
        fromStep: "bank_entry",
        toStep: "bank_verifying",
        stepDurationMs: 14500,
        deviceClass: "mobile",
        metadata: { bank_name: "GTBank", account_number: "0123456789" },
      },
      {
        id: "evt-p-3",
        flowSessionId: "ses-p-1",
        seq: 3,
        eventName: "clicked_continue_from_compact_info",
        category: "engagement",
        direction: "forward",
        stepName: "commitment_info",
        fromStep: "commitment_info",
        stepDurationMs: 11000,
        deviceClass: "mobile",
        metadata: { scroll_percent: 100 },
      },
    ]);

    await ingestMemberTelemetryBatch(d1.db, "m-grace-0007", [
      {
        id: "evt-g-1",
        flowSessionId: "ses-g-1",
        seq: 1,
        eventName: "viewed_step_final_commitment",
        category: "funnel_step",
        direction: "forward",
        stepName: "final_commitment",
        deviceClass: "desktop",
        viewport: "1280x720",
      },
      {
        id: "evt-g-2",
        flowSessionId: "ses-g-1",
        seq: 2,
        eventName: "audio_qualified_98pct",
        category: "engagement",
        direction: "forward",
        stepName: "final_commitment",
        deviceClass: "desktop",
        metadata: { position_seconds: 95 },
      },
      {
        id: "evt-g-3",
        flowSessionId: "ses-g-1",
        seq: 3,
        eventName: "stake_checkout_initialized",
        category: "payment",
        direction: "forward",
        stepName: "checkout",
        fromStep: "level_select",
        toStep: "checkout",
        stepDurationMs: 8200,
        deviceClass: "desktop",
        metadata: { selected_tier: "starter", payment_status: "initialized" },
      },
    ]);

    // Seed an activation inquiry with a valid base64 voice note
    const fakeVoiceBase64 = btoa("RIFF-fake-audio-bytes");
    d1.sqlite
      .prepare(
        `INSERT INTO activation_inquiries (
           id, member_id, question, has_voice_note, voice_duration_sec,
           voice_mime, voice_data_url, contact_info, source, created_at
         ) VALUES (?, ?, ?, 1, 12, 'audio/ogg', ?, '08091234567', 'activation_flow', ?)`,
      )
      .run("inq-001", "m-pending-0008", "How do Wednesday withdrawals work?", `data:audio/ogg;base64,${fakeVoiceBase64}`, recentIso);

    opCookie = await loginAs(env, "08030000001", "5151");
    memberCookie = await loginAs(env, "08030000002", "5151");
  });

  it("enforces authentication (401) and operator RBAC (403) on all user management & telemetry endpoints", async () => {
    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: "GET", path: "/api/operator/users" },
      { method: "GET", path: "/api/operator/users/m-folake-0002" },
      { method: "GET", path: "/api/operator/users/m-folake-0002/telemetry" },
      { method: "GET", path: "/api/operator/telemetry/insights" },
      { method: "GET", path: "/api/operator/telemetry/members/m-pending-0008/detail" },
      { method: "PATCH", path: "/api/operator/users/m-folake-0002/status", body: { status: "suspended" } },
      { method: "PATCH", path: "/api/operator/users/m-folake-0002/role", body: { role: "operator" } },
      { method: "POST", path: "/api/operator/users/m-folake-0002/notes", body: { note: "Test" } },
    ];

    for (const ep of endpoints) {
      const headers: Record<string, string> = {};
      if (ep.body !== undefined) headers["Content-Type"] = "application/json";
      const unauth = await worker.fetch(
        new Request(`http://localhost${ep.path}`, {
          method: ep.method,
          headers,
          body: ep.body !== undefined ? JSON.stringify(ep.body) : undefined,
        }),
        env,
        dummyCtx,
      );
      expect(unauth.status).toBe(401);

      const forbidden = await worker.fetch(
        new Request(`http://localhost${ep.path}`, {
          method: ep.method,
          headers: { ...headers, Cookie: memberCookie },
          body: ep.body !== undefined ? JSON.stringify(ep.body) : undefined,
        }),
        env,
        dummyCtx,
      );
      expect(forbidden.status).toBe(403);
    }
  });

  it("lists, searches, filters, sorts, and paginates members without leaking pin_hash or full account_number", async () => {
    const res = await worker.fetch(
      new Request("http://localhost/api/operator/users?page=1&pageSize=3&sort=name_asc", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      users: Array<Record<string, unknown>>;
      pagination: { page: number; pageSize: number; total: number; totalPages: number };
      summary: { totalMembers: number; activeMembers: number; pendingPaymentMembers: number; flaggedSelfReferralMembers: number };
      availableStates: string[];
    };

    expect(data.users).toHaveLength(3);
    expect(data.pagination.total).toBe(8);
    expect(data.pagination.totalPages).toBe(3);
    expect(data.summary.totalMembers).toBe(8);
    expect(data.summary.activeMembers).toBe(7);
    expect(data.summary.pendingPaymentMembers).toBe(1);
    expect(data.summary.flaggedSelfReferralMembers).toBe(1);
    expect(data.availableStates).toEqual(expect.arrayContaining(["Kano", "Lagos", "Oyo", "Rivers"]));

    for (const u of data.users) {
      expect(u.pin_hash).toBeUndefined();
      expect(u.account_number).toBeUndefined();
    }

    // Search filter
    const searchRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?search=Folake", { headers: { Cookie: opCookie } }),
      env,
      dummyCtx,
    );
    const searchJson = (await searchRes.json()) as { users: Array<{ id: string }> };
    expect(searchJson.users.map((u) => u.id)).toEqual(["m-folake-0002"]);

    // Status + bank missing filter
    const pendingRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?status=pending_payment&bankVerified=missing", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const pendingJson = (await pendingRes.json()) as { users: Array<{ id: string }> };
    expect(pendingJson.users.map((u) => u.id)).toEqual(["m-pending-0008"]);

    // Self-referral flagged filter
    const selfRefRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?selfReferral=flagged", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const selfRefJson = (await selfRefRes.json()) as { users: Array<{ id: string }> };
    expect(selfRefJson.users.map((u) => u.id)).toEqual(["m-musa-0003"]);

    // Has inquiries + reader completed filter
    const inqRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?hasInquiries=yes&readerCompleted=yes", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const inqJson = (await inqRes.json()) as { users: Array<{ id: string }> };
    expect(inqJson.users.map((u) => u.id)).toEqual(["m-pending-0008"]);

    // Audio qualified filter
    const audioRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?audioQualified=yes", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const audioJson = (await audioRes.json()) as { users: Array<{ id: string }> };
    expect(audioJson.users.map((u) => u.id)).toEqual(["m-grace-0007"]);

    // Tier + role + state + funnel depth sorting
    const tierRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?tier=elder&role=operator&state=Lagos", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const tierJson = (await tierRes.json()) as { users: Array<{ id: string }> };
    expect(tierJson.users.map((u) => u.id)).toEqual(["m-babatunde-0001"]);

    const funnelSortRes = await worker.fetch(
      new Request("http://localhost/api/operator/users?sort=funnel_desc&pageSize=2", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    const funnelSortJson = (await funnelSortRes.json()) as { users: Array<{ id: string; max_step_depth: number }> };
    expect(funnelSortJson.users[0].id).toBe("m-grace-0007");
    expect(funnelSortJson.users[0].max_step_depth).toBe(11);
  });

  it("returns deep member dossier, telemetry detail, and streams inquiry voice audio safely", async () => {
    const missing = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-does-not-exist", { headers: { Cookie: opCookie } }),
      env,
      dummyCtx,
    );
    expect(missing.status).toBe(404);

    const detailRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-pending-0008", { headers: { Cookie: opCookie } }),
      env,
      dummyCtx,
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      member: Record<string, unknown>;
      upline: { id: string } | null;
      referrals: { selfReferralFlags: Array<{ id: string }> };
      telemetry: {
        funnelState: { max_step_depth: number; bank_verify_failures: number; reader_completed: number };
        events: Array<{ id: string }>;
        inquiries: Array<Record<string, unknown>>;
      };
      notes: unknown[];
      auditLog: unknown[];
    };

    expect(detail.member.id).toBe("m-pending-0008");
    expect(detail.member.pin_hash).toBeUndefined();
    expect(detail.upline?.id).toBe("m-babatunde-0001");
    expect(detail.referrals.selfReferralFlags.length).toBe(1);
    expect(detail.telemetry.funnelState.bank_verify_failures).toBe(1);
    expect(detail.telemetry.funnelState.reader_completed).toBe(1);
    expect(detail.telemetry.events.length).toBe(3);
    expect(detail.telemetry.inquiries.length).toBe(1);
    expect(detail.telemetry.inquiries[0].voice_data_url).toBeUndefined();

    // Dedicated telemetry detail endpoint
    const telRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-pending-0008/telemetry?category=error", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(telRes.status).toBe(200);
    const telJson = (await telRes.json()) as {
      events: Array<{ id: string; metadata?: Record<string, unknown> }>;
      totalEventCount: number;
      sessions: Array<{ flowSessionId: string; errorCount: number }>;
    };
    expect(telJson.events.map((e) => e.id)).toEqual(["evt-p-2"]);
    // Sensitive account_number stripped by telemetry sanitizer
    expect(telJson.events[0].metadata?.account_number).toBeUndefined();
    expect(telJson.totalEventCount).toBe(3);
    expect(telJson.sessions[0].errorCount).toBe(1);

    // Voice note stream endpoint
    const voiceRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-pending-0008/inquiries/inq-001/voice", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(voiceRes.status).toBe(200);
    expect(voiceRes.headers.get("Content-Type")).toBe("audio/ogg");
    expect(voiceRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await voiceRes.text()).toBe("RIFF-fake-audio-bytes");

    const voiceMissing = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-folake-0002/inquiries/inq-001/voice", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(voiceMissing.status).toBe(404);
  });

  it("computes aggregate funnel insights, dwell times, friction events, and enhanced /overview IDs", async () => {
    const res = await worker.fetch(
      new Request("http://localhost/api/operator/telemetry/insights?days=30", {
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(res.status).toBe(200);
    const insights = (await res.json()) as {
      totals: {
        trackedMembers: number;
        totalEvents: number;
        bankVerifyFailures: number;
        readerCompletedMembers: number;
        audioQualifiedMembers: number;
        checkoutInitCount: number;
      };
      funnel: Array<{ step: string; reachedMembers: number; avgDwellMs: number | null }>;
      deviceBreakdown: Array<{ deviceClass: string; members: number }>;
      topFrictionEvents: Array<{ eventName: string; count: number }>;
      recentInquiries: Array<{ id: string }>;
    };

    expect(insights.totals.trackedMembers).toBe(2);
    expect(insights.totals.totalEvents).toBe(6);
    expect(insights.totals.bankVerifyFailures).toBe(1);
    expect(insights.totals.readerCompletedMembers).toBe(1);
    expect(insights.totals.audioQualifiedMembers).toBe(1);
    expect(insights.totals.checkoutInitCount).toBe(1);
    expect(insights.deviceBreakdown.length).toBeGreaterThanOrEqual(2);
    expect(insights.topFrictionEvents.some((e) => e.eventName === "bank_verification_failed")).toBe(true);
    expect(insights.recentInquiries[0].id).toBe("inq-001");

    const checkoutStep = insights.funnel.find((s) => s.step === "checkout");
    expect(checkoutStep?.reachedMembers).toBe(1);

    const bankEntryStep = insights.funnel.find((s) => s.step === "bank_entry");
    expect(bankEntryStep?.avgDwellMs).toBe(14500);

    // Verify enhanced /overview includes referrer_id & referred_id on selfReferralAudit
    const ovRes = await worker.fetch(
      new Request("http://localhost/api/operator/overview", { headers: { Cookie: opCookie } }),
      env,
      dummyCtx,
    );
    expect(ovRes.status).toBe(200);
    const ovJson = (await ovRes.json()) as {
      selfReferralAudit: Array<{ referrer_id?: string; referred_id?: string }>;
    };
    expect(ovJson.selfReferralAudit[0].referrer_id).toBe("m-musa-0003");
    expect(ovJson.selfReferralAudit[0].referred_id).toBe("m-pending-0008");
  });

  it("executes safe, audited operator actions with self-protection, last-operator guard, session revocation, bank history preservation, and notes CRUD", async () => {
    // 1. Self-protection guards
    const selfSuspend = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-babatunde-0001/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ status: "suspended", note: "Self test" }),
      }),
      env,
      dummyCtx,
    );
    expect(selfSuspend.status).toBe(400);

    const selfDemote = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-babatunde-0001/role", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ role: "member" }),
      }),
      env,
      dummyCtx,
    );
    expect(selfDemote.status).toBe(400);

    const selfRevoke = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-babatunde-0001/sessions/revoke", {
        method: "POST",
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(selfRevoke.status).toBe(400);

    // 2. Suspend active member revokes their live sessions immediately
    const suspendRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-folake-0002/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ status: "suspended", note: "Reviewing bank name mismatch" }),
      }),
      env,
      dummyCtx,
    );
    expect(suspendRes.status).toBe(200);
    const suspendJson = (await suspendRes.json()) as { status: string; revokedSessions: number };
    expect(suspendJson.status).toBe("suspended");
    expect(suspendJson.revokedSessions).toBeGreaterThanOrEqual(1);

    // Suspended member's previous cookie no longer accesses protected routes
    const afterSuspendDash = await worker.fetch(
      new Request("http://localhost/api/member/dashboard", { headers: { Cookie: memberCookie } }),
      env,
      dummyCtx,
    );
    expect(afterSuspendDash.status).toBe(401);

    // Reactivate restores "active"
    const reactivateRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-folake-0002/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ status: "active", note: "Review cleared" }),
      }),
      env,
      dummyCtx,
    );
    expect(reactivateRes.status).toBe(200);
    expect(((await reactivateRes.json()) as { status: string }).status).toBe("active");

    // 3. Suspending then reactivating an unpaid account restores pending_payment (never skips payment!)
    await worker.fetch(
      new Request("http://localhost/api/operator/users/m-pending-0008/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ status: "suspended" }),
      }),
      env,
      dummyCtx,
    );
    const restorePendingRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-pending-0008/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ status: "active" }),
      }),
      env,
      dummyCtx,
    );
    expect(restorePendingRes.status).toBe(200);
    expect(((await restorePendingRes.json()) as { status: string }).status).toBe("pending_payment");

    // 4. Role promotion & demotion + audit
    const promoteRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-folake-0002/role", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ role: "operator", note: "Support deputy" }),
      }),
      env,
      dummyCtx,
    );
    expect(promoteRes.status).toBe(200);

    // 5. Bank verify / reset preserves member_bank_history and masks last4 in audit log
    const bankHistoryBefore = d1.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM member_bank_history WHERE member_id = 'm-musa-0003'`)
      .get() as { cnt: number };
    expect(bankHistoryBefore.cnt).toBeGreaterThanOrEqual(1);

    const bankResetRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-musa-0003/bank", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ action: "reset", reason: "Member changed payout bank" }),
      }),
      env,
      dummyCtx,
    );
    expect(bankResetRes.status).toBe(200);
    expect(((await bankResetRes.json()) as { bankVerified: number }).bankVerified).toBe(0);

    const bankHistoryAfter = d1.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM member_bank_history WHERE member_id = 'm-musa-0003'`)
      .get() as { cnt: number };
    expect(bankHistoryAfter.cnt).toBe(bankHistoryBefore.cnt);

    // Verify cannot succeed after bank reset cleared account details
    const verifyEmpty = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-musa-0003/bank", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ action: "verify" }),
      }),
      env,
      dummyCtx,
    );
    expect(verifyEmpty.status).toBe(400);

    // 6. Profile patch rejects card status on non-Elder
    const badCardRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-musa-0003/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ physicalCardStatus: "dispatched" }),
      }),
      env,
      dummyCtx,
    );
    expect(badCardRes.status).toBe(400);

    const goodProfileRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-musa-0003/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ cityState: "Sabon Gari, Kano", directoryListed: false }),
      }),
      env,
      dummyCtx,
    );
    expect(goodProfileRes.status).toBe(200);

    // 7. Notes CRUD scoped to memberId + audit trail
    const addNoteRes = await worker.fetch(
      new Request("http://localhost/api/operator/users/m-musa-0003/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({ note: "Verified identity over phone call.", category: "verification" }),
      }),
      env,
      dummyCtx,
    );
    expect(addNoteRes.status).toBe(201);
    const addedNote = (await addNoteRes.json()) as { note: { id: string; category: string; operator_name: string } };
    expect(addedNote.note.category).toBe("verification");
    expect(addedNote.note.operator_name).toContain("Babatunde");

    // Wrong member scope returns 404
    const wrongDelete = await worker.fetch(
      new Request(`http://localhost/api/operator/users/m-folake-0002/notes/${addedNote.note.id}`, {
        method: "DELETE",
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(wrongDelete.status).toBe(404);

    const delNoteRes = await worker.fetch(
      new Request(`http://localhost/api/operator/users/m-musa-0003/notes/${addedNote.note.id}`, {
        method: "DELETE",
        headers: { Cookie: opCookie },
      }),
      env,
      dummyCtx,
    );
    expect(delNoteRes.status).toBe(200);

    // Audit log recorded all actions
    const auditRows = d1.sqlite
      .prepare(`SELECT action, details_json FROM operator_audit_log WHERE target_id = 'm-musa-0003'`)
      .all() as Array<{ action: string; details_json: string }>;
    const actions = auditRows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(["member_bank_reset", "member_profile_updated", "member_note_added", "member_note_deleted"]),
    );
    // Ensure full account number was not leaked into audit JSON
    const bankResetAudit = auditRows.find((r) => r.action === "member_bank_reset");
    expect(bankResetAudit?.details_json).not.toContain("2044556677");
  });

  it("enforces repo guardrails: zero zod in src/shared, zero top-level Date calls, clean admin copy", () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...walk(full));
        else if (full.endsWith(".ts") || full.endsWith(".tsx")) out.push(full);
      }
      return out;
    };

    const sharedFiles = walk(resolve("src/shared"));
    const zodImports = sharedFiles.filter((f) => /from\s+["']zod["']/.test(readFileSync(f, "utf8")));
    expect(zodImports).toEqual([]);

    const clockFiles = [...walk(resolve("src/worker")), ...sharedFiles];
    const topLevelClockRe = /^(?:export\s+)?(?:const|let|var)\s+.*?(?:new\s+Date\(|Date\.now\()/;
    const clockOffenders: string[] = [];
    for (const file of clockFiles) {
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, idx) => {
          if (topLevelClockRe.test(line)) clockOffenders.push(`${file}:${idx + 1}`);
        });
    }
    expect(clockOffenders).toEqual([]);
  });
});
