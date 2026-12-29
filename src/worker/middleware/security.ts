import type { AppContext, AppNext } from "../lib/env";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-cache, no-store, must-revalidate, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Cloudflare-CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  Expires: "0",
} as const;

/** Attach strict security headers on every response (no-store + no-referrer on /api/*; origin-safe referrer on HTML for Meta Pixel EMQ) */
export async function securityHeadersMiddleware(c: AppContext, next: AppNext) {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  const isApi = new URL(c.req.url).pathname.startsWith("/api/");
  c.header("Referrer-Policy", isApi ? "no-referrer" : "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  const isHttps = new URL(c.req.url).protocol === "https:";
  if (isHttps) {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (isApi) {
    c.header("Cache-Control", "no-store, private");
    c.header("CDN-Cache-Control", "no-store");
    c.header("Cloudflare-CDN-Cache-Control", "no-store");
    c.header("Pragma", "no-cache");
    c.header("Expires", "0");
  }
}

/** Reject cross-origin mutating requests authenticated via cookies (except provider webhooks) */
export async function sameOriginGuardMiddleware(c: AppContext, next: AppNext) {
  const method = c.req.method;
  const path = new URL(c.req.url).pathname;
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
    !path.startsWith("/api/webhooks/") &&
    !c.req.header("Authorization")
  ) {
    const origin = c.req.header("Origin");
    if (origin) {
      const reqOrigin = new URL(c.req.url).origin;
      const configuredRaw = (c.env as { APP_BASE_URL?: string }).APP_BASE_URL?.trim();
      let configured: string | null = null;
      if (configuredRaw) {
        try {
          configured = new URL(configuredRaw).origin;
        } catch {
          configured = null;
        }
      }
      if (origin !== reqOrigin && origin !== configured) {
        return c.json({ error: "Cross-origin request blocked." }, 403);
      }
    }
  }
  await next();
}

/** Safely parse JSON body returning null on malformed JSON (avoiding 500s) */
export async function safeJsonBody<T = unknown>(c: AppContext): Promise<T | null> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return null;
  }
}
