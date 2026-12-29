import type { MetaCapiSendResult, MetaEventName } from "../../shared/meta";
import { getMetaTrackingServerConfig } from "./config";
import { logError, logInfo } from "./env";

const META_GRAPH_API_VERSION = "v21.0";

export interface MetaCapiUserInput {
  memberId?: string | null;
  phoneE164?: string | null;
  fullName?: string | null;
  email?: string | null;
  gender?: "female" | "male" | null;
  state?: string | null;
  city?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
}

export interface MetaCapiEventInput {
  eventId: string;
  eventName: MetaEventName;
  eventSourceUrl?: string | null;
  user: MetaCapiUserInput;
  customData?: Record<string, string | number | boolean | string[] | null | undefined>;
  valueNgn?: number | null;
  currency?: string;
  testEventCodeOverride?: string | null;
  forceTest?: boolean;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const val = part.slice(eqIdx + 1).trim();
      if (!val) return null;
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function extractClientIp(headers: Headers): string | null {
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || null;
}

export async function sha256HexLower(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeStateForMeta(raw?: string | null): string {
  if (!raw) return "";
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 32);
}

const META_NAME_HONORIFICS = new Set([
  "mr",
  "mrs",
  "miss",
  "ms",
  "dr",
  "prof",
  "chief",
  "elder",
  "pastor",
  "rev",
  "alhaji",
  "alhaja",
  "hajiya",
  "mallam",
  "malam",
  "madam",
  "mama",
  "baba",
  "iya",
  "eng",
  "engr",
  "hon",
  "sir",
  "lady",
]);

/** Build hashed & raw Meta Conversions API user_data for highest Event Match Quality */
export async function buildMetaUserData(input: MetaCapiUserInput): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};

  const phoneDigits = input.phoneE164 ? input.phoneE164.replace(/\D/g, "") : "";
  if (phoneDigits) out.ph = [await sha256HexLower(phoneDigits)];

  if (input.email && input.email.trim()) {
    out.em = [await sha256HexLower(input.email.trim().toLowerCase())];
  }

  const rawTokens = (input.fullName || "")
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-zA-Z]/g, "").toLowerCase())
    .filter(Boolean);
  const strippedTokens = rawTokens.filter((t) => !META_NAME_HONORIFICS.has(t));
  const nameTokens = strippedTokens.length > 0 ? strippedTokens : rawTokens;
  if (nameTokens.length >= 1) out.fn = [await sha256HexLower(nameTokens[0])];
  if (nameTokens.length >= 2) out.ln = [await sha256HexLower(nameTokens[nameTokens.length - 1])];

  if (input.gender === "female") out.ge = [await sha256HexLower("f")];
  else if (input.gender === "male") out.ge = [await sha256HexLower("m")];

  const st = normalizeStateForMeta(input.state || input.city);
  if (st) out.st = [await sha256HexLower(st)];

  out.country = [await sha256HexLower("ng")];

  if (input.memberId && input.memberId.trim()) {
    out.external_id = [await sha256HexLower(input.memberId.trim())];
  }

  if (input.fbc && input.fbc.trim()) out.fbc = input.fbc.trim().slice(0, 255);
  if (input.fbp && input.fbp.trim()) out.fbp = input.fbp.trim().slice(0, 255);
  if (input.clientIp && input.clientIp.trim()) out.client_ip_address = input.clientIp.trim().slice(0, 64);
  if (input.userAgent && input.userAgent.trim()) out.client_user_agent = input.userAgent.trim().slice(0, 512);

  return out;
}

async function writeCapiLog(
  db: D1Database,
  row: {
    eventId: string;
    eventName: string;
    memberId?: string | null;
    pixelId: string;
    valueNgn?: number | null;
    status: "sent" | "failed" | "skipped";
    httpStatus: number | null;
    responseSummary: string;
    isTest: boolean;
  },
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO meta_capi_logs (
           id, event_id, event_name, member_id, pixel_id, value_ngn,
           status, http_status, response_summary, is_test, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        `capi-${crypto.randomUUID()}`,
        row.eventId,
        row.eventName,
        row.memberId ?? null,
        row.pixelId || "",
        row.valueNgn ?? null,
        row.status,
        row.httpStatus,
        row.responseSummary.slice(0, 500),
        row.isTest ? 1 : 0,
        new Date().toISOString(),
      )
      .run();
  } catch {
    // Non-fatal logging failure (never interrupt member signup/payment)
  }
}

/**
 * Send a single server-side event to Meta Conversions API (CAPI).
 * Safe to invoke inside `waitUntil` or directly from the Admin Test Tool.
 */
export async function sendMetaCapiEvent(
  db: D1Database,
  env: Env,
  input: MetaCapiEventInput,
): Promise<MetaCapiSendResult> {
  const cfg = await getMetaTrackingServerConfig(db, env);
  const isTest = Boolean(input.forceTest);

  if (!isTest && (!cfg.capiEnabled || !cfg.pixelId || !cfg.accessToken)) {
    const reason = !cfg.capiEnabled
      ? "Server CAPI is turned off."
      : !cfg.pixelId
        ? "Meta Pixel ID is missing."
        : "CAPI Access Token is missing.";
    return {
      ok: false,
      status: "skipped",
      httpStatus: null,
      eventId: input.eventId,
      responseSummary: reason,
    };
  }

  if (isTest && (!cfg.pixelId || !cfg.accessToken)) {
    const msg = !cfg.pixelId
      ? "Add and save your Meta Pixel ID before sending a server test event."
      : "Add and save your Meta CAPI Access Token before sending a server test event.";
    return {
      ok: false,
      status: "skipped",
      httpStatus: null,
      eventId: input.eventId,
      responseSummary: msg,
      error: msg,
    };
  }

  const userData = await buildMetaUserData(input.user);
  const customData: Record<string, unknown> = {};
  if (input.customData) {
    for (const [k, v] of Object.entries(input.customData)) {
      if (v !== undefined && v !== null && v !== "") customData[k] = v;
    }
  }
  if (typeof input.valueNgn === "number" && Number.isFinite(input.valueNgn) && input.valueNgn > 0) {
    customData.value = input.valueNgn;
    customData.currency = input.currency || "NGN";
  }

  const eventPayload: Record<string, unknown> = {
    event_name: input.eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: input.eventId,
    action_source: "website",
    user_data: userData,
  };
  if (input.eventSourceUrl && input.eventSourceUrl.trim()) {
    eventPayload.event_source_url = input.eventSourceUrl.trim().slice(0, 512);
  }
  if (Object.keys(customData).length > 0) {
    eventPayload.custom_data = customData;
  }

  const effectiveTestCode = (input.testEventCodeOverride ?? cfg.testEventCode ?? "").trim();
  const bodyPayload: Record<string, unknown> = {
    data: [eventPayload],
    access_token: cfg.accessToken,
  };
  if (effectiveTestCode) {
    bodyPayload.test_event_code = effectiveTestCode;
  }

  const endpoint = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${cfg.pixelId}/events`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(8000),
    });

    const text = await res.text();
    let summary = text.slice(0, 400);
    try {
      const json = JSON.parse(text) as {
        events_received?: number;
        fbtrace_id?: string;
        error?: { message?: string; code?: number };
      };
      if (res.ok && json.events_received !== undefined) {
        summary = `events_received=${json.events_received}${json.fbtrace_id ? ` fbtrace=${json.fbtrace_id}` : ""}`;
      } else if (json.error?.message) {
        summary = `Meta error${json.error.code ? ` ${json.error.code}` : ""}: ${json.error.message}`;
      }
    } catch {
      // Keep raw snippet
    }

    const status: "sent" | "failed" = res.ok ? "sent" : "failed";
    await writeCapiLog(db, {
      eventId: input.eventId,
      eventName: input.eventName,
      memberId: input.user.memberId,
      pixelId: cfg.pixelId,
      valueNgn: typeof input.valueNgn === "number" ? Math.round(input.valueNgn) : null,
      status,
      httpStatus: res.status,
      responseSummary: summary,
      isTest,
    });

    if (res.ok) {
      logInfo("meta_capi_event_sent", { eventName: input.eventName, eventId: input.eventId, isTest });
    } else {
      logError("meta_capi_event_failed", summary, {
        eventName: input.eventName,
        eventId: input.eventId,
        httpStatus: res.status,
      });
    }

    return {
      ok: res.ok,
      status,
      httpStatus: res.status,
      eventId: input.eventId,
      responseSummary: summary,
      ...(res.ok ? {} : { error: summary }),
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await writeCapiLog(db, {
      eventId: input.eventId,
      eventName: input.eventName,
      memberId: input.user.memberId,
      pixelId: cfg.pixelId,
      valueNgn: typeof input.valueNgn === "number" ? Math.round(input.valueNgn) : null,
      status: "failed",
      httpStatus: null,
      responseSummary: errMsg,
      isTest,
    });
    logError("meta_capi_network_error", err, { eventName: input.eventName, eventId: input.eventId });
    return {
      ok: false,
      status: "failed",
      httpStatus: null,
      eventId: input.eventId,
      responseSummary: errMsg,
      error: "Could not reach Meta servers right now. Please try again in a moment.",
    };
  }
}

/** Convenience helper to load a member's attribution columns for Purchase CAPI */
export async function getMemberForMetaCapi(db: D1Database, memberId: string) {
  return db
    .prepare(
      `SELECT id, phone_e164, full_name, email, gender, state_of_residence, city_state,
              meta_fbc, meta_fbp, meta_client_ip, meta_user_agent
       FROM members WHERE id = ?`,
    )
    .bind(memberId)
    .first<{
      id: string;
      phone_e164: string;
      full_name: string;
      email: string | null;
      gender: "female" | "male" | null;
      state_of_residence: string | null;
      city_state: string | null;
      meta_fbc: string | null;
      meta_fbp: string | null;
      meta_client_ip: string | null;
      meta_user_agent: string | null;
    }>();
}
