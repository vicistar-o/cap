import { useEffect, useId, useRef } from "react";

const SUPPRESS_FALLBACK_MS = 1100;
const PENDING_PAYMENT_KEY_PREFIX = "cap:pending_payment:";
const PENDING_PAYMENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const DEPTH_MAP_KEY = "capGuardDepths";
const GUARD_DEPTH_KEY = "capGuardDepth";
const GUARD_SEQ_KEY = "capGuardSeq";
const GUARD_OWNER_KEY = "capGuardOwner";
const MAX_LADDER_DEPTH = 32;

export type CapturePopHandler = (event: PopStateEvent) => boolean;

export interface PendingPaymentRef {
  reference: string;
  tier?: string;
  savedAt: number;
}

export interface OverlayBackGuardOptions {
  id?: string;
  priority?: number;
  canClose?: () => boolean;
}

export interface FlowHistoryLadder {
  readonly flowKey: string;
  seed(depth?: number, url?: string): number;
  pushStep(stepTag: string, url?: string): number;
  rearmCurrent(stepTag?: string, url?: string): number;
  popSilent(steps?: number): Promise<void>;
  unwindToBase(): Promise<void>;
  destroy(): void;
  getDepth(): number;
  isOwnedState(state: unknown): boolean;
}

interface RegisteredHandler {
  id: number;
  priority: number;
  order: number;
  handler: CapturePopHandler;
}

interface SuppressWaiter {
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
  settled: boolean;
}

interface ActiveLadderTracker {
  flowKey: string;
  getDepth: () => number;
  getTopSeq: () => number;
  syncFromState: (state: unknown) => void;
  unwindToBase: () => Promise<void>;
}

type NavigatorWithUserActivation = Navigator & {
  userActivation?: {
    isActive?: boolean;
  };
};

let captureListenerAttached = false;
let nextHandlerId = 1;
let nextHandlerOrder = 1;
let nextGuardSeq = 1;
let lastObservedSeq = 0;

const registeredHandlers = new Map<number, RegisteredHandler>();
const activeLadders = new Set<ActiveLadderTracker>();

let suppressCount = 0;
const suppressWaiters: SuppressWaiter[] = [];
let inFlightPopCount = 0;
let activePopPromise: Promise<void> = Promise.resolve();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readDepthMap(state: unknown): Record<string, number> {
  if (!isPlainObject(state)) return {};
  const raw = state[DEPTH_MAP_KEY];
  if (!isPlainObject(raw)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      result[k] = Math.floor(v);
    }
  }
  return result;
}

function readFlowDepthFromState(flowKey: string, state: unknown): number {
  if (!isPlainObject(state)) return 0;
  const rawMap = state[DEPTH_MAP_KEY];
  if (isPlainObject(rawMap)) {
    const mapped = rawMap[flowKey];
    if (typeof mapped === "number" && Number.isFinite(mapped) && mapped >= 0) {
      return Math.floor(mapped);
    }
    return 0;
  }
  if (
    state[flowKey] === true &&
    typeof state[GUARD_DEPTH_KEY] === "number" &&
    Number.isFinite(state[GUARD_DEPTH_KEY])
  ) {
    return Math.max(0, Math.floor(state[GUARD_DEPTH_KEY]));
  }
  return 0;
}

function readGuardSeqFromState(state: unknown): number {
  if (!isPlainObject(state)) return 0;
  const raw = state[GUARD_SEQ_KEY];
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return 0;
}

function readGuardOwnerFromState(state: unknown): string | null {
  if (!isPlainObject(state)) return null;
  const raw = state[GUARD_OWNER_KEY];
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function hasActiveLadderForKey(flowKey: string): boolean {
  for (const tracker of activeLadders) {
    if (tracker.flowKey === flowKey && tracker.getDepth() > 0) {
      return true;
    }
  }
  return false;
}

function resolveOldestWaiter(): void {
  const waiter = suppressWaiters.shift();
  if (!waiter || waiter.settled) return;
  waiter.settled = true;
  clearTimeout(waiter.timer);
  waiter.resolve();
}

function executePopHistorySilent(count: number): Promise<void> {
  ensureCaptureListener();
  suppressCount += 1;

  return new Promise<void>((resolve) => {
    const waiter: SuppressWaiter = {
      resolve,
      settled: false,
      timer: setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        const idx = suppressWaiters.indexOf(waiter);
        if (idx !== -1) {
          suppressWaiters.splice(idx, 1);
          suppressCount = Math.max(0, suppressCount - 1);
        }
        resolve();
      }, SUPPRESS_FALLBACK_MS),
    };

    suppressWaiters.push(waiter);

    try {
      window.history.go(-count);
    } catch {
      if (!waiter.settled) {
        waiter.settled = true;
        const idx = suppressWaiters.indexOf(waiter);
        if (idx !== -1) {
          suppressWaiters.splice(idx, 1);
          suppressCount = Math.max(0, suppressCount - 1);
        }
        clearTimeout(waiter.timer);
      }
      resolve();
    }
  });
}

/**
 * Silently pops `steps` history entries without notifying React Router or any
 * registered capture-phase popstate handler. Overlapping calls are serialized
 * in FIFO order. Resolves once the suppressed `popstate` fires or after a
 * safety fallback timeout (1100ms).
 */
export function popHistorySilent(steps = 1): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const count = Math.max(0, Math.floor(steps));
  if (count <= 0) return Promise.resolve();

  const startPop = () => executePopHistorySilent(count);
  let next: Promise<void>;

  if (inFlightPopCount === 0) {
    // Execute immediately when idle so synchronous callers/tests don't wait a microtask.
    inFlightPopCount = 1;
    next = startPop();
  } else {
    inFlightPopCount += 1;
    next = activePopPromise.then(startPop, startPop);
  }

  activePopPromise = next.finally(() => {
    inFlightPopCount = Math.max(0, inFlightPopCount - 1);
  });

  return next;
}

function handleCapturePopState(event: PopStateEvent): void {
  const incomingSeq = readGuardSeqFromState(event.state);

  if (suppressCount > 0) {
    suppressCount = Math.max(0, suppressCount - 1);
    event.stopImmediatePropagation();
    lastObservedSeq = incomingSeq;
    resolveOldestWaiter();
    return;
  }

  // Detect browser Forward onto a higher-seq or higher-depth guard entry and revert
  // silently so Forward never steps multi-step wizards backwards or desyncs depth.
  let maxForwardDelta = 0;
  for (const tracker of activeLadders) {
    const incomingDepth = readFlowDepthFromState(tracker.flowKey, event.state);
    const currentDepth = tracker.getDepth();
    if (incomingDepth > currentDepth) {
      maxForwardDelta = Math.max(maxForwardDelta, incomingDepth - currentDepth);
    }
  }

  const isForwardBySeq = incomingSeq > lastObservedSeq && incomingSeq > 0;
  if (isForwardBySeq || maxForwardDelta > 0) {
    event.stopImmediatePropagation();
    const revertSteps = Math.max(1, maxForwardDelta);
    void popHistorySilent(revertSteps);
    return;
  }

  lastObservedSeq = incomingSeq;

  for (const tracker of activeLadders) {
    tracker.syncFromState(event.state);
  }

  if (registeredHandlers.size === 0) return;

  const sorted = Array.from(registeredHandlers.values()).sort(
    (a, b) => b.priority - a.priority || b.order - a.order,
  );

  for (const entry of sorted) {
    if (!registeredHandlers.has(entry.id)) continue;
    const consumed = entry.handler(event);
    if (consumed) {
      event.stopImmediatePropagation();
      return;
    }
  }
}

function ensureCaptureListener(): void {
  if (captureListenerAttached || typeof window === "undefined") return;
  captureListenerAttached = true;
  window.addEventListener("popstate", handleCapturePopState, true);
}

/**
 * Safely checks whether the browser currently reports an active transient user gesture.
 * On older browsers without `navigator.userActivation` (e.g. iOS Safari < 16.4, legacy
 * Android WebViews / UC Browser), returns `true` so guards never loop on false negatives.
 */
export function isUserActivationActive(): boolean {
  if (typeof navigator === "undefined") return false;
  try {
    const hasUserActivationApi =
      "userActivation" in navigator &&
      (navigator as NavigatorWithUserActivation).userActivation != null;
    if (!hasUserActivationApi) {
      return true;
    }
    const nav = navigator as NavigatorWithUserActivation;
    if (typeof nav.userActivation?.isActive === "boolean") {
      return nav.userActivation.isActive;
    }
    return true;
  } catch {
    return true;
  }
}

/**
 * Merges custom metadata onto React Router v7's existing `window.history.state`
 * (or a provided `baseState`) so `idx`, `key`, and `usr` are NEVER wiped.
 */
export function mergeHistoryState(
  meta: Record<string, unknown>,
  baseState?: unknown,
): Record<string, unknown> {
  const base =
    baseState !== undefined
      ? baseState
      : typeof window !== "undefined"
        ? window.history.state
        : null;

  if (isPlainObject(base)) {
    return { ...base, ...meta };
  }
  return { ...meta };
}

/**
 * Registers a capture-phase `popstate` handler that runs BEFORE React Router v7's
 * bubble-phase listener. Higher `priority` runs first (LIFO within equal priority).
 * Return `true` to consume the event and call `stopImmediatePropagation()`.
 */
export function registerCapturePopHandler(
  handler: CapturePopHandler,
  priority = 0,
): () => void {
  ensureCaptureListener();
  const id = nextHandlerId++;
  const order = nextHandlerOrder++;
  registeredHandlers.set(id, { id, priority, order, handler });

  return () => {
    registeredHandlers.delete(id);
  };
}

/**
 * Unwinds all currently active history guard ladders in top-of-stack (LIFO) order.
 * Safe to await before global header/drawer navigation links call `navigate(to)`.
 */
export async function unwindAllActiveLadders(): Promise<void> {
  if (activeLadders.size === 0) return;
  const snapshot = Array.from(activeLadders).sort(
    (a, b) => b.getTopSeq() - a.getTopSeq(),
  );
  for (const tracker of snapshot) {
    await tracker.unwindToBase();
  }
}

/**
 * Creates an isolated history guard ladder scoped to `flowKey` that preserves
 * React Router v7's `history.state` (`idx`, `key`, `usr`), rejects Browser Forward
 * onto stale/higher entries, adopts existing entries on StrictMode remount, and
 * handles Android Chrome's History Manipulation Intervention via one-shot
 * activation-verified upgrade listeners (`touchend`/`pointerup`/`click`/`keydown`).
 */
export function createFlowHistoryLadder(flowKey: string): FlowHistoryLadder {
  let pushedDepth = 0;
  let gestureBackedCount = 0;
  let topSeq = 0;
  let destroyed = false;
  let firstTouchArmed = false;

  const tracker: ActiveLadderTracker = {
    flowKey,
    getDepth: () => pushedDepth,
    getTopSeq: () => topSeq,
    syncFromState: (state: unknown) => {
      if (destroyed) return;
      const nextDepth = readFlowDepthFromState(flowKey, state);
      pushedDepth = Math.min(pushedDepth, nextDepth);
      if (pushedDepth === 0) {
        gestureBackedCount = 0;
        topSeq = 0;
      } else {
        gestureBackedCount = Math.min(gestureBackedCount, pushedDepth);
        const stateSeq = readGuardSeqFromState(state);
        if (stateSeq > 0) {
          topSeq = Math.min(topSeq, stateSeq);
        }
      }
    },
    unwindToBase,
  };

  function ensureTracked(): void {
    if (destroyed) return;
    ensureCaptureListener();
    activeLadders.add(tracker);
  }

  function pushGuardEntry(
    extra: Record<string, unknown>,
    userActivated: boolean,
    url?: string,
  ): void {
    if (typeof window === "undefined" || destroyed) return;
    if (pushedDepth >= MAX_LADDER_DEPTH) return;

    const nextDepth = pushedDepth + 1;
    const seq = nextGuardSeq++;
    const currentState = window.history.state;
    const nextDepthMap = {
      ...readDepthMap(currentState),
      [flowKey]: nextDepth,
    };
    const nextState = mergeHistoryState(
      {
        [flowKey]: true,
        [GUARD_DEPTH_KEY]: nextDepth,
        [DEPTH_MAP_KEY]: nextDepthMap,
        [GUARD_SEQ_KEY]: seq,
        [GUARD_OWNER_KEY]: flowKey,
        capGuardGesture: userActivated,
        ...extra,
      },
      currentState,
    );

    try {
      window.history.pushState(nextState, "", url ?? window.location.href);
      pushedDepth = nextDepth;
      topSeq = seq;
      lastObservedSeq = seq;
      if (userActivated) {
        gestureBackedCount += 1;
      }
    } catch {
      // Safely ignore restricted history environments
    }
  }

  function removeFirstTouchListeners(): void {
    if (!firstTouchArmed || typeof window === "undefined") return;
    firstTouchArmed = false;
    window.removeEventListener("touchend", handleFirstTouch, true);
    window.removeEventListener("pointerup", handleFirstTouch, true);
    window.removeEventListener("click", handleFirstTouch, true);
    window.removeEventListener("keydown", handleFirstTouch, true);
  }

  function handleFirstTouch(): void {
    // Stay armed until a genuine HTML-spec user activation is active.
    if (!isUserActivationActive()) return;
    removeFirstTouchListeners();
    if (destroyed || pushedDepth <= 0) return;
    if (gestureBackedCount > 0) return;
    // Push at most 1 gesture-backed upgrade entry (never loop-push).
    pushGuardEntry({ capGuardStep: "gesture_upgrade" }, true);
  }

  function armFirstTouchUpgrade(): void {
    if (firstTouchArmed || typeof window === "undefined" || destroyed) return;
    firstTouchArmed = true;
    window.addEventListener("touchend", handleFirstTouch, { capture: true, passive: true });
    window.addEventListener("pointerup", handleFirstTouch, { capture: true, passive: true });
    window.addEventListener("click", handleFirstTouch, { capture: true, passive: true });
    window.addEventListener("keydown", handleFirstTouch, { capture: true, passive: true });
  }

  function seed(depth = 1, url?: string): number {
    if (typeof window === "undefined" || destroyed) return pushedDepth;
    ensureTracked();
    const desired = Math.max(1, Math.min(MAX_LADDER_DEPTH, Math.floor(depth)));

    // StrictMode / remount adoption: adopt existing depth on window.history.state
    // instead of pushing duplicate orphan entries.
    if (pushedDepth === 0) {
      const existingState = window.history.state;
      const existingDepth = readFlowDepthFromState(flowKey, existingState);
      if (existingDepth > 0) {
        pushedDepth = existingDepth;
        const existingSeq = readGuardSeqFromState(existingState);
        if (existingSeq > 0) {
          topSeq = existingSeq;
          lastObservedSeq = Math.max(lastObservedSeq, existingSeq);
        }
        if (isPlainObject(existingState) && existingState.capGuardGesture === true) {
          gestureBackedCount = 1;
        }
        if (existingDepth >= desired) {
          if (gestureBackedCount === 0 && !isUserActivationActive()) {
            armFirstTouchUpgrade();
          }
          return pushedDepth;
        }
      }
    }

    if (isUserActivationActive()) {
      removeFirstTouchListeners();
      const missing = desired - pushedDepth;
      if (missing > 0) {
        for (let i = 0; i < missing; i++) {
          pushGuardEntry({ capGuardStep: "seed" }, true, url);
        }
      } else if (gestureBackedCount === 0) {
        pushGuardEntry({ capGuardStep: "gesture_upgrade" }, true, url);
      }
      return pushedDepth;
    }

    // No active user gesture (e.g. cold load / `?step=final_commitment` / post-await open):
    // Push 1 immediate cushion now and upgrade with at most 1 gesture-backed entry on activation.
    if (pushedDepth <= 0) {
      pushGuardEntry({ capGuardStep: "cushion" }, false, url);
    }
    if (gestureBackedCount === 0) {
      armFirstTouchUpgrade();
    }
    return pushedDepth;
  }

  function pushStep(stepTag: string, url?: string): number {
    if (typeof window === "undefined" || destroyed) return pushedDepth;
    ensureTracked();
    const activated = isUserActivationActive();
    pushGuardEntry({ capGuardStep: stepTag }, activated, url);
    if (activated) {
      removeFirstTouchListeners();
    } else if (gestureBackedCount === 0) {
      armFirstTouchUpgrade();
    }
    return pushedDepth;
  }

  function rearmCurrent(stepTag = "rearm", url?: string): number {
    if (typeof window === "undefined" || destroyed) return pushedDepth;
    ensureTracked();
    const activated = isUserActivationActive();
    pushGuardEntry({ capGuardStep: stepTag }, activated, url);
    if (activated) {
      removeFirstTouchListeners();
    } else if (gestureBackedCount === 0) {
      armFirstTouchUpgrade();
    }
    return pushedDepth;
  }

  function popSilent(steps = 1): Promise<void> {
    if (typeof window === "undefined" || pushedDepth <= 0) {
      return Promise.resolve();
    }
    const requested = Math.max(0, Math.floor(steps));
    const toPop = Math.min(requested, pushedDepth);
    if (toPop <= 0) return Promise.resolve();

    pushedDepth = Math.max(0, pushedDepth - toPop);
    if (pushedDepth === 0) {
      gestureBackedCount = 0;
      topSeq = 0;
      removeFirstTouchListeners();
    } else {
      gestureBackedCount = Math.min(gestureBackedCount, pushedDepth);
    }

    return popHistorySilent(toPop);
  }

  function unwindToBase(): Promise<void> {
    removeFirstTouchListeners();
    activeLadders.delete(tracker);
    const toPop = pushedDepth;
    pushedDepth = 0;
    gestureBackedCount = 0;
    topSeq = 0;
    if (toPop <= 0 || typeof window === "undefined") return Promise.resolve();

    // Only pop if this ladder actually owns the top entries on window.history.state
    // (avoiding popping another active modal/overlay's entry when nested).
    const currentState = window.history.state;
    const owner = readGuardOwnerFromState(currentState);
    if (owner && owner !== flowKey && hasActiveLadderForKey(owner)) {
      return Promise.resolve();
    }
    if (owner && owner !== flowKey && !isOwnedState(currentState)) {
      return Promise.resolve();
    }

    return popHistorySilent(toPop);
  }

  function destroy(): void {
    destroyed = true;
    removeFirstTouchListeners();
    activeLadders.delete(tracker);
    pushedDepth = 0;
    gestureBackedCount = 0;
    topSeq = 0;
  }

  function getDepth(): number {
    return pushedDepth;
  }

  function isOwnedState(state: unknown): boolean {
    if (!isPlainObject(state)) return false;
    if (state[flowKey] === true) return true;
    const rawMap = state[DEPTH_MAP_KEY];
    if (isPlainObject(rawMap) && typeof rawMap[flowKey] === "number" && rawMap[flowKey] > 0) {
      return true;
    }
    return false;
  }

  return {
    flowKey,
    seed,
    pushStep,
    rearmCurrent,
    popSilent,
    unwindToBase,
    destroy,
    getDepth,
    isOwnedState,
  };
}

/**
 * React hook that guards transient overlays (drawers, sheets, modals, confirm dialogs)
 * against hardware Back navigation. Seeds 1 guard entry when opened, consumes Back in
 * the capture phase to close the overlay instead of navigating away, and silently unwinds
 * the guard entry when closed via UI.
 */
export function useOverlayBackGuard(
  open: boolean,
  onClose: () => void,
  options?: OverlayBackGuardOptions,
): void {
  const autoId = useId();
  const sanitizedId = autoId.replace(/[^a-zA-Z0-9_-]/g, "");
  const flowKey = options?.id ? `capOverlay_${options.id}` : `capOverlay_${sanitizedId}`;
  const priority = options?.priority ?? 50;
  const canClose = options?.canClose;

  const onCloseRef = useRef(onClose);
  const canCloseRef = useRef(canClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    canCloseRef.current = canClose;
  }, [canClose]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const openedAtPath = window.location.pathname;
    const ladder = createFlowHistoryLadder(flowKey);
    ladder.seed(1);

    const unregister = registerCapturePopHandler(() => {
      const checkCanClose = canCloseRef.current;
      if (checkCanClose && !checkCanClose()) {
        ladder.rearmCurrent("locked");
        return true;
      }
      onCloseRef.current();
      return true;
    }, priority);

    return () => {
      unregister();
      const samePath = window.location.pathname === openedAtPath;
      if (samePath && ladder.getDepth() > 0) {
        void ladder.unwindToBase();
      } else {
        ladder.destroy();
      }
    };
  }, [open, flowKey, priority]);
}

function isElementVisiblyRendered(el: Element): boolean {
  if (el.hasAttribute("hidden")) return false;
  if (typeof HTMLElement !== "undefined" && el instanceof HTMLElement) {
    if (el.style.display === "none" || el.style.visibility === "hidden") return false;
  }
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    try {
      const computed = window.getComputedStyle(el);
      if (computed.display === "none" || computed.visibility === "hidden") return false;
    } catch {
      // Ignore getComputedStyle issues in non-standard DOM environments
    }
  }
  return true;
}

/**
 * Detects whether a Korapay inline checkout iframe overlay is currently mounted,
 * visible, and laid out with non-zero dimensions.
 */
export function isKorapayOverlayOpen(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const iframes = document.querySelectorAll('iframe[src*="kora"], iframe[src*="korapay"]');
    for (const iframe of Array.from(iframes)) {
      if (!isElementVisiblyRendered(iframe)) continue;
      if (iframe.parentElement && !isElementVisiblyRendered(iframe.parentElement)) continue;
      if (typeof iframe.getBoundingClientRect === "function") {
        const rect = iframe.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function buildPendingPaymentKey(memberId: string): string {
  return `${PENDING_PAYMENT_KEY_PREFIX}${memberId}`;
}

/**
 * Persists an in-flight payment reference in `sessionStorage` (scoped to `memberId`)
 * so members returning after a bank-app switch or mobile WebView RAM kill can resume
 * payment verification cleanly.
 */
export function savePendingPaymentRef(
  memberId: string,
  reference: string,
  tier?: string,
): void {
  if (!memberId || !reference || !reference.trim()) return;
  if (typeof window === "undefined") return;
  try {
    const payload: PendingPaymentRef = {
      reference: reference.trim(),
      ...(tier ? { tier } : {}),
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(buildPendingPaymentKey(memberId), JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability (private browsing, quota limits)
  }
}

/**
 * Reads a non-expired (2-hour TTL) pending payment reference scoped to `memberId`.
 */
export function readPendingPaymentRef(memberId: string): PendingPaymentRef | null {
  if (!memberId || typeof window === "undefined") return null;
  const key = buildPendingPaymentKey(memberId);
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    const { reference, tier, savedAt } = parsed;
    if (
      typeof reference !== "string" ||
      !reference.trim() ||
      typeof savedAt !== "number" ||
      !Number.isFinite(savedAt)
    ) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    const now = Date.now();
    if (now - savedAt > PENDING_PAYMENT_TTL_MS || savedAt > now + 60_000) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return {
      reference: reference.trim(),
      ...(typeof tier === "string" && tier ? { tier } : {}),
      savedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Clears the pending payment reference for `memberId`, or all pending payment entries
 * if `memberId` is omitted.
 */
export function clearPendingPaymentRef(memberId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (memberId) {
      window.sessionStorage.removeItem(buildPendingPaymentKey(memberId));
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(PENDING_PAYMENT_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage unavailability
  }
}
