const PBKDF2_ITERATIONS = 100000;
const encoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error("Invalid hex length");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

/** Secure random token (32 bytes hex = 64 chars) */
export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** Secure random index in [0, maxExclusive) using rejection sampling (no modulo bias) */
export function secureRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const arr = new Uint32Array(1);
  do {
    crypto.getRandomValues(arr);
  } while (arr[0] >= limit);
  return arr[0] % maxExclusive;
}

const HONORIFIC_WORDS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "prof",
  "chief",
  "elder",
  "pastor",
  "rev",
  "alhaji",
  "alhaja",
  "hajia",
  "hajiya",
  "madam",
  "mallam",
  "malam",
  "imam",
  "ustaz",
  "bishop",
  "apostle",
  "prophet",
  "prophetess",
  "barr",
  "barrister",
  "pharm",
  "arc",
  "prince",
  "princess",
  "bro",
  "brother",
  "sis",
  "sister",
  "otunba",
  "yeye",
  "oba",
  "eze",
  "igwe",
  "pa",
  "ma",
  "hon",
  "engr",
  "sir",
  "lady",
  "dame",
  "deacon",
  "deaconess",
  "evang",
  "evangelist",
]);

/**
 * Build a clean, uppercase, human-friendly referral code base slug from a member's name.
 * Strips diacritics, splits on dots/hyphens/spaces, removes Nigerian honorifics and leading
 * 1-letter initials when a real name follows, and never emits an all-numeric phone slug.
 * Examples: "Victor" -> "VICTOR", "Mrs.Funke Balogun" -> "FUNKE", "Madam Grace Bassey" -> "GRACE",
 * "Hajiya Zainab Ibrahim" -> "ZAINAB", "J. K. Okafor" -> "OKAFOR", "Mama Ade" -> "MAMAADE".
 */
export function buildReferralSlugFromName(fullName: string): string {
  const ascii = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  const rawWords = ascii
    .split(/[\s\-_.]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
    .filter((w) => w.length > 0);

  const words = [...rawWords];
  while (words.length > 1 && HONORIFIC_WORDS.has(words[0].toLowerCase())) {
    words.shift();
  }

  // Skip leading single-letter initials when a real >=3-letter word follows (e.g. "J. K. Okafor" -> "OKAFOR")
  while (words.length > 1 && words[0].length === 1 && words.some((w, idx) => idx > 0 && w.length >= 3)) {
    words.shift();
  }

  let base = "";
  if (words.length >= 2 && /^(mama|baba|iya|mummy|daddy)$/i.test(words[0])) {
    const rest = words.slice(1);
    const substantive = rest.find((w) => w.length >= 2) ?? rest[0];
    base = `${words[0]}${substantive}`;
  } else if (words.length >= 1) {
    base = words[0];
    let nextIdx = 1;
    while (base.length < 3 && nextIdx < words.length) {
      base = `${base}${words[nextIdx]}`;
      nextIdx++;
    }
  }

  const slug = base.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  // Require at least 3 chars AND at least one letter so an accidentally typed phone number never becomes a public code
  return slug.length >= 3 && /[A-Z]/.test(slug) ? slug : "MEMBER";
}

/** SHA-256 hex digest */
export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return bytesToHex(new Uint8Array(buf));
}

/** Constant-time string comparison by hashing both inputs to fixed 32-byte SHA-256 digests */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (x: ArrayBuffer, y: ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(hashA, hashB);
  }
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/** Hash 4-digit PIN using PBKDF2-SHA256 (100,000 iterations) */
export async function hashPin(pin: string, saltHex?: string): Promise<string> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const actualSaltHex = saltHex ?? bytesToHex(saltBytes);
  const keyMaterial = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256,
  );
  return `pbkdf2:${PBKDF2_ITERATIONS}:${actualSaltHex}:${bytesToHex(new Uint8Array(bits))}`;
}

/** Verify PIN against stored pbkdf2:iterations:saltHex:hashHex format in constant time */
export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") {
    return false;
  }
  const iterations = parseInt(parts[1], 10);
  const saltHex = parts[2];
  if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex) {
    return false;
  }
  const keyMaterial = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: hexToBytes(saltHex),
      iterations,
    },
    keyMaterial,
    256,
  );
  const derivedHex = bytesToHex(new Uint8Array(bits));
  return timingSafeEqualStrings(derivedHex, parts[3]);
}

/** Compute HMAC-SHA256 hex digest using Web Crypto */
export async function hmacSha256Hex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

/**
 * Verify Korapay webhook signature (`x-korapay-signature`).
 * Per Kora docs, HMAC-SHA256 is computed over JSON.stringify(payload.data) using the merchant Secret Key.
 */
export async function verifyKorapaySignature(
  dataObject: unknown,
  signatureHeader: string | undefined | null,
  secretKey: string,
): Promise<boolean> {
  if (!signatureHeader || !secretKey || dataObject === undefined || dataObject === null) {
    return false;
  }
  const computed = await hmacSha256Hex(JSON.stringify(dataObject), secretKey);
  return timingSafeEqualStrings(computed.toLowerCase(), signatureHeader.trim().toLowerCase());
}
