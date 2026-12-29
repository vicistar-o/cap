import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { formatValidationError } from "../../shared/errors";
import { sanitizeReferralCode } from "../../shared/format";
import { buildRegistrationEventId } from "../../shared/meta";
import { MIN_BIRTH_YEAR, deriveAgeBracketFromBirthYear, getMaxBirthYear } from "../../shared/nigeria";
import { normalizeNigerianPhone } from "../../shared/phone";
import { getSystemConfig } from "../lib/config";
import { buildReferralSlugFromName, generateSecureToken, hashPin, sha256Hex, verifyPin } from "../lib/crypto";
import { type AppContext, type AppEnv, type AppNext, getPublicBaseUrl, scheduleBackground } from "../lib/env";
import { getElderSlotsUsed, getMemberById } from "../lib/ledger";
import { extractClientIp, parseCookieValue, sendMetaCapiEvent } from "../lib/metaCapi";
import { safeJsonBody } from "../middleware/security";

const SESSION_COOKIE_NAME = "cap_session";
const SESSION_DAYS = 14;
const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_MINUTES = 15;

export async function loadSessionMiddleware(c: AppContext, next: AppNext) {
  const token =
    getCookie(c, SESSION_COOKIE_NAME) ||
    (c.req.header("Authorization")?.startsWith("Bearer ") ? c.req.header("Authorization")?.slice(7) : undefined);

  if (!token) {
    c.set("member", null);
    c.set("sessionToken", null);
    await next();
    return;
  }

  const tokenHash = await sha256Hex(token);
  const session = await c.env.DB.prepare(`SELECT member_id, expires_at FROM sessions WHERE token_hash = ?`)
    .bind(tokenHash)
    .first<{ member_id: string; expires_at: string }>();

  if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
    c.set("member", null);
    c.set("sessionToken", null);
    await next();
    return;
  }

  const member = await getMemberById(c.env.DB, session.member_id);
  if (!member || member.status === "suspended") {
    c.set("member", null);
    c.set("sessionToken", null);
    await next();
    return;
  }

  c.set("member", member);
  c.set("sessionToken", token);
  await next();
}

export async function requireAuth(c: AppContext, next: AppNext) {
  if (!c.get("member")) {
    return c.json({ error: "Please sign in with your phone number and password to continue." }, 401);
  }
  await next();
}

export async function requireOperator(c: AppContext, next: AppNext) {
  const member = c.get("member");
  if (!member) {
    return c.json({ error: "Please sign in first." }, 401);
  }
  if (member.role !== "operator") {
    return c.json({ error: "Operator access is required for this action." }, 403);
  }
  await next();
}

async function createSession(c: AppContext, memberId: string): Promise<string> {
  const token = generateSecureToken(32);
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86400000).toISOString();

  await c.env.DB.prepare(
    `INSERT INTO sessions (id, member_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(`sess-${crypto.randomUUID()}`, memberId, tokenHash, expiresAt, now.toISOString())
    .run();

  const isSecure = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecure,
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });

  return token;
}

const joinSchema = z.object({
  phone: z
    .string()
    .min(7, "Please enter a valid Nigerian phone number.")
    .max(32, "Please enter a valid Nigerian phone number."),
  password: z
    .string()
    .min(4, "Please choose a password with at least 4 letters or numbers.")
    .max(72, "Your password is too long. Please use 72 characters or fewer."),
  fullName: z
    .string()
    .trim()
    .min(2, "Please type your first name or full name (at least 2 letters).")
    .max(100, "Your name is too long."),
  gender: z.enum(["female", "male"]).optional().nullable(),
  birthYear: z.number().int("Please enter a valid 4-digit birth year.").optional().nullable(),
  birthMonth: z
    .number()
    .int()
    .min(1, "Please select the month you were born.")
    .max(12, "Please select the month you were born.")
    .optional()
    .nullable(),
  stateOfResidence: z.string().trim().min(2, "Please select the state where you live.").max(60).optional().nullable(),
  email: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
  ageBracket: z.enum(["51-59", "60-69", "70+"]).optional(),
  cityState: z.string().trim().min(2).max(100).optional(),
  circleType: z.enum(["church", "market", "retiree", "trade", "community"]).optional(),
  circleName: z.string().trim().max(120).optional().or(z.literal("")),
  businessName: z.string().trim().max(120).optional().or(z.literal("")),
  businessCategory: z.string().trim().max(80).optional().or(z.literal("")),
  tier: z.enum(["starter", "agent", "elder"]).optional(),
  referralCode: z.string().trim().max(200, "Please check the invite code — it looks too long.").optional().or(z.literal("")),
  metaAttribution: z
    .object({
      fbc: z.string().trim().max(255).optional().nullable(),
      fbp: z.string().trim().max(255).optional().nullable(),
      fbclid: z.string().trim().max(255).optional().nullable(),
      utmSource: z.string().trim().max(120).optional().nullable(),
      utmMedium: z.string().trim().max(120).optional().nullable(),
      utmCampaign: z.string().trim().max(180).optional().nullable(),
      utmContent: z.string().trim().max(180).optional().nullable(),
      eventSourceUrl: z.string().trim().max(512).optional().nullable(),
    })
    .optional()
    .nullable(),
});

const loginSchema = z.object({
  phone: z
    .string()
    .min(7, "Please enter a valid Nigerian phone number.")
    .max(32, "Please enter a valid Nigerian phone number."),
  password: z.string().min(4, "Please enter your password.").max(72, "Please check your password."),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(4, "Please enter your current password.").max(72, "Please check your current password."),
  newPassword: z
    .string()
    .min(4, "New password must be at least 4 characters.")
    .max(72, "Your new password is too long. Please use 72 characters or fewer."),
});

const forgotVerifySchema = z.object({
  phone: z
    .string()
    .min(7, "Please enter a valid Nigerian phone number.")
    .max(32, "Please enter a valid Nigerian phone number."),
  birthYear: z.number().int("Please enter a valid 4-digit birth year."),
  birthMonth: z
    .number()
    .int()
    .min(1, "Please choose your birth month.")
    .max(12, "Please choose your birth month."),
});

const forgotResetSchema = z.object({
  resetToken: z
    .string()
    .min(32, "This password reset step expired. Please start again.")
    .max(128, "This password reset step expired. Please start again."),
  newPassword: z
    .string()
    .min(4, "Please choose a password with at least 4 letters or numbers.")
    .max(72, "Your password is too long. Please use 72 characters or fewer."),
});

const RESET_TOKEN_MINUTES = 10;
const RESET_MISMATCH_ERROR =
  "Those details do not match our records. Please check your phone number, birth year, and birth month.";

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/me", (c) => {
  return c.json({ member: c.get("member") });
});

authRoutes.post("/join", async (c) => {
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = joinSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please check your registration details and try again.") },
      400,
    );
  }

  const data = parsed.data;
  if (data.birthYear !== undefined && data.birthYear !== null) {
    const maxBirthYear = getMaxBirthYear(new Date());
    if (data.birthYear < MIN_BIRTH_YEAR || data.birthYear > maxBirthYear) {
      return c.json(
        { error: `Please enter a valid birth year between ${MIN_BIRTH_YEAR} and ${maxBirthYear}.` },
        400,
      );
    }
  }
  const phoneE164 = normalizeNigerianPhone(data.phone);
  if (!phoneE164) {
    return c.json({ error: "Please enter a valid Nigerian phone number (e.g., 0803 123 4567)." }, 400);
  }

  const tier = data.tier ?? "starter";
  const ageBracket = data.ageBracket ?? (data.birthYear ? deriveAgeBracketFromBirthYear(data.birthYear) : "51-59");
  const stateOfResidence = data.stateOfResidence?.trim() || null;
  const cityState = data.cityState?.trim() || stateOfResidence || "Nigeria";
  const circleType = data.circleType ?? "community";

  const codeUpper =
    data.referralCode && data.referralCode.trim().length > 0 ? sanitizeReferralCode(data.referralCode) : "";
  const baseSlug = buildReferralSlugFromName(data.fullName);

  // Run independent validation reads, base slug check, and PBKDF2 hashing in parallel
  const [elderCapCheck, existing, refMember, existingCode, pinHash] = await Promise.all([
    tier === "elder"
      ? Promise.all([getElderSlotsUsed(c.env.DB), getSystemConfig(c.env.DB)])
      : Promise.resolve(null),
    c.env.DB.prepare(`SELECT id, status FROM members WHERE phone_e164 = ?`)
      .bind(phoneE164)
      .first<{ id: string; status: string }>(),
    codeUpper.length > 0
      ? c.env.DB.prepare(
          `SELECT id FROM members WHERE referral_code = ? COLLATE NOCASE AND status = 'active'`,
        )
          .bind(codeUpper)
          .first<{ id: string }>()
      : Promise.resolve(null),
    c.env.DB.prepare(`SELECT 1 FROM members WHERE referral_code = ? COLLATE NOCASE`).bind(baseSlug).first(),
    hashPin(data.password),
  ]);

  // Enforce Elder slot cap early only if caller explicitly requested elder
  if (elderCapCheck) {
    const [used, cfg] = elderCapCheck;
    if (used >= cfg.rules.elderMaxSlots) {
      return c.json(
        { error: `All ${cfg.rules.elderMaxSlots} Elder slots have been filled. You can join as Agent or Starter.` },
        409,
      );
    }
  }

  // One phone = one Agent ID — NEVER overwrite an existing active OR pending_payment account
  if (existing) {
    return c.json(
      { error: "This phone number already has a Community Agent ID. One phone = one ID. Please sign in." },
      409,
    );
  }

  // Resolve optional referral code (sanitizes WhatsApp punctuation/URLs + case-insensitive indexed lookup)
  let referredById: string | null = null;
  if (codeUpper.length > 0) {
    if (!refMember) {
      return c.json({ error: `Referral code "${codeUpper}" was not found or is not active.` }, 400);
    }
    referredById = refMember.id;
  }

  const nowIso = new Date().toISOString();
  const memberId = `m-${crypto.randomUUID()}`;

  const nextRefSeq = async (): Promise<number> => {
    const row = await c.env.DB.prepare(
      `INSERT INTO counters (name, value) VALUES (?, 2)
       ON CONFLICT(name) DO UPDATE SET value = value + 1
       RETURNING value`,
    )
      .bind(`ref_seq:${baseSlug}`)
      .first<{ value: number }>();
    return Number(row?.value ?? 2);
  };

  // Atomic counter increments in parallel (avoids COUNT(*) race condition)
  const [seqRow, initialRefSeq] = await Promise.all([
    c.env.DB.prepare(
      `INSERT INTO counters (name, value) VALUES ('member_seq', 1)
       ON CONFLICT(name) DO UPDATE SET value = value + 1
       RETURNING value`,
    ).first<{ value: number }>(),
    existingCode ? nextRefSeq() : Promise.resolve(null),
  ]);
  const seq = Number(seqRow?.value ?? Date.now() % 100000);
  const memberCode = `CAP-${nowIso.slice(0, 4)}-${String(seq).padStart(4, "0")}-${generateSecureToken(2).toUpperCase()}`;

  // Name-based referral code: clean bare slug first, suffix ONLY when taken.
  // Backed by D1 UNIQUE constraint + atomic per-slug counter for zero collisions under high concurrency.
  const ma = data.metaAttribution;
  const cookieHeader = c.req.header("Cookie");
  const metaFbc = (ma?.fbc || parseCookieValue(cookieHeader, "_fbc") || "").trim().slice(0, 255) || null;
  const metaFbp = (ma?.fbp || parseCookieValue(cookieHeader, "_fbp") || "").trim().slice(0, 255) || null;
  const metaFbclid = (ma?.fbclid || "").trim().slice(0, 255) || null;
  const utmSource = (ma?.utmSource || "").trim().slice(0, 120) || null;
  const utmMedium = (ma?.utmMedium || "").trim().slice(0, 120) || null;
  const utmCampaign = (ma?.utmCampaign || "").trim().slice(0, 180) || null;
  const utmContent = (ma?.utmContent || "").trim().slice(0, 180) || null;
  const metaClientIp = extractClientIp(c.req.raw.headers);
  const metaUserAgent = (c.req.header("User-Agent") || "").trim().slice(0, 512) || null;

  let referralCode = initialRefSeq !== null ? `${baseSlug}${initialRefSeq}` : baseSlug;
  let inserted = false;

  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await c.env.DB.prepare(
        `INSERT INTO members (
           id, member_code, phone_e164, phone_verified_at, pin_hash, full_name, email,
           gender, birth_year, birth_month, state_of_residence,
           age_bracket, city_state, circle_type, circle_name, business_name, business_category,
           directory_listed, tier, status, role, capital_stake_ngn, referral_code, referred_by_id,
           meta_fbc, meta_fbp, meta_fbclid, utm_source, utm_medium, utm_campaign, utm_content,
           meta_client_ip, meta_user_agent,
           created_at, updated_at
         ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'pending_payment', 'member', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          memberId,
          memberCode,
          phoneE164,
          pinHash,
          data.fullName,
          data.email || null,
          data.gender ?? null,
          data.birthYear ?? null,
          data.birthMonth ?? null,
          stateOfResidence,
          ageBracket,
          cityState,
          circleType,
          data.circleName || null,
          data.businessName || null,
          data.businessCategory || null,
          tier,
          referralCode,
          referredById,
          metaFbc,
          metaFbp,
          metaFbclid,
          utmSource,
          utmMedium,
          utmCampaign,
          utmContent,
          metaClientIp,
          metaUserAgent,
          nowIso,
          nowIso,
        )
        .run();
      inserted = true;
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("phone_e164")) {
        return c.json({ error: "This phone number is already registered. Please sign in instead." }, 409);
      }
      if (msg.includes("referral_code")) {
        referralCode =
          attempt < 15
            ? `${baseSlug}${await nextRefSeq()}`
            : `${baseSlug}-${generateSecureToken(2).toUpperCase()}`;
        continue;
      }
      throw err;
    }
  }

  if (!inserted) {
    return c.json({ error: "Could not finish creating your account right now. Please try again." }, 500);
  }

  const [, memberRow] = await Promise.all([createSession(c, memberId), getMemberById(c.env.DB, memberId)]);
  const member = memberRow!;

  // Fire Server-Side Meta CAPI CompleteRegistration using exact shared event_id for browser deduplication
  const eventSourceUrl = ma?.eventSourceUrl || `${getPublicBaseUrl(c.env, c.req.url)}/join`;
  scheduleBackground(
    c,
    sendMetaCapiEvent(c.env.DB, c.env, {
      eventId: buildRegistrationEventId(member.id),
      eventName: "CompleteRegistration",
      eventSourceUrl,
      user: {
        memberId: member.id,
        phoneE164: member.phone_e164,
        fullName: member.full_name,
        email: member.email,
        gender: member.gender ?? null,
        state: member.state_of_residence ?? member.city_state,
        city: member.city_state,
        fbc: metaFbc,
        fbp: metaFbp,
        clientIp: metaClientIp,
        userAgent: metaUserAgent,
      },
      customData: {
        status: true,
        content_name: "Community Agent Registration",
      },
    }),
  );

  // Payment flow is intentionally decoupled from signup so new members enter their dashboard immediately.
  return c.json({ ok: true, member, payment: null }, 201);
});

authRoutes.post("/login", async (c) => {
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Enter your phone number and password.") },
      400,
    );
  }

  const phoneE164 = normalizeNigerianPhone(parsed.data.phone);
  if (!phoneE164) {
    return c.json({ error: "Please enter a valid Nigerian phone number." }, 400);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Check rate-limit lockout BEFORE spending PBKDF2 CPU
  const attemptRow = await c.env.DB.prepare(
    `SELECT failed_count, locked_until FROM login_attempts WHERE phone_e164 = ?`,
  )
    .bind(phoneE164)
    .first<{ failed_count: number; locked_until: string | null }>();

  if (attemptRow?.locked_until && new Date(attemptRow.locked_until).getTime() > now.getTime()) {
    const minsLeft = Math.max(1, Math.ceil((new Date(attemptRow.locked_until).getTime() - now.getTime()) / 60000));
    return c.json(
      { error: `Too many wrong password tries. Please wait ${minsLeft} minute${minsLeft === 1 ? "" : "s"} and try again.` },
      429,
    );
  }

  const row = await c.env.DB.prepare(`SELECT id, pin_hash, status FROM members WHERE phone_e164 = ?`)
    .bind(phoneE164)
    .first<{ id: string; pin_hash: string; status: string }>();

  const passwordOk = row ? await verifyPin(parsed.data.password, row.pin_hash) : false;

  if (!row || !passwordOk) {
    const nextCount = (attemptRow?.locked_until ? 0 : Number(attemptRow?.failed_count ?? 0)) + 1;
    const lockedUntil =
      nextCount >= MAX_LOGIN_FAILURES ? new Date(now.getTime() + LOCKOUT_MINUTES * 60000).toISOString() : null;
    await c.env.DB.prepare(
      `INSERT INTO login_attempts (phone_e164, failed_count, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(phone_e164) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
    )
      .bind(phoneE164, nextCount, lockedUntil, nowIso)
      .run();

    // Unified message avoids phone number enumeration
    return c.json({ error: "Invalid phone number or password." }, 401);
  }

  if (row.status === "suspended") {
    return c.json({ error: "This account is paused. Please contact an operator for help." }, 403);
  }

  // Clear failed attempts on successful login
  await c.env.DB.prepare(`DELETE FROM login_attempts WHERE phone_e164 = ?`).bind(phoneE164).run();

  await createSession(c, row.id);
  const member = await getMemberById(c.env.DB, row.id);
  return c.json({ ok: true, member });
});

authRoutes.post("/change-password", requireAuth, async (c) => {
  const member = c.get("member")!;
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: formatValidationError(parsed.error.issues, "Enter valid passwords.") }, 400);
  }

  const row = await c.env.DB.prepare(`SELECT pin_hash FROM members WHERE id = ?`)
    .bind(member.id)
    .first<{ pin_hash: string }>();
  if (!row || !(await verifyPin(parsed.data.currentPassword, row.pin_hash))) {
    return c.json({ error: "Your current password is incorrect." }, 401);
  }

  const nextHash = await hashPin(parsed.data.newPassword);
  await c.env.DB.prepare(`UPDATE members SET pin_hash = ?, updated_at = ? WHERE id = ?`)
    .bind(nextHash, new Date().toISOString(), member.id)
    .run();

  return c.json({ ok: true, message: "Your password has been updated." });
});

authRoutes.post("/forgot-password/verify", async (c) => {
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = forgotVerifySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Enter your phone number and date of birth.") },
      400,
    );
  }

  const phoneE164 = normalizeNigerianPhone(parsed.data.phone);
  if (!phoneE164) {
    return c.json({ error: "Please enter a valid Nigerian phone number." }, 400);
  }

  const now = new Date();
  const maxBirthYear = getMaxBirthYear(now);
  if (parsed.data.birthYear < MIN_BIRTH_YEAR || parsed.data.birthYear > maxBirthYear) {
    return c.json(
      { error: `Please enter a valid birth year between ${MIN_BIRTH_YEAR} and ${maxBirthYear}.` },
      400,
    );
  }
  const nowIso = now.toISOString();
  const attemptKey = `reset:${phoneE164}`;

  const attemptRow = await c.env.DB.prepare(
    `SELECT failed_count, locked_until FROM login_attempts WHERE phone_e164 = ?`,
  )
    .bind(attemptKey)
    .first<{ failed_count: number; locked_until: string | null }>();

  if (attemptRow?.locked_until && new Date(attemptRow.locked_until).getTime() > now.getTime()) {
    const minsLeft = Math.max(1, Math.ceil((new Date(attemptRow.locked_until).getTime() - now.getTime()) / 60000));
    return c.json(
      { error: `Too many tries. Please wait ${minsLeft} minute${minsLeft === 1 ? "" : "s"} and try again.` },
      429,
    );
  }

  const row = await c.env.DB.prepare(
    `SELECT id, birth_year, birth_month, status FROM members WHERE phone_e164 = ?`,
  )
    .bind(phoneE164)
    .first<{ id: string; birth_year: number | null; birth_month: number | null; status: string }>();

  const matches =
    Boolean(row) &&
    row!.status !== "suspended" &&
    row!.birth_year !== null &&
    row!.birth_month !== null &&
    Number(row!.birth_year) === parsed.data.birthYear &&
    Number(row!.birth_month) === parsed.data.birthMonth;

  if (!matches) {
    const nextCount = (attemptRow?.locked_until ? 0 : Number(attemptRow?.failed_count ?? 0)) + 1;
    const lockedUntil =
      nextCount >= MAX_LOGIN_FAILURES ? new Date(now.getTime() + LOCKOUT_MINUTES * 60000).toISOString() : null;
    await c.env.DB.prepare(
      `INSERT INTO login_attempts (phone_e164, failed_count, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(phone_e164) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
    )
      .bind(attemptKey, nextCount, lockedUntil, nowIso)
      .run();

    // Unified message avoids leaking whether the phone number exists or which field was wrong
    return c.json({ error: RESET_MISMATCH_ERROR }, 401);
  }

  await c.env.DB.prepare(`DELETE FROM login_attempts WHERE phone_e164 = ?`).bind(attemptKey).run();

  const rawToken = generateSecureToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(now.getTime() + RESET_TOKEN_MINUTES * 60000).toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM password_reset_tokens WHERE member_id = ?`).bind(row!.id),
    c.env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, member_id, token_hash, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
    ).bind(`pr-${crypto.randomUUID()}`, row!.id, tokenHash, expiresAt, nowIso),
  ]);

  return c.json({ ok: true, resetToken: rawToken });
});

authRoutes.post("/forgot-password/reset", async (c) => {
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = forgotResetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please enter a valid new password.") },
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const tokenHash = await sha256Hex(parsed.data.resetToken);

  const claimed = await c.env.DB.prepare(
    `UPDATE password_reset_tokens
     SET used_at = ?
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
     RETURNING member_id`,
  )
    .bind(nowIso, tokenHash, nowIso)
    .first<{ member_id: string }>();

  if (!claimed) {
    return c.json({ error: "This password reset step expired. Please start again." }, 400);
  }

  const memberRow = await c.env.DB.prepare(`SELECT id, phone_e164, status FROM members WHERE id = ?`)
    .bind(claimed.member_id)
    .first<{ id: string; phone_e164: string; status: string }>();

  if (!memberRow || memberRow.status === "suspended") {
    return c.json({ error: "Could not reset password for this account." }, 403);
  }

  const nextHash = await hashPin(parsed.data.newPassword);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE members SET pin_hash = ?, updated_at = ? WHERE id = ?`).bind(
      nextHash,
      nowIso,
      memberRow.id,
    ),
    c.env.DB.prepare(`DELETE FROM sessions WHERE member_id = ?`).bind(memberRow.id),
    c.env.DB.prepare(`DELETE FROM login_attempts WHERE phone_e164 IN (?, ?)`).bind(
      memberRow.phone_e164,
      `reset:${memberRow.phone_e164}`,
    ),
  ]);

  await createSession(c, memberRow.id);
  const member = await getMemberById(c.env.DB, memberRow.id);
  return c.json({ ok: true, member });
});

authRoutes.post("/logout", async (c) => {
  const token = c.get("sessionToken");
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run();
  }
  const isHttps = new URL(c.req.url).protocol === "https:";
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/", secure: isHttps, sameSite: "Lax" });
  return c.json({ ok: true });
});

authRoutes.post("/logout-all", requireAuth, async (c) => {
  const member = c.get("member")!;
  await c.env.DB.prepare(`DELETE FROM sessions WHERE member_id = ?`).bind(member.id).run();
  const isHttps = new URL(c.req.url).protocol === "https:";
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/", secure: isHttps, sameSite: "Lax" });
  return c.json({ ok: true, message: "Signed out of all devices." });
});
