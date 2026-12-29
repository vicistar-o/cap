export function shortName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return trimmed;
  const last = parts[parts.length - 1];
  return `${parts.slice(0, -1).join(" ")} ${last[0].toUpperCase()}.`;
}

export function shortCity(cityState: string): string {
  const parts = cityState
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return cityState.trim();
  return parts[parts.length - 1];
}

/**
 * Clean a user-pasted or URL-extracted referral code:
 * - Strips zero-width / directional WhatsApp Unicode chars
 * - Extracts ?ref= or ?referral= if the user pasted a full invite URL
 * - Strips leading/trailing punctuation (e.g. WhatsApp auto-link trailing ".", ",", ")")
 * - Keeps uppercase [A-Z0-9-] up to 30 chars
 */
export function sanitizeReferralCode(raw: string | null | undefined): string {
  if (!raw) return "";
  // Remove invisible directional / zero-width characters commonly added by WhatsApp
  let text = String(raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
    .trim();
  if (!text) return "";

  // If user pasted a full invite URL or query fragment, extract ref=/referral= param
  const urlMatch = /(?:[?&]|^)(?:ref|referral)=([^&#\s]+)/i.exec(text);
  if (urlMatch?.[1]) {
    try {
      text = decodeURIComponent(urlMatch[1]);
    } catch {
      text = urlMatch[1];
    }
  } else if (/^https?:\/\//i.test(text)) {
    try {
      const parsed = new URL(text);
      const extracted = parsed.searchParams.get("ref") || parsed.searchParams.get("referral");
      if (extracted) text = extracted;
    } catch {
      // Fall through to character cleanup
    }
  }

  // Strip leading/trailing non-alphanumeric punctuation (".", ",", ")", "!", quotes, etc.)
  text = text.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "");
  // Keep only uppercase letters, digits, and single internal hyphens
  text = text
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);

  return text;
}

/** Normalize NIBSS bank account holder names for cross-account identity comparison */
export function normalizeAccountName(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/**
 * Tokenize and sort NIBSS bank account holder names so Nigerian bank word-order differences
 * (e.g. "BABATUNDE ADEWALE OKAFOR" vs "OKAFOR, BABATUNDE ADEWALE") compare equal.
 * Returns { key, tokenCount } so callers can require 3+ tokens (or 2 tokens + secondary signal)
 * to avoid false positives on common 2-word names like "IBRAHIM MUSA".
 */
export function normalizeAccountNameTokens(name: string | null | undefined): { key: string; tokenCount: number } {
  if (!name) return { key: "", tokenCount: 0 };
  const tokens = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return { key: "", tokenCount: 0 };
  const uniqueSorted = Array.from(new Set(tokens)).sort();
  return { key: uniqueSorted.join(" "), tokenCount: uniqueSorted.length };
}

/** Determine whether two NIBSS verified account holder names represent the same person without false-positiving common 2-word names */
export function isLikelySameAccountHolder(
  nameA: string | null | undefined,
  nameB: string | null | undefined,
  hasSecondarySignal: boolean,
): boolean {
  const a = normalizeAccountNameTokens(nameA);
  const b = normalizeAccountNameTokens(nameB);
  if (!a.key || !b.key || a.key !== b.key) return false;
  if (a.tokenCount >= 3) return true;
  if (a.tokenCount === 2 && hasSecondarySignal) return true;
  return false;
}

export function formatAgeLabel(ageBracket: string): string {
  if (ageBracket === "70+") return "70+ yrs · Senior Elder";
  return `${ageBracket.replace("-", "–")} yrs`;
}

export function formatCurrencyDelta(deltaNgn: number): string {
  const abs = Math.round(Math.abs(deltaNgn)).toLocaleString("en-NG");
  return deltaNgn >= 0 ? `+₦${abs}` : `-₦${abs}`;
}

export function formatWeekLabel(weekKey: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!m) return weekKey;
  return `Week ${Number(m[2])}, ${m[1]}`;
}
