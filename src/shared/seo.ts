export interface RouteSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
}

const SITE_NAME = "Community Agent Program";

const DEFAULT_SEO: RouteSeoMeta = {
  title: `${SITE_NAME} — The hand that works. The hand that builds.`,
  description:
    "A dignified digital community network in Nigeria for traders, business owners, and local leaders. Simple daily activities, a Member Shops Directory, and open community rules.",
  canonicalPath: "/",
};

export const PUBLIC_ROUTE_SEO: Record<string, RouteSeoMeta> = {
  "/": DEFAULT_SEO,
  "/transparency": {
    title: `How It Works & Community Standards — ${SITE_NAME}`,
    description:
      "Plain-English guide to how the Community Agent Program works, our daily habits, Member Shops Directory, and respectful community standards.",
    canonicalPath: "/transparency",
  },
  "/directory": {
    title: `Member Shops Directory — ${SITE_NAME}`,
    description:
      "Browse genuine shops, trades, and local services listed by active members across Nigeria.",
    canonicalPath: "/directory",
  },
  "/join": {
    title: `Create Your Free Account — ${SITE_NAME}`,
    description:
      "Register your free Community Agent Program account in under two minutes with your name, state, and Nigerian phone number.",
    canonicalPath: "/join",
  },
  "/login": {
    title: `Sign In — ${SITE_NAME}`,
    description: "Sign in to your Community Agent Program account using your phone number and password.",
    canonicalPath: "/login",
  },
  "/forgot-password": {
    title: `Reset Password — ${SITE_NAME}`,
    description: "Reset your Community Agent Program password safely using your registered account details.",
    canonicalPath: "/forgot-password",
    robots: "noindex, nofollow",
  },
  "/privacy": {
    title: `Privacy Policy — ${SITE_NAME}`,
    description:
      "Plain-English Privacy Policy explaining what information Community Agent Program collects, how measurement tools work, and how we protect member data.",
    canonicalPath: "/privacy",
  },
  "/terms": {
    title: `Terms of Participation — ${SITE_NAME}`,
    description:
      "Clear, straightforward Terms of Participation for the Community Agent Program in Nigeria.",
    canonicalPath: "/terms",
  },
};

const KNOWN_APP_PREFIXES = [
  "/dashboard",
  "/card",
  "/circle",
  "/wallet",
  "/profile",
  "/payment/verify",
  "/operator",
];

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === "/index.html") return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "") || "/";
  }
  return pathname;
}

export function isKnownSpaRoute(pathname: string): boolean {
  const norm = normalizePathname(pathname);
  if (norm in PUBLIC_ROUTE_SEO) return true;
  return KNOWN_APP_PREFIXES.some((prefix) => norm === prefix || norm.startsWith(`${prefix}/`));
}

export function getRouteSeo(pathname: string): RouteSeoMeta {
  const norm = normalizePathname(pathname);
  if (norm in PUBLIC_ROUTE_SEO) {
    return PUBLIC_ROUTE_SEO[norm];
  }
  if (KNOWN_APP_PREFIXES.some((prefix) => norm === prefix || norm.startsWith(`${prefix}/`))) {
    return {
      title: `Member Space — ${SITE_NAME}`,
      description: DEFAULT_SEO.description,
      canonicalPath: norm,
      robots: "noindex, nofollow",
    };
  }
  return {
    title: `Page Not Found — ${SITE_NAME}`,
    description: "The page you requested could not be found.",
    canonicalPath: "/",
    robots: "noindex, nofollow",
  };
}
