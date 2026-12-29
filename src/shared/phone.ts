/**
 * Nigerian mobile phone utilities built for real-world typing, pasting, browser autofill,
 * WhatsApp Unicode marks, duplicate country codes, and typo recovery behind the scenes.
 * Canonical storage format: E.164 (+234XXXXXXXXXX).
 */

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00A0]/g;
const VALID_MOBILE_LOCAL_RE = /^[789][01]\d{8}$/;
const VALID_PREFIX_START_RE = /^(?:0(?:[789](?:[01]\d*)?)?|[789](?:[01]\d*)?)$/;
const REPEATED_TAIL_RE = /(\d)\1{7}$/;

function stripInvisibleAndFormatting(raw: string): string {
  return raw.replace(INVISIBLE_CHARS_RE, "").trim();
}

/**
 * Aggressively strip redundant Nigerian country codes (`+234`, `00234`, `234`, or doubled
 * `234234...`) and accidental double leading zeros (`00803...`) while preserving valid
 * local typing (`0803...` or `803...`).
 */
function stripCountryCodePrefixes(inputDigits: string): { digits: string; strippedPrefix: boolean } {
  let digits = inputDigits;
  let strippedCountryCode = false;

  // Guard loop handles even pasted double prefixes like "+234 +234 810 323 4894"
  for (let i = 0; i < 4; i++) {
    if (digits.startsWith("00234")) {
      digits = digits.slice(5);
      strippedCountryCode = true;
      continue;
    }
    // No Nigerian mobile number starts with 234 — strip immediately when pasted or completed!
    if (digits.startsWith("234") && (digits.length === 3 || /^[02789]/.test(digits[3]))) {
      digits = digits.slice(3);
      strippedCountryCode = true;
      continue;
    }
    // Collapse accidental double leading zero (e.g. "00803..." -> "0803...")
    // Wait until 3rd digit so typing "00" -> "00234" still works seamlessly.
    if (digits.startsWith("00") && digits.length >= 3 && digits[2] !== "2") {
      digits = digits.slice(1);
      continue;
    }
    break;
  }

  // After stripping a country code, collapse any redundant leading zero ("+234 0810..." -> "810...")
  if (strippedCountryCode && digits.startsWith("0") && digits.length > 1) {
    digits = digits.slice(1);
  }

  return { digits, strippedPrefix: strippedCountryCode };
}

/**
 * Normalize a pasted, autofilled, or typed Nigerian phone string into editable local digits
 * (`0XXXXXXXXXX` up to 11 digits, or `XXXXXXXXXX` up to 10 digits).
 */
export function sanitizeNigerianPhoneDraft(raw: string): string {
  const cleaned = stripInvisibleAndFormatting(raw);
  if (!cleaned) return "";

  const onlyDigits = cleaned.replace(/\D/g, "");
  if (!onlyDigits) return "";

  const { digits } = stripCountryCodePrefixes(onlyDigits);
  const maxLen = digits.startsWith("0") ? 11 : 10;
  return digits.slice(0, maxLen);
}

/** Same as sanitizeNigerianPhoneDraft, plus whether a redundant country code / double zero was auto-removed */
export function sanitizeNigerianPhoneDraftDetailed(raw: string): {
  digits: string;
  strippedPrefix: boolean;
} {
  const cleaned = stripInvisibleAndFormatting(raw);
  if (!cleaned) return { digits: "", strippedPrefix: false };

  const onlyDigits = cleaned.replace(/\D/g, "");
  if (!onlyDigits) return { digits: "", strippedPrefix: false };

  const result = stripCountryCodePrefixes(onlyDigits);
  const maxLen = result.digits.startsWith("0") ? 11 : 10;
  return {
    digits: result.digits.slice(0, maxLen),
    strippedPrefix: result.strippedPrefix,
  };
}

/** Format draft digits for easy reading by seniors (0803 123 4567 or 803 123 4567) */
export function formatNigerianPhoneDraft(raw: string): string {
  const digits = sanitizeNigerianPhoneDraft(raw);
  if (!digits) return "";

  if (digits.startsWith("0")) {
    if (digits.length <= 4) return digits;
    if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 11)}`;
  }

  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 10)}`;
}

/**
 * Normalize Nigerian phone numbers into canonical E.164 (+234XXXXXXXXXX).
 * Resilient against: 08031234567, 8031234567, 2348031234567, +2348031234567,
 * +23408031234567, 002348031234567, 2342348031234567, 008031234567,
 * spaces, dashes, parens, dots, surrounding text, and WhatsApp invisible Unicode chars.
 */
export function normalizeNigerianPhone(raw: string): string | null {
  const cleaned = stripInvisibleAndFormatting(raw);
  if (!cleaned) return null;

  // Reject clearly non-phone strings that contain words (except harmless phone labels stripped only in UI)
  if (!/^[\d\s\-()./+]+$/.test(cleaned)) return null;

  const onlyDigits = cleaned.replace(/\D/g, "");
  if (!onlyDigits) return null;

  const { digits } = stripCountryCodePrefixes(onlyDigits);

  let local: string | null = null;
  if (digits.startsWith("0") && digits.length === 11) {
    local = digits.slice(1);
  } else if (!digits.startsWith("0") && digits.length === 10) {
    local = digits;
  }

  if (!local || !VALID_MOBILE_LOCAL_RE.test(local)) {
    return null;
  }
  if (REPEATED_TAIL_RE.test(local)) {
    return null;
  }
  return `+234${local}`;
}

export interface PhoneInspection {
  digits: string;
  formatted: string;
  e164: string | null;
  isValid: boolean;
  remainingDigits: number;
  invalidPrefix: boolean;
  repeatedDigits: boolean;
  statusMessage: string | null;
}

/** Live validation & crystal-clear senior-friendly feedback for Nigerian phone inputs */
export function inspectNigerianPhone(raw: string): PhoneInspection {
  const { digits, strippedPrefix } = sanitizeNigerianPhoneDraftDetailed(raw);
  const formatted = formatNigerianPhoneDraft(digits);
  if (!digits) {
    return {
      digits: "",
      formatted: "",
      e164: null,
      isValid: false,
      remainingDigits: 11,
      invalidPrefix: false,
      repeatedDigits: false,
      statusMessage: strippedPrefix ? "+234 is already set — just type your phone number." : null,
    };
  }

  // Still typing the first 1–2 digits of 234 / 00234
  const typingCountryCode =
    digits === "2" || digits === "23" || digits === "00" || digits === "002" || digits === "0023";

  const expectedLen = digits.startsWith("0") ? 11 : 10;
  const remainingDigits = Math.max(0, expectedLen - digits.length);
  const invalidPrefix = !typingCountryCode && !VALID_PREFIX_START_RE.test(digits);
  const e164 = remainingDigits === 0 ? normalizeNigerianPhone(digits) : null;
  const repeatedDigits =
    remainingDigits === 0 &&
    !invalidPrefix &&
    !e164 &&
    REPEATED_TAIL_RE.test(digits.startsWith("0") ? digits.slice(1) : digits);

  let statusMessage: string | null = null;
  if (typingCountryCode) {
    statusMessage = "+234 is already set — type your number starting with 070, 080, 081, 090, or 091.";
  } else if (invalidPrefix) {
    statusMessage = "Nigerian mobile numbers start with 070, 080, 081, 090, or 091.";
  } else if (repeatedDigits) {
    statusMessage = "This does not look like a real phone number. Please check your digits.";
  } else if (e164) {
    statusMessage = `Ready: ${formatNigerianPhoneInternational(e164)}`;
  } else if (remainingDigits > 0) {
    statusMessage = `${remainingDigits} more number${remainingDigits === 1 ? "" : "s"} needed.`;
  }

  return {
    digits,
    formatted,
    e164,
    isValid: Boolean(e164),
    remainingDigits,
    invalidPrefix,
    repeatedDigits,
    statusMessage,
  };
}

export function formatNigerianPhone(e164: string): string {
  const norm = normalizeNigerianPhone(e164);
  if (!norm) return e164;
  const local = norm.slice(4);
  return `0${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

export function formatNigerianPhoneInternational(e164: string): string {
  const norm = normalizeNigerianPhone(e164);
  if (!norm) return e164;
  const local = norm.slice(4);
  return `+234 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

export function maskPhone(e164: string): string {
  const norm = normalizeNigerianPhone(e164);
  if (!norm) return "080 •••• ••00";
  const local = norm.slice(4);
  return `0${local.slice(0, 2)}• ••• ${local.slice(7)}`;
}
