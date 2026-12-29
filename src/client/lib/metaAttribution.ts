// First-party Meta Ads attribution capture & persistence (fbclid, _fbc, _fbp, utm_*).
// Keeps attribution alive across Android Chrome breakout, SPA routes, and reloads.

import type { MetaAttributionPayload } from "../../shared/meta";

const STORAGE_KEY = "cap_meta_attribution_v1";
const FBC_MAX_AGE_SECONDS = 90 * 24 * 60 * 60; // 90 days

interface StoredAttribution {
  fbc?: string;
  fbp?: string;
  fbclid?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  capturedAt?: number;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined" || !document.cookie) return null;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      const val = part.slice(eq + 1).trim();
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

function writeFirstPartyCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === "undefined") return;
  try {
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function readStored(): StoredAttribution {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredAttribution;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStored(data: StoredAttribution): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Capture `fbclid` and `utm_*` parameters from the current URL query string.
 * Builds a standards-compliant Meta `_fbc` cookie (`fb.1.<ts_ms>.<fbclid>`) when `fbclid` arrives.
 */
export function captureMetaAttributionFromUrl(search?: string): void {
  if (typeof window === "undefined") return;
  try {
    const qs = search ?? window.location.search ?? "";
    const params = new URLSearchParams(qs);
    const current = readStored();
    let changed = false;

    const fbclid = (params.get("fbclid") || "").trim().slice(0, 255);
    if (fbclid) {
      const existingFbc = readCookie("_fbc") || current.fbc || "";
      if (!existingFbc.endsWith(`.${fbclid}`)) {
        const fbc = `fb.1.${Date.now()}.${fbclid}`;
        writeFirstPartyCookie("_fbc", fbc, FBC_MAX_AGE_SECONDS);
        current.fbc = fbc;
      } else {
        current.fbc = existingFbc;
      }
      current.fbclid = fbclid;
      changed = true;
    }

    const utmSource = (params.get("utm_source") || "").trim().slice(0, 120);
    const utmMedium = (params.get("utm_medium") || "").trim().slice(0, 120);
    const utmCampaign = (params.get("utm_campaign") || "").trim().slice(0, 180);
    const utmContent = (params.get("utm_content") || "").trim().slice(0, 180);

    if (utmSource) {
      current.utmSource = utmSource;
      changed = true;
    }
    if (utmMedium) {
      current.utmMedium = utmMedium;
      changed = true;
    }
    if (utmCampaign) {
      current.utmCampaign = utmCampaign;
      changed = true;
    }
    if (utmContent) {
      current.utmContent = utmContent;
      changed = true;
    }

    const cookieFbp = readCookie("_fbp");
    if (cookieFbp && cookieFbp !== current.fbp) {
      current.fbp = cookieFbp;
      changed = true;
    }

    if (changed) {
      current.capturedAt = Date.now();
      writeStored(current);
    }
  } catch {
    // Non-fatal capture error
  }
}

/** Returns fresh Meta attribution payload for signup & payment initialization requests */
export function getMetaAttributionPayload(): MetaAttributionPayload {
  const stored = readStored();
  const liveFbc = readCookie("_fbc") || stored.fbc || null;
  const liveFbp = readCookie("_fbp") || stored.fbp || null;
  const eventSourceUrl =
    typeof window !== "undefined" ? window.location.href.slice(0, 512) : null;

  return {
    fbc: liveFbc,
    fbp: liveFbp,
    fbclid: stored.fbclid || null,
    utmSource: stored.utmSource || null,
    utmMedium: stored.utmMedium || null,
    utmCampaign: stored.utmCampaign || null,
    utmContent: stored.utmContent || null,
    eventSourceUrl,
  };
}
