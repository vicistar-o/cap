import { sanitizeUserErrorMessage } from "../../shared/errors";

export class ApiError extends Error {
  readonly status: number;
  readonly payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

const REQUEST_TIMEOUT_MS = 20_000;
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function makeAbortSignal(timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => window.clearTimeout(timer),
  };
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const method = (options.method || (options.body !== undefined ? "POST" : "GET")).toUpperCase();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  // Automatically retry idempotent GET requests once on transient network or 5xx hiccups
  const maxAttempts = method === "GET" ? 2 : 1;
  let lastRes: Response | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { signal, cleanup } = makeAbortSignal(REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(path, {
        method,
        headers,
        credentials: "include",
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal,
      });
      cleanup();
      lastRes = res;

      if (RETRYABLE_HTTP_STATUSES.has(res.status) && attempt < maxAttempts) {
        await sleep(350);
        continue;
      }
      break;
    } catch {
      cleanup();
      if (attempt < maxAttempts) {
        await sleep(350);
        continue;
      }
      throw new ApiError(
        "We could not reach the server right now. Please check your internet connection and try again.",
        0,
      );
    }
  }

  if (!lastRes) {
    throw new ApiError(
      "We could not reach the server right now. Please check your internet connection and try again.",
      0,
    );
  }

  const data = (await lastRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (!lastRes.ok) {
    const isAuthAttempt =
      path.startsWith("/api/auth/login") ||
      path.startsWith("/api/auth/join") ||
      path.startsWith("/api/auth/me") ||
      path.startsWith("/api/auth/change-password") ||
      path.startsWith("/api/auth/forgot-password/");
    if (lastRes.status === 401 && !isAuthAttempt) {
      onUnauthorized?.();
    }
    const fallback =
      lastRes.status >= 500
        ? "We had a brief connection hiccup. Please try again in a moment."
        : "Something did not go through. Please check and try again.";
    const safeMsg = sanitizeUserErrorMessage(
      typeof data.error === "string" ? data.error : "",
      fallback,
    );
    throw new ApiError(safeMsg, lastRes.status, data);
  }
  return data as T;
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
