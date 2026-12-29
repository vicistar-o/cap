// Shared Meta Ads tracking contracts, canonical event IDs, and pure sanitizers.
// Keep zero zod imports and zero top-level Date calls so client & worker share safely.

export type MetaEventName =
  | "PageView"
  | "ViewContent"
  | "Lead"
  | "CompleteRegistration"
  | "InitiateCheckout"
  | "Purchase";

export interface MetaTrackingPublicConfig {
  pixelEnabled: boolean;
  pixelId: string;
  domainVerification: string;
  iabBreakoutEnabled: boolean;
  capiEnabled: boolean;
}

export interface MetaTrackingAdminConfig extends MetaTrackingPublicConfig {
  hasCapiAccessToken: boolean;
  capiAccessTokenMasked: string | null;
  capiTokenSource: "env" | "db" | "none";
  testEventCode: string;
}

export interface MetaTrackingUpdateInput {
  pixelEnabled: boolean;
  pixelId: string;
  domainVerification: string;
  iabBreakoutEnabled: boolean;
  capiEnabled: boolean;
  capiAccessToken?: string;
  clearCapiAccessToken?: boolean;
  testEventCode: string;
}

export interface MetaAttributionPayload {
  fbc?: string | null;
  fbp?: string | null;
  fbclid?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  eventSourceUrl?: string | null;
}

export interface MetaCapiLogItem {
  id: string;
  event_id: string;
  event_name: string;
  member_id: string | null;
  pixel_id: string;
  value_ngn: number | null;
  status: "sent" | "failed" | "skipped";
  http_status: number | null;
  response_summary: string | null;
  is_test: number;
  created_at: string;
}

export interface MetaCapiSendResult {
  ok: boolean;
  status: "sent" | "failed" | "skipped";
  httpStatus: number | null;
  eventId: string;
  responseSummary: string;
  error?: string;
}

export const DEFAULT_META_PUBLIC_CONFIG: MetaTrackingPublicConfig = {
  pixelEnabled: true,
  pixelId: "",
  domainVerification: "",
  iabBreakoutEnabled: true,
  capiEnabled: false,
};

/** Canonical event ID shared between Browser Pixel and Server CAPI for deduplication */
export function buildRegistrationEventId(memberId: string): string {
  return `reg_${memberId.trim()}`;
}

export function buildInitiateCheckoutEventId(reference: string): string {
  return `ic_${reference.trim()}`;
}

export function buildPurchaseEventId(reference: string): string {
  return `pur_${reference.trim()}`;
}

export function buildLeadEventId(sessionId: string): string {
  return `lead_${sessionId.trim()}`;
}

/** Strips whitespace and returns a valid 5–24 digit Meta Pixel ID, or empty string */
export function sanitizeMetaPixelId(raw?: string | null): string {
  if (!raw) return "";
  const cleaned = String(raw).replace(/\s+/g, "").trim();
  return /^\d{5,24}$/.test(cleaned) ? cleaned : "";
}

/**
 * Accepts either a raw Meta domain verification token OR a full
 * `<meta name="facebook-domain-verification" content="...">` snippet.
 */
export function sanitizeMetaDomainVerification(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  const metaMatch = trimmed.match(/content\s*=\s*["']([^"']+)["']/i);
  const candidate = (metaMatch ? metaMatch[1] : trimmed).trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(candidate) ? candidate : "";
}

/** Masks sensitive access tokens for safe display in Admin UI */
export function maskSecretToken(token?: string | null): string | null {
  if (!token) return null;
  const trimmed = String(token).trim();
  if (!trimmed) return null;
  if (trimmed.length < 10) return "••••";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
