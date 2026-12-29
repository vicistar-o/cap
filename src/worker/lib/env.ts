import type { Context, Next } from "hono";
import type { MemberMe } from "../../shared/types";

export interface AppVariables {
  member: MemberMe | null;
  sessionToken: string | null;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};

export function isKorapayPayoutLive(env: Env): boolean {
  return env.KORAPAY_PAYOUT_LIVE === "true";
}

/** Prefer optional APP_BASE_URL override when set; otherwise derive dynamically from the request origin */
export function getPublicBaseUrl(env: Env, fallbackRequestUrl: string): string {
  const configured = (env as { APP_BASE_URL?: string }).APP_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return new URL(fallbackRequestUrl).origin;
}

export function logInfo(event: string, meta: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level: "info", event, ts: new Date().toISOString(), ...meta }));
}

export function logError(event: string, error: unknown, meta: Record<string, unknown> = {}) {
  console.error(
    JSON.stringify({
      level: "error",
      event,
      ts: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
      ...meta,
    }),
  );
}

export type AppContext = Context<AppEnv>;
export type AppNext = Next;
