// Android Facebook/Instagram In-App Browser -> Native Google Chrome Breakout
// Modeled on Viketa's battle-tested breakout flow and themed for Community Agent Program.
// Preserves all URL query params (fbclid, ref, utm_*, step) and eliminates Meta WebView
// drop-offs and RAM kills when switching apps on Android.

import type { MetaTrackingPublicConfig } from "../../shared/meta";

const BREAKOUT_COOLDOWN_KEY = "cap_fb_breakout_attempted_at";
const BREAKOUT_STAY_KEY = "cap_fb_breakout_stay";
const BREAKOUT_COOLDOWN_MS = 30_000;

declare global {
  interface Window {
    __CAP_META__?: MetaTrackingPublicConfig;
  }
}

export interface BreakoutLocationLike {
  host: string;
  hostname?: string;
  pathname: string;
  search: string;
  hash: string;
}

function getCleanHash(rawHash: string): string {
  const hash = rawHash || "";
  if (!hash || hash === "#" || hash === "#_=_") return "";
  return hash.replace(/^#+/, "#");
}

/**
 * Pure check for Android Meta In-App Browser (Facebook / Instagram WebView).
 * Excludes iOS, desktop, localhost, explicit opt-out flags, and active cooldowns.
 */
export function isAndroidMetaIAB(options?: {
  userAgent?: string;
  hostname?: string;
  search?: string;
  iabBreakoutEnabled?: boolean;
  skipStorageCheck?: boolean;
  nowMs?: number;
}): boolean {
  const hasWindow = typeof window !== "undefined";
  const ua = options?.userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent || "" : "");
  const hostname = (options?.hostname ?? (hasWindow ? window.location.hostname : "")).toLowerCase();
  const search = options?.search ?? (hasWindow ? window.location.search : "");
  const enabled =
    options?.iabBreakoutEnabled ??
    (hasWindow && window.__CAP_META__ ? window.__CAP_META__.iabBreakoutEnabled : true);

  if (!enabled) return false;
  if (!ua) return false;
  if (hostname === "localhost" || hostname === "127.0.0.1") return false;

  // Exclude iOS devices (Chrome Intent URLs are Android-only)
  if (/iPhone|iPad|iPod/i.test(ua)) return false;

  const isAndroid = /Android/i.test(ua);
  const isMetaIAB =
    ua.includes("FBAN") ||
    ua.includes("FBAV") ||
    ua.includes("Instagram") ||
    ua.includes("FB_IAB");

  if (!isAndroid || !isMetaIAB) return false;

  // Explicit URL opt-out flags
  try {
    const params = new URLSearchParams(search);
    if (params.get("no_breakout") === "1" || params.get("_stay") === "1") {
      return false;
    }
  } catch {
    // Ignore malformed query strings
  }

  if (!options?.skipStorageCheck && hasWindow) {
    try {
      if (sessionStorage.getItem(BREAKOUT_STAY_KEY) === "1") {
        return false;
      }
      const lastAttempt = Number(sessionStorage.getItem(BREAKOUT_COOLDOWN_KEY) || "0");
      const now = options?.nowMs ?? Date.now();
      if (lastAttempt > 0 && now - lastAttempt < BREAKOUT_COOLDOWN_MS) {
        return false;
      }
    } catch {
      // Restricted WebView without sessionStorage: skip auto-redirect to prevent loops
      return false;
    }
  }

  return true;
}

/**
 * Builds the native Android Chrome Intent URI carrying host, path, query string,
 * and clean hash fragment (with Meta's `#_=_` artifact stripped).
 */
export function buildChromeIntentUrl(loc?: BreakoutLocationLike): string {
  const target = loc ?? window.location;
  const host = target.host;
  let pathname = target.pathname || "/";
  if (!pathname.startsWith("/")) {
    pathname = `/${pathname}`;
  }
  const search = target.search || "";
  const cleanHash = getCleanHash(target.hash || "");

  const targetUrl = `https://${host}${pathname}${search}${cleanHash}`;
  const fallback = encodeURIComponent(targetUrl);

  return (
    `intent://${host}${pathname}${search}${cleanHash}` +
    `#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`
  );
}

/**
 * Attempts an immediate Android Intent redirect to Google Chrome.
 * Returns true if the redirect was triggered so the caller can halt React boot
 * and render the CAP bridging screen instead.
 */
export function attemptAndroidChromeBreakout(): boolean {
  if (typeof window === "undefined") return false;
  if (!isAndroidMetaIAB()) return false;

  try {
    sessionStorage.setItem(BREAKOUT_COOLDOWN_KEY, String(Date.now()));
  } catch {
    return false;
  }

  const intentUrl = buildChromeIntentUrl();
  try {
    window.location.replace(intentUrl);
  } catch {
    // Even if auto-redirect is blocked by Android 12–15, return true so the tap-to-open bridge renders.
  }
  return true;
}

/**
 * Renders a dignified, CAP-themed bridging screen inside Meta's WebView so
 * Android 12–15 users (where auto-redirect may be suppressed) can tap once
 * to open in Chrome or consciously choose to stay in the current browser.
 */
export function renderBreakoutBridgeScreen(root: HTMLElement): void {
  const intentUrl = buildChromeIntentUrl();
  const safeHref = intentUrl
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  root.innerHTML = `
    <div style="min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;background:#FAF7F1;color:#14221C;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center;">
      <div style="width:100%;max-width:380px;background:#FFFFFF;border:1px solid #E8DFCE;border-radius:26px;padding:32px 24px;box-shadow:0 22px 52px -26px rgba(14,75,58,0.22);">
        <div style="position:relative;width:76px;height:76px;margin:0 auto 20px;display:flex;align-items:center;justify-content:center;">
          <div style="position:absolute;inset:0;border-radius:9999px;border:3px solid rgba(182,134,44,0.25);border-top-color:#0E4B3A;animation:cap-bo-spin 1s linear infinite;"></div>
          <svg width="46" height="46" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="30" fill="#0E4B3A"></circle>
            <circle cx="32" cy="27" r="8" fill="#E8C77B"></circle>
            <path d="M17 37c2 6 8 10 15 10s13-4 15-10c-4 2-8 2.5-15 2.5S21 39 17 37z" fill="#FFFFFF"></path>
          </svg>
        </div>

        <h1 style="font-family:'Fraunces',Georgia,serif;font-size:24px;font-weight:700;line-height:1.25;color:#0E4B3A;margin:0 0 10px;">
          Opening in Google Chrome…
        </h1>
        <p style="font-size:15px;line-height:1.55;color:#4E5C56;margin:0 0 24px;">
          Switching to Chrome for the smoothest, clearest experience on your phone.
        </p>

        <a href="${safeHref}" style="display:flex;align-items:center;justify-content:center;gap:8px;min-height:52px;width:100%;box-sizing:border-box;border-radius:16px;background:#0E4B3A;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none;box-shadow:0 10px 24px -10px rgba(14,75,58,0.45);margin-bottom:12px;">
          Continue to Chrome &rarr;
        </a>

        <button type="button" id="capStayInBrowserBtn" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;width:100%;border-radius:12px;border:1px solid #E2D8C5;background:#FAF7F1;color:#4E5C56;font-size:13.5px;font-weight:600;cursor:pointer;">
          Stay in this browser
        </button>
      </div>
      <style>
        @keyframes cap-bo-spin { to { transform: rotate(360deg); } }
      </style>
    </div>
  `;

  const stayBtn = document.getElementById("capStayInBrowserBtn");
  if (stayBtn) {
    stayBtn.addEventListener("click", () => {
      try {
        sessionStorage.setItem(BREAKOUT_STAY_KEY, "1");
      } catch {
        // Ignore storage errors
      }
      window.location.reload();
    });
  }
}
