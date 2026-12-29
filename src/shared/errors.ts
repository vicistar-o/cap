/**
 * Universal user-safe error sanitizer shared by Worker and Browser.
 * Guarantees that raw OS/TLS/socket/fetch/SQLite/D1/runtime stack messages
 * NEVER leak into member-facing UI anywhere in the application.
 */

const TECHNICAL_ERROR_PATTERNS: RegExp[] = [
  /tls\b/i,
  /handshake/i,
  /os error/i,
  /forcibly closed/i,
  /remote host/i,
  /network connection failed/i,
  /econnreset|econnrefused|etimedout|enotfound|epipe|ehostunreach/i,
  /socket hang up|connection reset|connection refused|broken pipe/i,
  /failed to fetch/i,
  /load failed/i,
  /networkerror/i,
  /fetch failed/i,
  /aborterror|signal.*aborted|the operation was aborted/i,
  /timed?\s*out/i,
  /sqlite|d1_error|sql error|no such table|no such column/i,
  /syntaxerror|typeerror|referenceerror|rangeerror/i,
  /unexpected token|unexpected end of json/i,
  /cannot read propert|undefined is not|null is not/i,
  /http\s*5\d\d|status\s*code\s*5\d\d|bad gateway|service unavailable/i,
  /cloudflare|workerd|wrangler|miniflare/i,
  /korapay_secret_key|korapay_public_key|not configured/i,
  /^too (small|big):/i,
  /^invalid (input|option|type|format|union|key|value|string|number):/i,
  /expected (number|string|boolean|object|array|int|integer|one of)/i,
  /unrecognized key/i,
  /received (undefined|null|nan|string|number|boolean|object)/i,
];

export function isTechnicalErrorMessage(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 220) return true;
  return TECHNICAL_ERROR_PATTERNS.some((re) => re.test(trimmed));
}

export function sanitizeUserErrorMessage(
  raw: unknown,
  fallback = "We had a brief connection hiccup. Please try again in a moment.",
): string {
  const text =
    typeof raw === "string"
      ? raw.trim()
      : raw instanceof Error
        ? raw.message.trim()
        : "";
  if (!text || isTechnicalErrorMessage(text)) {
    return fallback;
  }
  return text;
}

export function formatValidationError(
  issues: ReadonlyArray<{ message?: string }> | undefined,
  fallback: string,
): string {
  return sanitizeUserErrorMessage(issues?.[0]?.message, fallback);
}
