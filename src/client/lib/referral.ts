import { useSyncExternalStore } from "react";
import { sanitizeReferralCode } from "../../shared/format";

const STORAGE_KEY = "cap_referral_attribution_v1";
const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

interface StoredReferral {
  code: string;
  capturedAt: number;
  verified?: boolean;
}

const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function readStorageEntry(store: Storage | undefined): StoredReferral | null {
  if (!store) return null;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredReferral>;
    if (!parsed.code || typeof parsed.capturedAt !== "number") return null;
    if (Date.now() - parsed.capturedAt > TTL_MS) {
      store.removeItem(STORAGE_KEY);
      return null;
    }
    const clean = sanitizeReferralCode(parsed.code);
    return clean.length >= 3
      ? { code: clean, capturedAt: parsed.capturedAt, verified: Boolean(parsed.verified) }
      : null;
  } catch {
    return null;
  }
}

function getStoredEntry(): StoredReferral | null {
  if (typeof window === "undefined") return null;
  return readStorageEntry(window.localStorage) ?? readStorageEntry(window.sessionStorage);
}

function writeStorage(store: Storage | undefined, entry: StoredReferral | null): void {
  if (!store) return;
  try {
    if (!entry) {
      store.removeItem(STORAGE_KEY);
    } else {
      store.setItem(STORAGE_KEY, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function getStoredReferralCode(): string {
  return getStoredEntry()?.code ?? "";
}

export function setStoredReferralCode(rawCode: string, opts?: { verified?: boolean }): string {
  const clean = sanitizeReferralCode(rawCode);
  if (typeof window === "undefined") return clean;
  if (clean.length < 3) {
    clearStoredReferralCode();
    return "";
  }
  const existing = getStoredEntry();
  const verified = Boolean(opts?.verified);
  // Never let an unverified URL code clobber a different, previously verified referrer
  if (!verified && existing?.verified && existing.code !== clean) {
    return existing.code;
  }
  const entry: StoredReferral = {
    code: clean,
    capturedAt: Date.now(),
    verified: verified || (existing?.code === clean && Boolean(existing.verified)),
  };
  writeStorage(window.localStorage, entry);
  writeStorage(window.sessionStorage, entry);
  notifyListeners();
  return clean;
}

export function clearStoredReferralCode(): void {
  if (typeof window === "undefined") return;
  writeStorage(window.localStorage, null);
  writeStorage(window.sessionStorage, null);
  notifyListeners();
}

export function clearStoredReferralCodeIfMatches(rawCode: string): void {
  const clean = sanitizeReferralCode(rawCode);
  if (!clean) return;
  const existing = getStoredEntry();
  if (existing && existing.code === clean) {
    clearStoredReferralCode();
  }
}

/** Extract and persist ?ref= or ?referral= from a URL search string. Never overwrites a verified referrer with an unverified code. */
export function captureReferralFromSearch(search: string): string {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get("ref") || params.get("referral");
    if (!raw) return "";
    const clean = sanitizeReferralCode(raw);
    if (clean.length >= 3) {
      return setStoredReferralCode(clean, { verified: false });
    }
  } catch {
    // Ignore malformed query strings
  }
  return "";
}

function subscribeReferralStore(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) callback();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/** Reactive React hook reading stored referral attribution (zero render-order race!) */
export function useStoredReferralCode(): string {
  return useSyncExternalStore(subscribeReferralStore, getStoredReferralCode, () => "");
}

/** Build a /join href that preserves an explicit or stored referral code */
export function getJoinHref(explicitCode?: string | null, fallbackStored = true): string {
  const explicit = sanitizeReferralCode(explicitCode);
  const code = explicit.length >= 3 ? explicit : fallbackStored ? getStoredReferralCode() : "";
  return code.length >= 3 ? `/join?ref=${encodeURIComponent(code)}` : "/join";
}

/** Prefer server-provided public origin when set, otherwise fall back to window.location.origin */
export function getCanonicalOrigin(publicBaseUrl?: string | null): string {
  const configured = publicBaseUrl?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}
