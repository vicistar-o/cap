/** Ensure ?next= redirect targets stay strictly on same-origin app paths (prevents open redirects) */
export function getSafeRedirectPath(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  if (/^\/[a-zA-Z]+:/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
