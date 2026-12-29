// Meta (Facebook) Browser Pixel Library for Community Agent Program
// Modeled on Viketa's battle-tested reliability layer:
// - Synchronous fbq queue stub before fbevents.js finishes downloading
// - 3x retry script loader for mobile Nigerian networks
// - Multi-alias memory + localStorage deduplication
// - Keepalive direct HTTP beacon fallback on tab hide / unload / 3.5s timeout
// - Exact shared event_id with Server CAPI for Meta deduplication
// - Zero hardcoded Pixel IDs — reads live config from window.__CAP_META__ & /api/public/config

import {
  buildInitiateCheckoutEventId,
  buildLeadEventId,
  buildPurchaseEventId,
  buildRegistrationEventId,
  DEFAULT_META_PUBLIC_CONFIG,
  sanitizeMetaPixelId,
  type MetaEventName,
  type MetaTrackingPublicConfig,
} from "../../shared/meta";
import { getMetaAttributionPayload } from "./metaAttribution";

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fbq?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _fbq?: any;
    __CAP_META__?: MetaTrackingPublicConfig;
    __cap_pixel_initialized?: boolean;
    __cap_pixel_id?: string;
    __cap_pixel_matching_sig?: string;
  }
}

export interface MetaMemberMatchInput {
  id: string;
  phone_e164?: string | null;
  full_name?: string | null;
  email?: string | null;
  gender?: "female" | "male" | null;
  state_of_residence?: string | null;
  city_state?: string | null;
}

const TRACKED_PURCHASES_KEY = "cap_meta_tracked_purchases_v1";
const TRACKED_REGS_KEY = "cap_meta_tracked_regs_v1";
const TRACKED_CHECKOUTS_KEY = "cap_meta_tracked_checkouts_v1";
const LEAD_TRACKED_SESSION_KEY = "cap_meta_lead_tracked_v1";
const LEAD_SESSION_ID_KEY = "cap_meta_lead_sid_v1";

const inMemoryPurchases = new Set<string>();
const inMemoryRegs = new Set<string>();
const inMemoryCheckouts = new Set<string>();
let inMemoryLeadTracked = false;
let scriptRetryCount = 0;
const MAX_SCRIPT_RETRIES = 3;

let runtimeConfig: MetaTrackingPublicConfig =
  typeof window !== "undefined" && window.__CAP_META__
    ? { ...DEFAULT_META_PUBLIC_CONFIG, ...window.__CAP_META__ }
    : { ...DEFAULT_META_PUBLIC_CONFIG };

let pendingInitialPageView = false;

const isProductionHost = (): boolean => {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  return host !== "localhost" && host !== "127.0.0.1";
};

function getActivePixelId(): string {
  if (!runtimeConfig.pixelEnabled) return "";
  return sanitizeMetaPixelId(runtimeConfig.pixelId);
}

/** Update live Pixel config when /api/public/config resolves */
export function syncMetaPixelConfig(cfg?: MetaTrackingPublicConfig | null): void {
  if (!cfg) return;
  runtimeConfig = {
    pixelEnabled: Boolean(cfg.pixelEnabled),
    pixelId: sanitizeMetaPixelId(cfg.pixelId),
    domainVerification: cfg.domainVerification || "",
    iabBreakoutEnabled: Boolean(cfg.iabBreakoutEnabled),
    capiEnabled: Boolean(cfg.capiEnabled),
  };
  if (typeof window !== "undefined") {
    window.__CAP_META__ = runtimeConfig;
  }
  const activeId = getActivePixelId();
  if (activeId && isProductionHost() && (pendingInitialPageView || !window.__cap_pixel_initialized)) {
    pendingInitialPageView = false;
    initMetaPixel();
  }
}

function ensureFbqStub(): void {
  if (typeof window === "undefined" || window.fbq) return;
  /* eslint-disable */
  const f: any = window;
  if (f.fbq) return;
  const n: any = function () {
    n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
  };
  f.fbq = n;
  if (!f._fbq) f._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  /* eslint-enable */
}

function loadFbScript(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (typeof window.fbq?.callMethod === "function") return;
  if (document.getElementById("cap-fb-pixel-script")) return;

  const script = document.createElement("script");
  script.id = "cap-fb-pixel-script";
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  script.onerror = () => {
    try {
      script.remove();
    } catch {
      // Ignore DOM errors
    }
    if (scriptRetryCount < MAX_SCRIPT_RETRIES) {
      scriptRetryCount += 1;
      window.setTimeout(loadFbScript, scriptRetryCount * 1000);
    }
  };

  const firstScript = document.getElementsByTagName("script")[0];
  if (firstScript?.parentNode) {
    firstScript.parentNode.insertBefore(script, firstScript);
  } else if (document.head) {
    document.head.appendChild(script);
  }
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

function buildAdvancedMatchingPayload(member?: MetaMemberMatchInput | null): Record<string, string> {
  if (!member) return {};
  const out: Record<string, string> = { country: "ng" };
  const digits = (member.phone_e164 || "").replace(/\D/g, "");
  if (digits) out.ph = digits;
  if (member.email?.trim()) out.em = member.email.trim().toLowerCase();
  const rawTokens = (member.full_name || "")
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-zA-Z]/g, "").toLowerCase())
    .filter(Boolean);
  const strippedTokens = rawTokens.filter((t) => !META_NAME_HONORIFICS.has(t));
  const tokens = strippedTokens.length > 0 ? strippedTokens : rawTokens;
  if (tokens.length >= 1) out.fn = tokens[0];
  if (tokens.length >= 2) out.ln = tokens[tokens.length - 1];
  if (member.gender === "female") out.ge = "f";
  else if (member.gender === "male") out.ge = "m";
  const st = (member.state_of_residence || member.city_state || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 32);
  if (st) out.st = st;
  if (member.id) out.external_id = member.id;
  return out;
}

function ensurePixelInitialized(member?: MetaMemberMatchInput | null): string {
  const activeId = getActivePixelId();
  if (!activeId) return "";
  ensureFbqStub();
  if (!window.__cap_pixel_initialized || window.__cap_pixel_id !== activeId) {
    window.__cap_pixel_id = activeId;
    window.__cap_pixel_initialized = true;
    const match = buildAdvancedMatchingPayload(member);
    if (Object.keys(match).length > 0) {
      window.__cap_pixel_matching_sig = JSON.stringify(match);
      window.fbq("init", activeId, match);
    } else {
      window.fbq("init", activeId);
    }
  }
  return activeId;
}

/** Update Meta Pixel Advanced Matching parameters once member data is loaded */
export function setMetaAdvancedMatching(member?: MetaMemberMatchInput | null): void {
  if (!member || !isProductionHost()) return;
  const activeId = getActivePixelId();
  if (!activeId) return;
  ensureFbqStub();
  const match = buildAdvancedMatchingPayload(member);
  const sig = JSON.stringify(match);
  if (window.__cap_pixel_matching_sig === sig && window.__cap_pixel_id === activeId) return;
  window.__cap_pixel_id = activeId;
  window.__cap_pixel_initialized = true;
  window.__cap_pixel_matching_sig = sig;
  window.fbq("init", activeId, match);
}

function normalizeIds(ids: (string | undefined | null)[]): string[] {
  return Array.from(
    new Set(
      ids
        .filter((id): id is string => Boolean(id))
        .map((id) => String(id).trim())
        .filter((id) => id.length > 0),
    ),
  );
}

function getPersistedSet(storageKey: string): Set<string> {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function persistIds(storageKey: string, memSet: Set<string>, ids: (string | undefined | null)[]): void {
  const valid = normalizeIds(ids);
  if (valid.length === 0) return;
  valid.forEach((id) => memSet.add(id));
  if (typeof localStorage === "undefined") return;
  try {
    const set = getPersistedSet(storageKey);
    valid.forEach((id) => set.add(id));
    localStorage.setItem(storageKey, JSON.stringify(Array.from(set).slice(-500)));
  } catch {
    // Ignore storage quota errors
  }
}

export function isMetaRegistrationTracked(ids: (string | undefined | null)[]): boolean {
  const valid = normalizeIds(ids);
  if (valid.length === 0) return false;
  if (valid.some((id) => inMemoryRegs.has(id))) return true;
  const persisted = getPersistedSet(TRACKED_REGS_KEY);
  return valid.some((id) => persisted.has(id));
}

export function isMetaPurchaseTracked(ids: (string | undefined | null)[]): boolean {
  const valid = normalizeIds(ids);
  if (valid.length === 0) return false;
  if (valid.some((id) => inMemoryPurchases.has(id))) return true;
  const persisted = getPersistedSet(TRACKED_PURCHASES_KEY);
  return valid.some((id) => persisted.has(id));
}

export function markMetaPurchaseTracked(ids: (string | undefined | null)[]): void {
  persistIds(TRACKED_PURCHASES_KEY, inMemoryPurchases, ids);
}

function sendBeaconImage(url: string): void {
  try {
    const img = new Image(1, 1);
    img.src = url;
  } catch {
    // Ignore Image beacon errors
  }
}

function getSanitizedLocationHref(): string {
  try {
    const u = new URL(window.location.href);
    for (const k of ["ref", "referral", "reference", "token"]) {
      u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return window.location.origin + window.location.pathname;
  }
}

let beaconEventCounter = 0;

function sendFallbackPixelBeacon(
  pixelId: string,
  eventName: string,
  customData?: Record<string, string | number | boolean | string[]>,
  eventID?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    beaconEventCounter += 1;
    const params = new URLSearchParams();
    params.set("id", pixelId);
    params.set("ev", eventName);
    params.set("dl", getSanitizedLocationHref());
    params.set("rl", document.referrer || "");
    params.set("if", "false");
    params.set("ts", String(Date.now()));
    if (customData) {
      Object.entries(customData).forEach(([k, v]) => {
        params.set(`cd[${k}]`, Array.isArray(v) ? JSON.stringify(v) : String(v));
      });
    }
    const attr = getMetaAttributionPayload();
    if (attr.fbc) params.set("fbc", attr.fbc);
    if (attr.fbp) params.set("fbp", attr.fbp);
    params.set("sw", String(window.screen?.width || 0));
    params.set("sh", String(window.screen?.height || 0));
    params.set("r", "stable");
    params.set("ec", String(beaconEventCounter));
    params.set("it", String(Date.now()));
    if (eventID) params.set("eid", eventID);

    const url = `https://www.facebook.com/tr?${params.toString()}`;
    if (typeof fetch === "function") {
      fetch(url, {
        method: "GET",
        mode: "no-cors",
        keepalive: true,
        credentials: "include",
      }).catch(() => sendBeaconImage(url));
    } else {
      sendBeaconImage(url);
    }
  } catch {
    // Ignore beacon fallback errors
  }
}

function removeEventFromFbqQueue(eventName: string, eventID?: string): void {
  try {
    const q = window.fbq?.queue;
    if (!Array.isArray(q)) return;
    for (let i = q.length - 1; i >= 0; i--) {
      const item = q[i];
      if (!item || item.length < 2) continue;
      if (item[0] === "track" && item[1] === eventName) {
        const itemEventId = item[3]?.eventID;
        if (!eventID || !itemEventId || itemEventId === eventID) {
          q.splice(i, 1);
        }
      }
    }
  } catch {
    // Ignore queue inspection errors
  }
}

function scheduleBeaconFallback(
  pixelId: string,
  eventName: MetaEventName,
  customData: Record<string, string | number | boolean | string[]> | undefined,
  canonicalId: string | undefined,
  storageKey: string,
  memSet: Set<string>,
  allIds: string[],
): void {
  if (typeof window.fbq?.callMethod === "function") {
    persistIds(storageKey, memSet, allIds);
    return;
  }

  let settled = false;
  let pollInterval: ReturnType<typeof setInterval> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  function cleanup() {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    window.removeEventListener("pagehide", flushIfNeeded);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  function flushIfNeeded() {
    if (settled) return;
    settled = true;
    cleanup();
    if (typeof window.fbq?.callMethod !== "function") {
      removeEventFromFbqQueue(eventName, canonicalId);
      sendFallbackPixelBeacon(pixelId, eventName, customData, canonicalId);
    }
    persistIds(storageKey, memSet, allIds);
  }

  function onVisibility() {
    if (document.visibilityState === "hidden") flushIfNeeded();
  }

  window.addEventListener("pagehide", flushIfNeeded, { once: true });
  document.addEventListener("visibilitychange", onVisibility);

  pollInterval = setInterval(() => {
    if (settled) return;
    if (typeof window.fbq?.callMethod === "function") {
      settled = true;
      cleanup();
      persistIds(storageKey, memSet, allIds);
    }
  }, 100);

  fallbackTimer = setTimeout(flushIfNeeded, 3500);
}

/** Initialize Meta Pixel on app boot and fire the initial PageView */
export function initMetaPixel(): void {
  if (typeof window === "undefined" || !isProductionHost()) return;
  const activeId = getActivePixelId();
  if (!activeId) {
    pendingInitialPageView = true;
    return;
  }
  if (window.__cap_pixel_initialized && window.__cap_pixel_id === activeId) return;
  ensurePixelInitialized();
  window.fbq("track", "PageView");

  if (document.readyState === "complete" || document.readyState === "interactive") {
    window.setTimeout(loadFbScript, 150);
  } else {
    window.addEventListener("DOMContentLoaded", () => window.setTimeout(loadFbScript, 150), { once: true });
    window.addEventListener("load", loadFbScript, { once: true });
  }
}

export function trackMetaPageView(): void {
  if (!isProductionHost()) return;
  const activeId = ensurePixelInitialized();
  if (!activeId) return;
  loadFbScript();
  window.fbq?.("track", "PageView");
}

export function trackMetaViewContent(params: {
  contentName: string;
  contentCategory?: string;
  value?: number;
}): void {
  if (!isProductionHost()) return;
  const activeId = ensurePixelInitialized();
  if (!activeId) return;
  loadFbScript();
  const payload: Record<string, string | number> = {
    content_name: params.contentName,
  };
  if (params.contentCategory) payload.content_category = params.contentCategory;
  if (params.value && params.value > 0) {
    payload.value = params.value;
    payload.currency = "NGN";
  }
  window.fbq?.("track", "ViewContent", payload);
}

export function trackMetaLead(): void {
  if (!isProductionHost()) return;
  const activeId = ensurePixelInitialized();
  if (!activeId) return;
  if (inMemoryLeadTracked) return;
  let sid = "";
  try {
    if (sessionStorage.getItem(LEAD_TRACKED_SESSION_KEY) === "1") {
      inMemoryLeadTracked = true;
      return;
    }
    sid = sessionStorage.getItem(LEAD_SESSION_ID_KEY) || "";
    if (!sid) {
      sid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(LEAD_SESSION_ID_KEY, sid);
    }
    sessionStorage.setItem(LEAD_TRACKED_SESSION_KEY, "1");
  } catch {
    sid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
  inMemoryLeadTracked = true;
  loadFbScript();
  const eventID = buildLeadEventId(sid);
  window.fbq?.("track", "Lead", { content_name: "Join Form Viewed" }, { eventID });
}

export function trackMetaCompleteRegistration(
  memberId: string,
  member?: MetaMemberMatchInput | null,
): void {
  const cleanId = String(memberId || "").trim();
  if (!cleanId) return;
  const canonicalId = buildRegistrationEventId(cleanId);
  const allIds = normalizeIds([cleanId, canonicalId]);

  if (!isProductionHost()) return;
  if (isMetaRegistrationTracked(allIds)) {
    persistIds(TRACKED_REGS_KEY, inMemoryRegs, allIds);
    return;
  }
  allIds.forEach((id) => inMemoryRegs.add(id));

  const activeId = ensurePixelInitialized(member);
  if (!activeId) return;
  if (member) setMetaAdvancedMatching(member);
  loadFbScript();

  const customData: Record<string, string | number | boolean> = {
    status: true,
    content_name: "Community Agent Registration",
  };
  window.fbq?.("track", "CompleteRegistration", customData, { eventID: canonicalId });
  scheduleBeaconFallback(
    activeId,
    "CompleteRegistration",
    customData,
    canonicalId,
    TRACKED_REGS_KEY,
    inMemoryRegs,
    allIds,
  );
}

export function trackMetaInitiateCheckout(params: {
  reference: string;
  value: number;
  tierId?: string;
  tierName?: string;
  member?: MetaMemberMatchInput | null;
}): void {
  const cleanRef = String(params.reference || "").trim();
  if (!cleanRef) return;
  const canonicalId = buildInitiateCheckoutEventId(cleanRef);
  const allIds = normalizeIds([cleanRef, canonicalId]);

  if (!isProductionHost()) return;
  if (allIds.some((id) => inMemoryCheckouts.has(id)) || Array.from(getPersistedSet(TRACKED_CHECKOUTS_KEY)).some((id) => allIds.includes(id))) {
    return;
  }
  allIds.forEach((id) => inMemoryCheckouts.add(id));

  const activeId = ensurePixelInitialized(params.member);
  if (!activeId) return;
  if (params.member) setMetaAdvancedMatching(params.member);
  loadFbScript();

  const numericValue = Number.isFinite(Number(params.value)) && Number(params.value) > 0 ? Number(params.value) : 0;
  const customData: Record<string, string | number | boolean | string[]> = {
    currency: "NGN",
    num_items: 1,
    content_type: "product",
  };
  if (numericValue > 0) customData.value = numericValue;
  if (params.tierName) customData.content_name = params.tierName;
  if (params.tierId) customData.content_ids = [params.tierId];

  window.fbq?.("track", "InitiateCheckout", customData, { eventID: canonicalId });
  scheduleBeaconFallback(
    activeId,
    "InitiateCheckout",
    customData,
    canonicalId,
    TRACKED_CHECKOUTS_KEY,
    inMemoryCheckouts,
    allIds,
  );
}

export function trackMetaPurchase(params: {
  reference: string;
  txId?: string | null;
  memberId?: string | null;
  purpose?: "initial_stake" | "tier_upgrade";
  value: number;
  tierId?: string;
  tierName?: string;
  member?: MetaMemberMatchInput | null;
}): void {
  const cleanRef = String(params.reference || "").trim();
  if (!cleanRef) return;
  const canonicalId = buildPurchaseEventId(cleanRef);
  const aliasIds = normalizeIds([
    canonicalId,
    cleanRef,
    params.txId ?? undefined,
    params.purpose === "initial_stake" && params.memberId
      ? `membership_user_${params.memberId}`
      : undefined,
  ]);

  if (!isProductionHost()) return;
  if (isMetaPurchaseTracked(aliasIds)) {
    markMetaPurchaseTracked(aliasIds);
    return;
  }
  aliasIds.forEach((id) => inMemoryPurchases.add(id));

  const activeId = ensurePixelInitialized(params.member);
  if (!activeId) return;
  if (params.member) setMetaAdvancedMatching(params.member);
  loadFbScript();

  const numericValue = Number.isFinite(Number(params.value)) && Number(params.value) > 0 ? Number(params.value) : 0;
  const customData: Record<string, string | number | boolean | string[]> = {
    currency: "NGN",
    num_items: 1,
    content_type: "product",
    order_id: cleanRef,
  };
  if (numericValue > 0) customData.value = numericValue;
  if (params.tierName) customData.content_name = params.tierName;
  if (params.tierId) customData.content_ids = [params.tierId];

  window.fbq?.("track", "Purchase", customData, { eventID: canonicalId });
  scheduleBeaconFallback(
    activeId,
    "Purchase",
    customData,
    canonicalId,
    TRACKED_PURCHASES_KEY,
    inMemoryPurchases,
    aliasIds,
  );
}

/** Admin test helper: bypasses localhost guard to verify browser Pixel firing */
export function forceTrackMetaTestEvent(
  eventName: MetaEventName,
  valueNgn = 15000,
): { ok: boolean; pixelId: string; eventId: string; message: string } {
  const activeId = getActivePixelId();
  if (!activeId) {
    return {
      ok: false,
      pixelId: "",
      eventId: "",
      message: "Save a valid Meta Pixel ID and enable Browser Pixel first.",
    };
  }
  ensurePixelInitialized();
  loadFbScript();
  const eventId = `test_px_${eventName.toLowerCase()}_${Date.now().toString(36)}`;
  const payload: Record<string, unknown> =
    eventName === "Purchase" || eventName === "InitiateCheckout"
      ? { value: valueNgn, currency: "NGN", content_name: `CAP Admin Test (${eventName})` }
      : eventName === "CompleteRegistration"
        ? { status: true, content_name: "CAP Admin Test Registration" }
        : { content_name: `CAP Admin Test (${eventName})` };

  window.fbq?.("track", eventName, payload, { eventID: eventId });
  return {
    ok: true,
    pixelId: activeId,
    eventId,
    message: `Sent browser ${eventName} test event to Pixel ${activeId}.`,
  };
}
