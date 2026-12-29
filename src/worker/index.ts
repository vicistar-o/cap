import { Hono } from "hono";
import { syncNigerianBanksToDb } from "./lib/banks";
import { type AppEnv, logError, logInfo } from "./lib/env";
import { runDailyMaturityJob, runWednesdayPayoutBatch } from "./lib/jobs";
import { DomainError } from "./lib/ledger";
import { NO_STORE_HEADERS, sameOriginGuardMiddleware, securityHeadersMiddleware } from "./middleware/security";
import { authRoutes, loadSessionMiddleware } from "./routes/auth";
import { memberRoutes } from "./routes/member";
import { operatorRoutes } from "./routes/operator";
import { paymentRoutes } from "./routes/payments";
import { publicRoutes } from "./routes/public";
import { webhookRoutes } from "./routes/webhooks";

const app = new Hono<AppEnv>();

app.use("*", securityHeadersMiddleware);
app.use("/api/*", sameOriginGuardMiddleware);
app.use("/api/*", loadSessionMiddleware);

app.onError((err, c) => {
  if (err instanceof DomainError) {
    return c.json({ error: err.message }, err.status as 400 | 401 | 403 | 404 | 409);
  }
  logError("unhandled_worker_error", err, { path: new URL(c.req.url).pathname, method: c.req.method });
  return c.json({ error: "Something went wrong on our end. Please try again in a moment." }, 500);
});

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    service: "Community Agent Program",
    timestamp: new Date().toISOString(),
  });
});

app.route("/api/public", publicRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/payments", paymentRoutes);
app.route("/api/webhooks", webhookRoutes);
app.route("/api/member", memberRoutes);
app.route("/api/operator", operatorRoutes);

app.all("/api/*", (c) => c.json({ error: "API route not found" }, 404));

// Prevent MIME-trap HTML fallbacks and stale caching when missing hashed assets
// or /version.json fall through from Cloudflare Workers Static Assets.
app.all("/assets/*", (c) => {
  return c.text("Asset not found", 404, NO_STORE_HEADERS);
});

app.all("/version.json", (c) => {
  return c.json({ error: "Version manifest not found" }, 404, NO_STORE_HEADERS);
});

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Rewrite relative canonical / Open Graph / Twitter URLs to match the request origin dynamically */
function injectDynamicMetaUrls(html: string, requestUrl: URL): string {
  const origin = requestUrl.origin;
  const canonicalPath = requestUrl.pathname === "/index.html" ? "/" : requestUrl.pathname;
  const pageUrl = escapeHtmlAttr(`${origin}${canonicalPath}`);
  const ogImageUrl = escapeHtmlAttr(`${origin}/og-card.png`);
  return html
    .replace(/(<link\s+rel="canonical"\s+href=")\/(")/i, `$1${pageUrl}$2`)
    .replace(/(<meta\s+property="og:url"\s+content=")\/(")/i, `$1${pageUrl}$2`)
    .replace(/(<meta\s+property="og:image"\s+content=")\/og-card\.png(")/i, `$1${ogImageUrl}$2`)
    .replace(/(<meta\s+name="twitter:image"\s+content=")\/og-card\.png(")/i, `$1${ogImageUrl}$2`);
}

// SPA fallback for client-side navigation routes only (GET/HEAD, never missing files or /_*).
app.on(["GET", "HEAD"], "*", async (c) => {
  const url = new URL(c.req.url);
  const pathname = url.pathname;
  const lastSegment = pathname.split("/").pop() || "";

  if (pathname.startsWith("/_") || (pathname !== "/index.html" && lastSegment.includes("."))) {
    return c.text("Not found", 404, NO_STORE_HEADERS);
  }

  if (!c.env.ASSETS) {
    return c.text("Not found", 404, NO_STORE_HEADERS);
  }

  // Fetch root ("/") instead of "/index.html" to avoid Cloudflare html_handling canonical redirects.
  const indexRequest = new Request(new URL("/", url.origin).toString(), {
    method: "GET",
    headers: { Accept: "text/html" },
  });
  const assetRes = await c.env.ASSETS.fetch(indexRequest);
  const headers = new Headers(assetRes.headers);
  for (const [key, value] of Object.entries(NO_STORE_HEADERS)) {
    headers.set(key, value);
  }
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");

  if (c.req.method === "HEAD") {
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    return new Response(null, { status: assetRes.status, headers });
  }

  const assetType = assetRes.headers.get("Content-Type") || "";
  if (assetRes.ok && assetType.includes("text/html")) {
    const rewrittenHtml = injectDynamicMetaUrls(await assetRes.text(), url);
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    return new Response(rewrittenHtml, { status: assetRes.status, headers });
  }

  return new Response(assetRes.body, {
    status: assetRes.status,
    headers,
  });
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    return app.fetch(request, env, ctx);
  },
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    logInfo("cron_triggered", { cron: event.cron, scheduledTime: event.scheduledTime });
    const job =
      event.cron === "0 8 * * 3"
        ? runWednesdayPayoutBatch(env.DB, env)
        : Promise.all([runDailyMaturityJob(env.DB), syncNigerianBanksToDb(env.DB, env)]);
    ctx.waitUntil(job.catch((err) => logError("scheduled_job_failed", err, { cron: event.cron })));
  },
} satisfies ExportedHandler<Env>;
