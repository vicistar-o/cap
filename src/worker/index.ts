import { Hono } from "hono";
import {
  DEFAULT_META_PUBLIC_CONFIG,
  sanitizeMetaDomainVerification,
  sanitizeMetaPixelId,
  type MetaTrackingPublicConfig,
} from "../shared/meta";
import { getRouteSeo, isKnownSpaRoute } from "../shared/seo";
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

/** Escape JSON safely for inline <script> injection */
function safeInlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function getSafePublicOrigin(requestUrl: URL): string {
  const host = requestUrl.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") {
    return requestUrl.origin;
  }
  return `https://${requestUrl.host}`;
}

function isWorkersDevHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith(".workers.dev");
}

app.get("/draws", (c) => {
  return c.redirect("/", 301);
});

app.get("/robots.txt", (c) => {
  const url = new URL(c.req.url);
  if (isWorkersDevHost(url.hostname)) {
    return c.text("User-agent: *\nDisallow: /\n", 200, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    });
  }
  const origin = getSafePublicOrigin(url);
  const body = [
    "User-agent: *",
    "Allow: /",
    "Allow: /transparency",
    "Allow: /directory",
    "Allow: /join",
    "Allow: /login",
    "Allow: /privacy",
    "Allow: /terms",
    "Disallow: /operator",
    "Disallow: /dashboard",
    "Disallow: /wallet",
    "Disallow: /circle",
    "Disallow: /card",
    "Disallow: /profile",
    "Disallow: /payment/",
    "Disallow: /api/",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
  return c.text(body, 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
  });
});

app.get("/sitemap.xml", (c) => {
  const url = new URL(c.req.url);
  const origin = getSafePublicOrigin(url);
  const entries = [
    { path: "/", freq: "weekly", priority: "1.0" },
    { path: "/transparency", freq: "monthly", priority: "0.8" },
    { path: "/directory", freq: "daily", priority: "0.8" },
    { path: "/join", freq: "monthly", priority: "0.7" },
    { path: "/privacy", freq: "yearly", priority: "0.4" },
    { path: "/terms", freq: "yearly", priority: "0.4" },
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) =>
        `  <url><loc>${escapeHtmlAttr(`${origin}${e.path}`)}</loc><changefreq>${e.freq}</changefreq><priority>${e.priority}</priority></url>`,
    ),
    "</urlset>",
    "",
  ].join("\n");
  return c.text(xml, 200, {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
  });
});

/** Rewrite per-route SEO / Open Graph / Twitter tags and inject Meta domain verification + bootstrap config */
function injectDynamicMetaUrls(
  html: string,
  requestUrl: URL,
  metaBootstrap: MetaTrackingPublicConfig,
): string {
  const origin = getSafePublicOrigin(requestUrl);
  const seo = getRouteSeo(requestUrl.pathname);
  const pageUrl = escapeHtmlAttr(`${origin}${seo.canonicalPath}`);
  const ogImageUrl = escapeHtmlAttr(`${origin}/og-card.png`);
  const safeTitle = escapeHtmlAttr(seo.title);
  const safeDesc = escapeHtmlAttr(seo.description);
  let out = html
    .replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
    .replace(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
    .replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
    .replace(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
    .replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
    .replace(/(<link\s+rel="canonical"\s+href=")\/(")/i, `$1${pageUrl}$2`)
    .replace(/(<meta\s+property="og:url"\s+content=")\/(")/i, `$1${pageUrl}$2`)
    .replace(/(<meta\s+property="og:image"\s+content=")\/og-card\.png(")/i, `$1${ogImageUrl}$2`)
    .replace(/(<meta\s+name="twitter:image"\s+content=")\/og-card\.png(")/i, `$1${ogImageUrl}$2`);

  const tags: string[] = [];
  if (seo.robots || isWorkersDevHost(requestUrl.hostname)) {
    tags.push(`<meta name="robots" content="${escapeHtmlAttr(isWorkersDevHost(requestUrl.hostname) ? "noindex, nofollow" : seo.robots!)}" />`);
  }
  const safeDomainToken = sanitizeMetaDomainVerification(metaBootstrap.domainVerification);
  if (safeDomainToken) {
    tags.push(`<meta name="facebook-domain-verification" content="${escapeHtmlAttr(safeDomainToken)}" />`);
  }
  const publicBootstrap = {
    pixelEnabled: Boolean(metaBootstrap.pixelEnabled),
    pixelId: sanitizeMetaPixelId(metaBootstrap.pixelId),
    domainVerification: safeDomainToken,
    iabBreakoutEnabled: Boolean(metaBootstrap.iabBreakoutEnabled),
  };
  tags.push(`<script>window.__CAP_META__=${safeInlineJson(publicBootstrap)};</script>`);
  out = out.replace(/<\/head>/i, `    ${tags.join("\n    ")}\n  </head>`);
  if (publicBootstrap.pixelEnabled && publicBootstrap.pixelId) {
    const safePixelId = escapeHtmlAttr(publicBootstrap.pixelId);
    const noscriptImg = `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${safePixelId}&amp;ev=PageView&amp;noscript=1" alt="" /></noscript>`;
    out = out.replace(/(<body[^>]*>)/i, `$1\n    ${noscriptImg}`);
  }
  return out;
}

// Short per-isolate cache so cold ad-traffic spikes do not query D1 on every HTML hit
let cachedMetaBootstrap: { value: MetaTrackingPublicConfig; expiresAt: number } | null = null;

async function readMetaBootstrapConfig(db: D1Database): Promise<MetaTrackingPublicConfig> {
  const nowMs = Date.now();
  if (cachedMetaBootstrap && cachedMetaBootstrap.expiresAt > nowMs) {
    return cachedMetaBootstrap.value;
  }
  try {
    const row = await db
      .prepare(
        `SELECT meta_pixel_enabled, meta_pixel_id, meta_domain_verification,
                meta_iab_breakout_enabled, meta_capi_enabled
         FROM system_config WHERE id = 'default'`,
      )
      .first<{
        meta_pixel_enabled?: number;
        meta_pixel_id?: string;
        meta_domain_verification?: string;
        meta_iab_breakout_enabled?: number;
        meta_capi_enabled?: number;
      }>();
    const resolved: MetaTrackingPublicConfig = row
      ? {
          pixelEnabled: Boolean(row.meta_pixel_enabled ?? 1),
          pixelId: sanitizeMetaPixelId(row.meta_pixel_id),
          domainVerification: sanitizeMetaDomainVerification(row.meta_domain_verification),
          iabBreakoutEnabled: Boolean(row.meta_iab_breakout_enabled ?? 1),
          capiEnabled: Boolean(row.meta_capi_enabled ?? 0),
        }
      : DEFAULT_META_PUBLIC_CONFIG;
    cachedMetaBootstrap = { value: resolved, expiresAt: nowMs + 30_000 };
    return resolved;
  } catch {
    return DEFAULT_META_PUBLIC_CONFIG;
  }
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
  const [assetRes, metaBootstrap] = await Promise.all([
    c.env.ASSETS.fetch(indexRequest),
    readMetaBootstrapConfig(c.env.DB),
  ]);
  const headers = new Headers(assetRes.headers);
  for (const [key, value] of Object.entries(NO_STORE_HEADERS)) {
    headers.set(key, value);
  }
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  if (url.protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (isWorkersDevHost(url.hostname)) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  const responseStatus = assetRes.ok && !isKnownSpaRoute(pathname) ? 404 : assetRes.status;

  if (c.req.method === "HEAD") {
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    return new Response(null, { status: responseStatus, headers });
  }

  const assetType = assetRes.headers.get("Content-Type") || "";
  if (assetRes.ok && assetType.includes("text/html")) {
    const rewrittenHtml = injectDynamicMetaUrls(await assetRes.text(), url, metaBootstrap);
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    return new Response(rewrittenHtml, { status: responseStatus, headers });
  }

  return new Response(assetRes.body, {
    status: responseStatus,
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
