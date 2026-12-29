import {
  getFunnelStepDepth,
  maskAccountLast4,
  maskContactPreview,
  type TelemetryCategory,
  type TelemetryEventInput,
} from "../../shared/telemetry";

const ENDPOINT = "/api/member/telemetry";
const FLUSH_INTERVAL_MS = 2500;
const FLUSH_BATCH_SIZE = 8;
const MAX_BATCH_SEND = 50;
const MAX_QUEUE_SIZE = 200;

interface PendingItem {
  event: TelemetryEventInput;
  retries: number;
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getDeviceClass(): "mobile" | "tablet" | "desktop" {
  if (typeof window === "undefined") return "mobile";
  const w = window.innerWidth;
  if (w < 640) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

function getViewport(): string | null {
  if (typeof window === "undefined") return null;
  return `${window.innerWidth}x${window.innerHeight}`;
}

function getReferrerPath(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.location.pathname.slice(0, 120);
  } catch {
    return null;
  }
}

let flowSessionId = makeId("ses");
let seqCounter = 0;
let activeAttemptId: string | null = null;
let attemptStartedAtMs: number | null = null;
let lastStepName: string | null = null;
let lastStepEnteredAtMs: number | null = null;

let queue: PendingItem[] = [];
let flushTimer: number | null = null;
let inFlight = false;
let listenersBound = false;

function scheduleFlush() {
  if (typeof window === "undefined" || flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushTelemetry(false);
  }, FLUSH_INTERVAL_MS);
}

function bindLifecycleListeners() {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;

  const onHidden = () => {
    if (document.visibilityState === "hidden") {
      void flushTelemetry(true);
    }
  };
  const onPageHide = () => {
    void flushTelemetry(true);
  };

  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onPageHide);
}

/** Start a fresh ActivationFlow attempt (keeps the same page flowSessionId) */
export function startTelemetryAttempt(): string {
  activeAttemptId = makeId("att");
  attemptStartedAtMs = Date.now();
  return activeAttemptId;
}

/** Close the active ActivationFlow attempt (keeps page session alive) */
export function endTelemetryAttempt(): void {
  activeAttemptId = null;
  attemptStartedAtMs = null;
  lastStepName = null;
  lastStepEnteredAtMs = null;
}

export function getActiveAttemptId(): string | null {
  return activeAttemptId;
}

export interface TrackTelemetryOptions {
  direction?: "forward" | "back" | "neutral";
  stepName?: string | null;
  fromStep?: string | null;
  toStep?: string | null;
  stepDurationMs?: number | null;
  metadata?: Record<string, unknown>;
  /** Set true to flush immediately (useful before redirects or opening payment gateway) */
  immediate?: boolean;
}

/** Queue a telemetry event safely — never throws or blocks user interactions */
export function trackTelemetryEvent(
  eventName: string,
  category: TelemetryCategory,
  opts: TrackTelemetryOptions = {},
): void {
  try {
    if (typeof window === "undefined") return;
    bindLifecycleListeners();

    const now = Date.now();
    const resolvedStep = opts.stepName ?? opts.toStep ?? lastStepName ?? null;
    const isStepView = eventName.startsWith("viewed_step_") || eventName === "viewed_unpaid_dashboard" || eventName === "viewed_payment_verify_page";

    let computedFromStep = opts.fromStep ?? null;
    let computedDurationMs = opts.stepDurationMs ?? null;

    if (isStepView && resolvedStep) {
      if (lastStepName && lastStepName !== resolvedStep) {
        if (!computedFromStep) computedFromStep = lastStepName;
        if (computedDurationMs === null && lastStepEnteredAtMs !== null) {
          computedDurationMs = Math.max(0, Math.min(now - lastStepEnteredAtMs, 30 * 60 * 1000));
        }
      }
      lastStepName = resolvedStep;
      lastStepEnteredAtMs = now;
    }

    const timeSinceOpenMs =
      attemptStartedAtMs !== null ? Math.max(0, Math.min(now - attemptStartedAtMs, 24 * 60 * 60 * 1000)) : null;

    const event: TelemetryEventInput = {
      id: makeId("evt"),
      flowSessionId,
      attemptId: activeAttemptId,
      seq: seqCounter++,
      eventName: eventName.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 100),
      category,
      direction: opts.direction ?? "neutral",
      stepName: resolvedStep,
      fromStep: computedFromStep,
      toStep: opts.toStep ?? (isStepView ? resolvedStep : null),
      stepNumber: resolvedStep ? getFunnelStepDepth(resolvedStep) : null,
      stepDurationMs: computedDurationMs,
      timeSinceOpenMs,
      deviceClass: getDeviceClass(),
      viewport: getViewport(),
      referrerPath: getReferrerPath(),
      metadata: opts.metadata,
      clientTs: new Date(now).toISOString(),
    };

    if (queue.length >= MAX_QUEUE_SIZE) {
      queue = queue.slice(queue.length - MAX_QUEUE_SIZE + 1);
    }
    queue.push({ event, retries: 0 });

    if (opts.immediate || queue.length >= FLUSH_BATCH_SIZE) {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      void flushTelemetry(false);
    } else {
      scheduleFlush();
    }
  } catch {
    // Telemetry must never break UX
  }
}

/** Flush queued telemetry events to D1 via fetch or sendBeacon */
export async function flushTelemetry(useBeacon = false): Promise<void> {
  if (typeof window === "undefined" || queue.length === 0) return;

  if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    while (queue.length > 0) {
      const batch = queue.splice(0, MAX_BATCH_SEND);
      const body = JSON.stringify({ events: batch.map((b) => b.event) });
      const blob = new Blob([body], { type: "application/json" });
      const sent = navigator.sendBeacon(ENDPOINT, blob);
      if (!sent) {
        // Fallback keepalive fetch if beacon buffer is full
        void fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          keepalive: true,
          body,
        }).catch(() => {});
      }
    }
    return;
  }

  if (inFlight) return;
  inFlight = true;
  const batch = queue.splice(0, MAX_BATCH_SEND);

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: batch.length <= 20,
      body: JSON.stringify({ events: batch.map((b) => b.event) }),
    });

    if (!res.ok) {
      // Retry only transient server errors (5xx / 429) — drop 4xx (e.g., logged out)
      if (res.status >= 500 || res.status === 429) {
        const requeue = batch
          .filter((item) => item.retries < 2)
          .map((item) => ({ ...item, retries: item.retries + 1 }));
        queue = [...requeue, ...queue].slice(0, MAX_QUEUE_SIZE);
      }
    }
  } catch {
    // Re-queue transient network failures (flaky mobile signal)
    const requeue = batch
      .filter((item) => item.retries < 2)
      .map((item) => ({ ...item, retries: item.retries + 1 }));
    queue = [...requeue, ...queue].slice(0, MAX_QUEUE_SIZE);
  } finally {
    inFlight = false;
    if (queue.length > 0 && flushTimer === null) {
      scheduleFlush();
    }
  }
}

/** Flush any remaining events before logout and start a clean session ID for next user */
export async function resetTelemetrySession(): Promise<void> {
  if (flushTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  await flushTelemetry(false).catch(() => {});
  queue = [];
  flowSessionId = makeId("ses");
  seqCounter = 0;
  activeAttemptId = null;
  attemptStartedAtMs = null;
  lastStepName = null;
  lastStepEnteredAtMs = null;
}

export { maskAccountLast4, maskContactPreview };
