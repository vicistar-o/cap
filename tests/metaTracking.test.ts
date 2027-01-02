import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildChromeIntentUrl, isAndroidMetaIAB } from "../src/client/lib/androidBreakout";
import {
  buildInitiateCheckoutEventId,
  buildLeadEventId,
  buildPurchaseEventId,
  buildRegistrationEventId,
  maskSecretToken,
  sanitizeMetaDomainVerification,
  sanitizeMetaPixelId,
} from "../src/shared/meta";
import worker from "../src/worker/index";
import { hmacSha256Hex } from "../src/worker/lib/crypto";
import { buildMetaUserData, sha256HexLower } from "../src/worker/lib/metaCapi";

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
    KORAPAY_PAYOUT_LIVE: "true",
    KORAPAY_PUBLIC_KEY: "pk_test_cap_123",
    KORAPAY_SECRET_KEY: "sk_test_cap_secret",
    SESSION_PEPPER: "",
    ASSETS: {
      fetch: async () =>
        new Response(
          `<!doctype html><html><head><link rel="canonical" href="/" /><meta property="og:url" content="/" /><meta property="og:image" content="/og-card.png" /><meta name="twitter:image" content="/og-card.png" /></head><body>CAP</body></html>`,
          {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          },
        ),
    } as unknown as Fetcher,
  };
}

const waitUntilPromises: Promise<unknown>[] = [];
const dummyCtx = {
  waitUntil: (p: Promise<unknown>) => {
    waitUntilPromises.push(p);
  },
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function extractCookiePair(res: Response): string {
  const raw = res.headers.get("set-cookie") || "";
  return raw.split(";")[0] || "";
}

describe("Meta Tracking, CAPI Deduplication & Android WebView Breakout", () => {
  let d1: ReturnType<typeof createFullTestD1>;
  let env: Env;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    waitUntilPromises.length = 0;
    d1 = createFullTestD1();
    env = makeTestEnv(d1.db);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("builds canonical event IDs and sanitizes Meta IDs, verification tokens, and secrets", () => {
    expect(buildRegistrationEventId(" m-123 ")).toBe("reg_m-123");
    expect(buildInitiateCheckoutEventId(" CAP-REF-1 ")).toBe("ic_CAP-REF-1");
    expect(buildPurchaseEventId(" CAP-REF-1 ")).toBe("pur_CAP-REF-1");
    expect(buildLeadEventId(" sess_abc ")).toBe("lead_sess_abc");

    expect(sanitizeMetaPixelId(" 12345 67890 12345 ")).toBe("123456789012345");
    expect(sanitizeMetaPixelId("abc123")).toBe("");
    expect(sanitizeMetaPixelId("123")).toBe("");

    expect(sanitizeMetaDomainVerification("5239vivetnfz74g96ca2nsayl0wolr")).toBe(
      "5239vivetnfz74g96ca2nsayl0wolr",
    );
    expect(
      sanitizeMetaDomainVerification(
        `<meta name="facebook-domain-verification" content="verify_token_12345678" />`,
      ),
    ).toBe("verify_token_12345678");
    expect(sanitizeMetaDomainVerification("<script>alert(1)</script>")).toBe("");

    expect(maskSecretToken("EAA1234567890xyz")).toBe("EAA1…0xyz");
    expect(maskSecretToken("short")).toBe("••••");
    expect(maskSecretToken("")).toBeNull();
  });

  it("detects Android Meta In-App Browser accurately and preserves params while stripping #_=_", () => {
    const androidFbUa =
      "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/en_US;FBAV/380.0.0.0.100;]";
    const androidIgUa =
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/119.0.0.0 Mobile Safari/537.36 Instagram 301.0.0.0.10";
    const iosFbUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/440.0.0.0.0]";
    const chromeUa =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36";

    expect(
      isAndroidMetaIAB({ userAgent: androidFbUa, hostname: "community.velocitywork.xyz", skipStorageCheck: true }),
    ).toBe(true);
    expect(
      isAndroidMetaIAB({ userAgent: androidIgUa, hostname: "community.velocitywork.xyz", skipStorageCheck: true }),
    ).toBe(true);
    expect(
      isAndroidMetaIAB({ userAgent: iosFbUa, hostname: "community.velocitywork.xyz", skipStorageCheck: true }),
    ).toBe(false);
    expect(
      isAndroidMetaIAB({ userAgent: chromeUa, hostname: "community.velocitywork.xyz", skipStorageCheck: true }),
    ).toBe(false);
    expect(
      isAndroidMetaIAB({ userAgent: androidFbUa, hostname: "localhost", skipStorageCheck: true }),
    ).toBe(false);
    expect(
      isAndroidMetaIAB({
        userAgent: androidFbUa,
        hostname: "community.velocitywork.xyz",
        search: "?no_breakout=1",
        skipStorageCheck: true,
      }),
    ).toBe(false);
    expect(
      isAndroidMetaIAB({
        userAgent: androidFbUa,
        hostname: "community.velocitywork.xyz",
        iabBreakoutEnabled: false,
        skipStorageCheck: true,
      }),
    ).toBe(false);

    const intent = buildChromeIntentUrl({
      host: "community.velocitywork.xyz",
      pathname: "/join",
      search: "?ref=ADE&fbclid=IwAR123&utm_source=facebook",
      hash: "#_=_",
    });
    expect(intent).toContain(
      "intent://community.velocitywork.xyz/join?ref=ADE&fbclid=IwAR123&utm_source=facebook#Intent;scheme=https;package=com.android.chrome;",
    );
    expect(intent).not.toContain("#_=_");
    expect(intent).toContain(
      encodeURIComponent("https://community.velocitywork.xyz/join?ref=ADE&fbclid=IwAR123&utm_source=facebook"),
    );
  });

  it("injects domain verification and window.__CAP_META__ safely with zero secret leakage and sets Referrer-Policy", async () => {
    d1.sqlite
      .prepare(
        `UPDATE system_config SET
           meta_pixel_enabled = 1,
           meta_pixel_id = '998877665544332',
           meta_domain_verification = 'verify_cap_domain_1234',
           meta_iab_breakout_enabled = 1,
           meta_capi_enabled = 1,
           meta_capi_access_token = 'EAAB_SUPER_SECRET_TOKEN_987654',
           meta_test_event_code = 'TEST999'
         WHERE id = 'default'`,
      )
      .run();

    const htmlRes = await worker.fetch(new Request("https://community.velocitywork.xyz/join"), env, dummyCtx);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    const html = await htmlRes.text();
    expect(html).toContain(`<meta name="facebook-domain-verification" content="verify_cap_domain_1234" />`);
    expect(html).toContain(`window.__CAP_META__=`);
    expect(html).toContain(`998877665544332`);
    expect(html).toContain(
      `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=998877665544332&amp;ev=PageView&amp;noscript=1" alt="" /></noscript>`,
    );
    expect(html).not.toContain("EAAB_SUPER_SECRET_TOKEN_987654");
    expect(html).not.toContain("TEST999");

    const apiRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/public/config"),
      env,
      dummyCtx,
    );
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get("referrer-policy")).toBe("no-referrer");
    const cfgText = await apiRes.text();
    expect(cfgText).not.toContain("EAAB_SUPER_SECRET_TOKEN_987654");
    expect(cfgText).not.toContain("TEST999");
    const cfg = JSON.parse(cfgText) as { metaTracking: { pixelId: string; iabBreakoutEnabled: boolean } };
    expect(cfg.metaTracking.pixelId).toBe("998877665544332");
    expect(cfg.metaTracking.iabBreakoutEnabled).toBe(true);
  });

  it("captures attribution on signup, fires deduplicated CompleteRegistration + Purchase CAPI, and logs deliveries", async () => {
    d1.sqlite
      .prepare(
        `UPDATE system_config SET
           meta_pixel_enabled = 1,
           meta_pixel_id = '998877665544332',
           meta_capi_enabled = 1,
           meta_capi_access_token = 'EAAB_MOCK_TOKEN_123456',
           meta_test_event_code = 'TEST_CAP'
         WHERE id = 'default'`,
      )
      .run();

    const capiCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("graph.facebook.com")) {
        capiCalls.push({ url, body: JSON.parse(String(init?.body || "{}")) });
        return new Response(JSON.stringify({ events_received: 1, fbtrace_id: "TRACE_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("api.korapay.com")) {
        return new Response(
          JSON.stringify({
            status: true,
            data: { checkout_url: "https://checkout.korapay.com/mock", reference: "mock" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    // 1. Join with Meta attribution
    const joinRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/auth/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "102.89.10.22",
          "User-Agent": "Mozilla/5.0 Android Chrome",
        },
        body: JSON.stringify({
          phone: "08035557788",
          password: "pass1234",
          fullName: "Adaeze Okafor",
          gender: "female",
          birthYear: 1966,
          birthMonth: 4,
          stateOfResidence: "Enugu",
          metaAttribution: {
            fbc: "fb.1.1700000000000.IwAR_TEST_CLICK",
            fbp: "fb.1.1700000000000.999888",
            fbclid: "IwAR_TEST_CLICK",
            utmSource: "facebook",
            utmMedium: "paid_social",
            utmCampaign: "cap_seniors_enugu",
            utmContent: "video_v1",
          },
        }),
      }),
      env,
      dummyCtx,
    );
    expect(joinRes.status).toBe(201);
    const cookie = extractCookiePair(joinRes);
    const joinJson = (await joinRes.json()) as { member: { id: string } };
    const memberId = joinJson.member.id;

    await Promise.all(waitUntilPromises);
    waitUntilPromises.length = 0;

    // Attribution persisted in D1
    const savedMember = d1.sqlite
      .prepare(`SELECT meta_fbc, meta_fbp, meta_fbclid, utm_source, utm_campaign FROM members WHERE id = ?`)
      .get(memberId) as Record<string, string>;
    expect(savedMember.meta_fbc).toBe("fb.1.1700000000000.IwAR_TEST_CLICK");
    expect(savedMember.utm_source).toBe("facebook");
    expect(savedMember.utm_campaign).toBe("cap_seniors_enugu");

    // Verify CompleteRegistration CAPI payload & hashed phone
    expect(capiCalls.length).toBe(1);
    expect(capiCalls[0].url).toContain("/v21.0/998877665544332/events");
    const regEvent = (capiCalls[0].body.data as Array<Record<string, unknown>>)[0];
    expect(regEvent.event_name).toBe("CompleteRegistration");
    expect(regEvent.event_id).toBe(`reg_${memberId}`);
    const regUser = regEvent.user_data as Record<string, unknown>;
    expect(regUser.ph).toEqual([await sha256HexLower("2348035557788")]);
    expect(regUser.ge).toEqual([await sha256HexLower("f")]);
    expect(regUser.fbc).toBe("fb.1.1700000000000.IwAR_TEST_CLICK");
    expect(capiCalls[0].body.test_event_code).toBe("TEST_CAP");

    // 2. Verify bank & initialize stake -> triggers InitiateCheckout CAPI
    d1.sqlite
      .prepare(
        `UPDATE members SET bank_code = '044', bank_name = 'Access Bank', account_number = '0123456789', account_name = 'ADAEZE OKAFOR', bank_verified = 1 WHERE id = ?`,
      )
      .run(memberId);

    const initRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/payments/initialize-stake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ tier: "starter" }),
      }),
      env,
      dummyCtx,
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { reference: string; amountNgn: number };
    await Promise.all(waitUntilPromises);
    waitUntilPromises.length = 0;

    expect(capiCalls.length).toBe(2);
    const icEvent = (capiCalls[1].body.data as Array<Record<string, unknown>>)[0];
    expect(icEvent.event_name).toBe("InitiateCheckout");
    expect(icEvent.event_id).toBe(`ic_${initJson.reference}`);

    // 3. Signed Korapay webhook fires Purchase CAPI ONCE even when retried/duplicated
    const whData = {
      reference: initJson.reference,
      status: "success",
      amount: initJson.amountNgn,
      amount_paid: initJson.amountNgn,
      currency: "NGN",
    };
    const sig = await hmacSha256Hex(JSON.stringify(whData), "sk_test_cap_secret");
    const whReq = () =>
      worker.fetch(
        new Request("https://community.velocitywork.xyz/api/webhooks/korapay", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-korapay-signature": sig },
          body: JSON.stringify({ event: "charge.success", data: whData }),
        }),
        env,
        dummyCtx,
      );

    expect((await whReq()).status).toBe(200);
    await Promise.all(waitUntilPromises);
    waitUntilPromises.length = 0;

    // Duplicate delivery must NOT re-send Purchase
    expect((await whReq()).status).toBe(200);
    await Promise.all(waitUntilPromises);
    waitUntilPromises.length = 0;

    expect(capiCalls.length).toBe(3);
    const purEvent = (capiCalls[2].body.data as Array<Record<string, unknown>>)[0];
    expect(purEvent.event_name).toBe("Purchase");
    expect(purEvent.event_id).toBe(`pur_${initJson.reference}`);
    expect((purEvent.custom_data as Record<string, unknown>).value).toBe(initJson.amountNgn);

    // 4. Recent payments safety-net endpoint returns the completed purchase
    const recentRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/member/recent-payments", {
        headers: { Cookie: cookie },
      }),
      env,
      dummyCtx,
    );
    expect(recentRes.status).toBe(200);
    const recentJson = (await recentRes.json()) as { payments: Array<{ reference: string; amount_ngn: number }> };
    expect(recentJson.payments.length).toBe(1);
    expect(recentJson.payments[0].reference).toBe(initJson.reference);

    // 5. Logged in meta_capi_logs
    const logs = d1.sqlite
      .prepare(`SELECT event_name, status, event_id FROM meta_capi_logs ORDER BY created_at ASC`)
      .all() as Array<{ event_name: string; status: string; event_id: string }>;
    expect(logs.length).toBe(3);
    expect(logs.every((l) => l.status === "sent")).toBe(true);

    // 6. Operator RBAC on /api/operator/meta/*
    const deniedRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/operator/meta/logs", {
        headers: { Cookie: cookie },
      }),
      env,
      dummyCtx,
    );
    expect(deniedRes.status).toBe(403);

    d1.sqlite.prepare(`UPDATE members SET role = 'operator' WHERE id = ?`).run(memberId);
    const opLogsRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/operator/meta/logs", {
        headers: { Cookie: cookie },
      }),
      env,
      dummyCtx,
    );
    expect(opLogsRes.status).toBe(200);
    const opLogsJson = (await opLogsRes.json()) as {
      logs: Array<unknown>;
      metaTrackingAdmin: { hasCapiAccessToken: boolean; capiAccessTokenMasked: string };
    };
    expect(opLogsJson.logs.length).toBe(3);
    expect(opLogsJson.metaTrackingAdmin.hasCapiAccessToken).toBe(true);
    expect(opLogsJson.metaTrackingAdmin.capiAccessTokenMasked).toBe("EAAB…3456");

    // 7. Operator test-capi endpoint sends test event cleanly
    const testRes = await worker.fetch(
      new Request("https://community.velocitywork.xyz/api/operator/meta/test-capi", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ eventName: "Purchase", valueNgn: 15000 }),
      }),
      env,
      dummyCtx,
    );
    expect(testRes.status).toBe(200);
    expect(capiCalls.length).toBe(4);
  });

  it("hashes user data cleanly in buildMetaUserData", async () => {
    const ud = await buildMetaUserData({
      memberId: "m-1",
      phoneE164: "+2348031234567",
      fullName: "Chief Babatunde Ojo",
      gender: "male",
      state: "Lagos",
      fbc: "fb.1.1.abc",
    });
    expect(ud.fn).toEqual([await sha256HexLower("babatunde")]);
    expect(ud.ln).toEqual([await sha256HexLower("ojo")]);
    expect(ud.ph).toEqual([await sha256HexLower("2348031234567")]);
    expect(ud.ge).toEqual([await sha256HexLower("m")]);
    expect(ud.country).toEqual([await sha256HexLower("ng")]);
    expect(ud.fbc).toBe("fb.1.1.abc");
  });
});
