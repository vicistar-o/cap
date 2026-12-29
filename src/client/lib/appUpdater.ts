const RELOADED_BUILD_KEY = "cap_reloaded_build_id";
const RELOADED_AT_KEY = "cap_reloaded_build_at";
const POLL_INTERVAL_MS = 60_000;
const MIN_CHECK_GAP_MS = 15_000;
const RELOAD_COOLDOWN_MS = 60_000;

// Routes where an unexpected reload would disrupt form entry, sign-in, or live payment verification
const SENSITIVE_ROUTE_PREFIXES = ["/join", "/login", "/forgot-password", "/payment/verify"];

export interface PendingAppUpdate {
  buildId: string;
}

type PendingUpdateListener = (update: PendingAppUpdate | null) => void;

interface VersionManifest {
  buildId?: string;
  builtAt?: string;
}

let initialized = false;
let inFlightCheck: Promise<boolean> | null = null;
let lastCheckedAt = 0;
let pendingBuildId: string | null = null;
let dismissedBuildId: string | null = null;
let pollTimerId: number | null = null;
const listeners = new Set<PendingUpdateListener>();

export function getLocalBuildId(): string {
  if (typeof __APP_BUILD_ID__ === "string" && __APP_BUILD_ID__.length > 0) {
    return __APP_BUILD_ID__;
  }
  if (typeof document === "undefined") {
    return "";
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="app-build-id"]');
  return meta?.content || "";
}

function emitPendingUpdate(): void {
  const payload: PendingAppUpdate | null =
    pendingBuildId && pendingBuildId !== dismissedBuildId ? { buildId: pendingBuildId } : null;
  for (const listener of listeners) {
    listener(payload);
  }
}

export function subscribePendingUpdate(listener: PendingUpdateListener): () => void {
  listeners.add(listener);
  const current: PendingAppUpdate | null =
    pendingBuildId && pendingBuildId !== dismissedBuildId ? { buildId: pendingBuildId } : null;
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissPendingUpdate(): void {
  if (!pendingBuildId) return;
  dismissedBuildId = pendingBuildId;
  emitPendingUpdate();
}

function cleanVersionQueryParam(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("_v")) return;
    url.searchParams.delete("_v");
    const search = url.searchParams.toString();
    const clean = `${url.pathname}${search ? `?${search}` : ""}${url.hash}`;
    window.history.replaceState(null, "", clean);
  } catch {
    // Ignore history API restrictions
  }
}

function isUserBusy(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return false;
  }

  const pathname = window.location.pathname;
  if (SENSITIVE_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return true;
  }

  // Never reload underneath an open confirmation dialog or live Korapay checkout iframe
  if (document.querySelector('[role="dialog"], iframe[src*="kora"], iframe[src*="korapay"]')) {
    return true;
  }

  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return Boolean(active.isContentEditable);
}

function wasRecentlyReloadedFor(buildId: string): boolean {
  try {
    const lastId = window.sessionStorage.getItem(RELOADED_BUILD_KEY);
    const lastAt = Number(window.sessionStorage.getItem(RELOADED_AT_KEY) || "0");
    if (lastId === buildId && Date.now() - lastAt < RELOAD_COOLDOWN_MS) {
      return true;
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return false;
}

function clearBrowserCachesBestEffort(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return Promise.resolve();
  }
  return window.caches
    .keys()
    .then((names) => Promise.all(names.map((n) => window.caches.delete(n))))
    .then(() => undefined)
    .catch(() => undefined);
}

function unregisterServiceWorkersBestEffort(): void {
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
    }
  } catch {
    // Ignore SW cleanup errors
  }
}

function forceCacheBustReload(targetBuildId: string, bypassGuard = false): void {
  if (typeof window === "undefined") return;
  if (!bypassGuard && wasRecentlyReloadedFor(targetBuildId)) {
    return;
  }

  try {
    window.sessionStorage.setItem(RELOADED_BUILD_KEY, targetBuildId);
    window.sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // Ignore sessionStorage errors
  }

  pendingBuildId = null;
  dismissedBuildId = null;
  emitPendingUpdate();

  const url = new URL(window.location.href);
  url.searchParams.set("_v", targetBuildId || Date.now().toString(36));

  void clearBrowserCachesBestEffort().finally(() => {
    window.location.replace(url.toString());
  });
}

export function forceApplyUpdate(): void {
  const target = pendingBuildId || `manual-${Date.now().toString(36)}`;
  forceCacheBustReload(target, true);
}

export async function checkForAppUpdate(options?: { force?: boolean }): Promise<boolean> {
  if (import.meta.env.DEV || typeof window === "undefined") {
    return false;
  }

  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force && now - lastCheckedAt < MIN_CHECK_GAP_MS) {
    return Boolean(pendingBuildId);
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  lastCheckedAt = now;

  inFlightCheck = (async () => {
    try {
      const response = await fetch(`/version.json?t=${Date.now()}`, {
        method: "GET",
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
        },
      });

      if (!response.ok) return false;

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) return false;

      const manifest = (await response.json()) as VersionManifest;
      const remoteBuildId = manifest?.buildId?.trim();
      const localBuildId = getLocalBuildId();

      if (!remoteBuildId || !localBuildId) return false;

      if (remoteBuildId === localBuildId) {
        pendingBuildId = null;
        dismissedBuildId = null;
        emitPendingUpdate();
        return false;
      }

      if (wasRecentlyReloadedFor(remoteBuildId)) {
        return false;
      }

      if (isUserBusy()) {
        pendingBuildId = remoteBuildId;
        emitPendingUpdate();
        return true;
      }

      forceCacheBustReload(remoteBuildId);
      return true;
    } catch {
      return false;
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function applyPendingUpdateIfSafe(): boolean {
  if (!pendingBuildId || import.meta.env.DEV) return false;
  if (isUserBusy()) return false;
  forceCacheBustReload(pendingBuildId);
  return true;
}

export function initAppUpdater(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  cleanVersionQueryParam();
  unregisterServiceWorkersBestEffort();

  if (import.meta.env.DEV) {
    return;
  }

  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    forceCacheBustReload(`chunk-${Date.now().toString(36)}`);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const msg = event.reason instanceof Error ? event.reason.message : String(event.reason || "");
    if (
      msg.includes("Failed to fetch dynamically imported module") ||
      msg.includes("Importing a module script failed") ||
      msg.includes("error loading dynamically imported module") ||
      msg.includes("Unable to preload CSS")
    ) {
      forceCacheBustReload(`import-${Date.now().toString(36)}`);
    }
  });

  void checkForAppUpdate({ force: true });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void checkForAppUpdate({ force: true });
    }
  });

  // Page Lifecycle API: fires when Chrome thaws a frozen mobile/desktop tab
  document.addEventListener("resume", () => {
    void checkForAppUpdate({ force: true });
  });

  window.addEventListener("focus", () => {
    void checkForAppUpdate();
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      void checkForAppUpdate({ force: true });
    }
  });

  window.addEventListener("online", () => {
    void checkForAppUpdate({ force: true });
  });

  if (pollTimerId === null) {
    pollTimerId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForAppUpdate();
      }
    }, POLL_INTERVAL_MS);
  }
}
