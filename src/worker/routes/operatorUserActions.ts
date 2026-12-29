import { Hono } from "hono";
import { z } from "zod";
import { formatValidationError } from "../../shared/errors";
import { maskAccountLast4 } from "../../shared/telemetry";
import { type AppContext, type AppEnv } from "../lib/env";
import { safeJsonBody } from "../middleware/security";
import { requireOperator } from "./auth";

export const operatorUserActionsRoutes = new Hono<AppEnv>();
operatorUserActionsRoutes.use("*", requireOperator);

const NOTE_CATEGORIES = ["general", "support", "verification", "payout", "fraud_review"] as const;
const PHYSICAL_CARD_STATUSES = [
  "not_applicable",
  "eligible",
  "requested",
  "dispatched",
  "delivered",
] as const;

const statusActionSchema = z.object({
  status: z.enum(["active", "suspended"]),
  note: z.string().trim().max(300, "Keep the reason under 300 characters.").optional(),
});

const roleActionSchema = z.object({
  role: z.enum(["member", "operator"]),
  note: z.string().trim().max(300, "Keep the reason under 300 characters.").optional(),
});

const bankActionSchema = z.object({
  action: z.enum(["verify", "unverify", "reset"]).default("reset"),
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a brief reason (at least 3 characters).")
    .max(300, "Keep the reason under 300 characters.")
    .optional(),
  note: z.string().trim().max(300, "Keep the reason under 300 characters.").optional(),
});

const bankResetSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a brief reason for resetting bank details (at least 3 characters).")
    .max(300, "Keep the reason under 300 characters.")
    .optional(),
  note: z
    .string()
    .trim()
    .min(3, "Please provide a brief reason for resetting bank details (at least 3 characters).")
    .max(300, "Keep the reason under 300 characters.")
    .optional(),
});

const profileUpdateSchema = z.object({
  cityState: z
    .string()
    .trim()
    .min(2, "City/State must be at least 2 characters.")
    .max(100, "City/State is too long.")
    .optional(),
  stateOfResidence: z
    .string()
    .trim()
    .min(2, "State must be at least 2 characters.")
    .max(60, "State name is too long.")
    .nullable()
    .optional(),
  directoryListed: z.boolean().optional(),
  physicalCardStatus: z.enum(PHYSICAL_CARD_STATUSES).optional(),
  physicalCardAddress: z
    .string()
    .trim()
    .max(240, "Delivery address must be 240 characters or fewer.")
    .nullable()
    .optional(),
  note: z.string().trim().max(300, "Keep the note under 300 characters.").optional(),
});

const noteCreateSchema = z.object({
  note: z
    .string()
    .trim()
    .min(2, "Please enter a note (at least 2 characters).")
    .max(1000, "Keep the note under 1,000 characters."),
  category: z.enum(NOTE_CATEGORIES).optional().default("general"),
});

async function logAudit(
  db: D1Database,
  operatorId: string,
  action: string,
  targetId: string,
  details: Record<string, unknown>,
  nowIso: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO operator_audit_log (id, operator_id, action, target_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      `aud-${crypto.randomUUID()}`,
      operatorId,
      action,
      targetId,
      JSON.stringify(details),
      nowIso,
    )
    .run();
}

function buildAuditStmt(
  db: D1Database,
  operatorId: string,
  action: string,
  targetId: string,
  details: Record<string, unknown>,
  nowIso: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO operator_audit_log (id, operator_id, action, target_id, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      `aud-${crypto.randomUUID()}`,
      operatorId,
      action,
      targetId,
      JSON.stringify(details),
      nowIso,
    );
}

async function handleStatusUpdate(c: AppContext) {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId") ?? "";
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = statusActionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Choose a valid member status.") },
      400,
    );
  }

  const target = await c.env.DB.prepare(
    `SELECT id, full_name, status, role, capital_stake_ngn, activated_at
     FROM members WHERE id = ?`,
  )
    .bind(memberId)
    .first<{
      id: string;
      full_name: string;
      status: string;
      role: string;
      capital_stake_ngn: number;
      activated_at: string | null;
    }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const requestedStatus = parsed.data.status;
  const note = parsed.data.note || "";

  if (requestedStatus === "suspended") {
    if (target.id === operator.id) {
      return c.json({ error: "You cannot suspend your own operator account." }, 400);
    }
    if (target.status === "suspended") {
      return c.json({ ok: true, status: "suspended", revokedSessions: 0 });
    }
    if (target.role === "operator") {
      const otherOps = await c.env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM members
         WHERE role = 'operator' AND status = 'active' AND id != ?`,
      )
        .bind(target.id)
        .first<{ cnt: number }>();
      if (Number(otherOps?.cnt ?? 0) < 1) {
        return c.json({ error: "Cannot suspend the last active operator account." }, 409);
      }
    }

    const nowIso = new Date().toISOString();
    const results = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE members
         SET status = 'suspended', updated_at = ?
         WHERE id = ?
           AND status != 'suspended'
           AND (role != 'operator' OR (SELECT COUNT(*) FROM members WHERE role = 'operator' AND status = 'active' AND id != ?) >= 1)`,
      ).bind(nowIso, target.id, target.id),
      c.env.DB.prepare(
        `DELETE FROM sessions WHERE member_id = ? AND (SELECT changes()) = 1`,
      ).bind(target.id),
    ]);

    if ((results[0]?.meta?.changes ?? 0) === 0) {
      return c.json({ error: "Member status could not be updated. Please refresh and try again." }, 409);
    }

    const revokedSessions = Number(results[1]?.meta?.changes ?? 0);
    await logAudit(
      c.env.DB,
      operator.id,
      "member_status_updated",
      target.id,
      { from: target.status, to: "suspended", revokedSessions, note },
      nowIso,
    );
    return c.json({ ok: true, status: "suspended", revokedSessions });
  }

  // Reactivating a member: never let an unactivated account skip payment verification.
  if (target.status !== "suspended") {
    return c.json({ ok: true, status: target.status, revokedSessions: 0 });
  }

  const nextStatus =
    target.activated_at || Number(target.capital_stake_ngn ?? 0) > 0 ? "active" : "pending_payment";
  const nowIso = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE members SET status = ?, updated_at = ? WHERE id = ? AND status = 'suspended'`).bind(
      nextStatus,
      nowIso,
      target.id,
    ),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_status_updated",
      target.id,
      { from: "suspended", to: nextStatus, note },
      nowIso,
    ),
  ]);

  return c.json({ ok: true, status: nextStatus, revokedSessions: 0 });
}

async function handleRoleUpdate(c: AppContext) {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId") ?? "";
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = roleActionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Choose a valid member role.") },
      400,
    );
  }

  const target = await c.env.DB.prepare(`SELECT id, status, role FROM members WHERE id = ?`)
    .bind(memberId)
    .first<{ id: string; status: string; role: string }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const nextRole = parsed.data.role;
  const note = parsed.data.note || "";

  if (target.id === operator.id && nextRole !== "operator") {
    return c.json({ error: "You cannot remove operator access from your own account." }, 400);
  }

  if (target.role === nextRole) {
    return c.json({ ok: true, role: nextRole });
  }

  if (target.role === "operator" && nextRole === "member") {
    const otherOps = await c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM members
       WHERE role = 'operator' AND status = 'active' AND id != ?`,
    )
      .bind(target.id)
      .first<{ cnt: number }>();
    if (Number(otherOps?.cnt ?? 0) < 1) {
      return c.json({ error: "Cannot remove the last active operator account." }, 409);
    }
  }

  const nowIso = new Date().toISOString();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE members
       SET role = ?, updated_at = ?
       WHERE id = ?
         AND (role != 'operator' OR ? = 'operator' OR (SELECT COUNT(*) FROM members WHERE role = 'operator' AND status = 'active' AND id != ?) >= 1)`,
    ).bind(nextRole, nowIso, target.id, nextRole, target.id),
  ]);

  if ((results[0]?.meta?.changes ?? 0) === 0) {
    return c.json({ error: "Member role could not be updated. Please refresh and try again." }, 409);
  }

  await logAudit(
    c.env.DB,
    operator.id,
    "member_role_updated",
    target.id,
    { from: target.role, to: nextRole, note },
    nowIso,
  );

  return c.json({ ok: true, role: nextRole });
}

async function handleBankAction(c: AppContext) {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId") ?? "";
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = bankActionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Choose a valid bank action.") },
      400,
    );
  }

  const target = await c.env.DB.prepare(
    `SELECT id, bank_code, bank_name, account_number, account_name, bank_verified
     FROM members WHERE id = ?`,
  )
    .bind(memberId)
    .first<{
      id: string;
      bank_code: string | null;
      bank_name: string | null;
      account_number: string | null;
      account_name: string | null;
      bank_verified: number;
    }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const reason = (parsed.data.reason || parsed.data.note || "").trim();
  const nowIso = new Date().toISOString();

  if (parsed.data.action === "verify") {
    if (!target.bank_code || !target.bank_name || !target.account_number || !target.account_name) {
      return c.json({ error: "Save bank account details before marking this account verified." }, 400);
    }

    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE members SET bank_verified = 1, updated_at = ? WHERE id = ?`).bind(
        nowIso,
        target.id,
      ),
      buildAuditStmt(
        c.env.DB,
        operator.id,
        "member_profile_updated",
        target.id,
        {
          field: "bank_verified",
          from: Number(target.bank_verified ?? 0),
          to: 1,
          bankName: target.bank_name,
          accountLast4: maskAccountLast4(target.account_number),
          note: reason,
        },
        nowIso,
      ),
    ]);

    return c.json({ ok: true, action: "verify", bankVerified: 1 });
  }

  if (parsed.data.action === "unverify") {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE members SET bank_verified = 0, updated_at = ? WHERE id = ?`).bind(
        nowIso,
        target.id,
      ),
      buildAuditStmt(
        c.env.DB,
        operator.id,
        "member_profile_updated",
        target.id,
        {
          field: "bank_verified",
          from: Number(target.bank_verified ?? 0),
          to: 0,
          bankName: target.bank_name,
          accountLast4: maskAccountLast4(target.account_number),
          note: reason,
        },
        nowIso,
      ),
    ]);

    return c.json({ ok: true, action: "unverify", bankVerified: 0 });
  }

  // Full reset: clears current bank link while preserving member_bank_history for referral auditing.
  if (reason.length < 3) {
    return c.json(
      { error: "Please provide a brief reason for resetting bank details (at least 3 characters)." },
      400,
    );
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE members
       SET bank_code = NULL,
           bank_name = NULL,
           account_number = NULL,
           account_name = NULL,
           bank_verified = 0,
           updated_at = ?
       WHERE id = ?`,
    ).bind(nowIso, target.id),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_bank_reset",
      target.id,
      {
        previousBankName: target.bank_name,
        previousBankCode: target.bank_code,
        previousAccountLast4: maskAccountLast4(target.account_number),
        previousVerified: Number(target.bank_verified ?? 0) === 1,
        reason,
      },
      nowIso,
    ),
  ]);

  return c.json({ ok: true, action: "reset", bankVerified: 0 });
}

async function handleBankReset(c: AppContext) {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId") ?? "";
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = bankResetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: formatValidationError(
          parsed.error.issues,
          "Please provide a brief reason for resetting bank details.",
        ),
      },
      400,
    );
  }

  const reason = (parsed.data.reason || parsed.data.note || "").trim();
  if (reason.length < 3) {
    return c.json(
      { error: "Please provide a brief reason for resetting bank details (at least 3 characters)." },
      400,
    );
  }

  const target = await c.env.DB.prepare(
    `SELECT id, bank_code, bank_name, account_number, bank_verified FROM members WHERE id = ?`,
  )
    .bind(memberId)
    .first<{
      id: string;
      bank_code: string | null;
      bank_name: string | null;
      account_number: string | null;
      bank_verified: number;
    }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const nowIso = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE members
       SET bank_code = NULL,
           bank_name = NULL,
           account_number = NULL,
           account_name = NULL,
           bank_verified = 0,
           updated_at = ?
       WHERE id = ?`,
    ).bind(nowIso, target.id),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_bank_reset",
      target.id,
      {
        previousBankName: target.bank_name,
        previousBankCode: target.bank_code,
        previousAccountLast4: maskAccountLast4(target.account_number),
        previousVerified: Number(target.bank_verified ?? 0) === 1,
        reason,
      },
      nowIso,
    ),
  ]);

  return c.json({ ok: true, bankVerified: 0 });
}

async function handleProfileUpdate(c: AppContext) {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId") ?? "";
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please check the profile details and try again.") },
      400,
    );
  }

  const target = await c.env.DB.prepare(
    `SELECT id, tier, city_state, state_of_residence, directory_listed,
            physical_card_status, physical_card_address
     FROM members WHERE id = ?`,
  )
    .bind(memberId)
    .first<{
      id: string;
      tier: string;
      city_state: string;
      state_of_residence: string | null;
      directory_listed: number;
      physical_card_status: string;
      physical_card_address: string | null;
    }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const updates: string[] = [];
  const params: (string | number | null)[] = [];
  const changed: Record<string, { from: unknown; to: unknown }> = {};

  if (parsed.data.cityState !== undefined) {
    updates.push("city_state = ?");
    params.push(parsed.data.cityState);
    changed.cityState = { from: target.city_state, to: parsed.data.cityState };
  }

  if (parsed.data.stateOfResidence !== undefined) {
    updates.push("state_of_residence = ?");
    params.push(parsed.data.stateOfResidence);
    changed.stateOfResidence = { from: target.state_of_residence, to: parsed.data.stateOfResidence };
  }

  if (parsed.data.directoryListed !== undefined) {
    const val = parsed.data.directoryListed ? 1 : 0;
    updates.push("directory_listed = ?");
    params.push(val);
    changed.directoryListed = { from: Number(target.directory_listed ?? 0), to: val };
  }

  if (parsed.data.physicalCardStatus !== undefined) {
    if (target.tier !== "elder" && parsed.data.physicalCardStatus !== "not_applicable") {
      return c.json({ error: "Physical card status only applies to Elder members." }, 400);
    }
    updates.push("physical_card_status = ?");
    params.push(parsed.data.physicalCardStatus);
    changed.physicalCardStatus = {
      from: target.physical_card_status,
      to: parsed.data.physicalCardStatus,
    };
  }

  if (parsed.data.physicalCardAddress !== undefined) {
    updates.push("physical_card_address = ?");
    params.push(parsed.data.physicalCardAddress);
    changed.physicalCardAddress = {
      from: target.physical_card_address,
      to: parsed.data.physicalCardAddress,
    };
  }

  if (updates.length === 0) {
    return c.json({ error: "No profile changes were provided." }, 400);
  }

  const nowIso = new Date().toISOString();
  updates.push("updated_at = ?");
  params.push(nowIso, target.id);

  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE members SET ${updates.join(", ")} WHERE id = ?`).bind(...params),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_profile_updated",
      target.id,
      { changed, note: parsed.data.note || "" },
      nowIso,
    ),
  ]);

  return c.json({ ok: true, changed });
}

// Status & Role (support both PATCH and POST for caller convenience)
operatorUserActionsRoutes.patch("/:memberId/status", handleStatusUpdate);
operatorUserActionsRoutes.post("/:memberId/status", handleStatusUpdate);
operatorUserActionsRoutes.patch("/:memberId/role", handleRoleUpdate);
operatorUserActionsRoutes.post("/:memberId/role", handleRoleUpdate);

// Bank verification override & full reset
operatorUserActionsRoutes.patch("/:memberId/bank", handleBankAction);
operatorUserActionsRoutes.post("/:memberId/bank-reset", handleBankReset);

// Safe profile updates (city/state, directory listing, Elder physical card fields)
operatorUserActionsRoutes.patch("/:memberId/profile", handleProfileUpdate);
operatorUserActionsRoutes.post("/:memberId/profile", handleProfileUpdate);

// Force sign-out all active sessions for a member
operatorUserActionsRoutes.post("/:memberId/sessions/revoke", async (c) => {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId");

  if (memberId === operator.id) {
    return c.json({ error: "Use Sign Out to end your own active session." }, 400);
  }

  const target = await c.env.DB.prepare(`SELECT id FROM members WHERE id = ?`)
    .bind(memberId)
    .first<{ id: string }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const nowIso = new Date().toISOString();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM sessions WHERE member_id = ?`).bind(target.id),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_sessions_revoked",
      target.id,
      { reason: "Operator revoked active sessions" },
      nowIso,
    ),
  ]);

  const revokedCount = Number(results[0]?.meta?.changes ?? 0);
  return c.json({ ok: true, revokedCount });
});

// Operator member notes
operatorUserActionsRoutes.post("/:memberId/notes", async (c) => {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId");
  const body = await safeJsonBody(c);
  if (!body) return c.json({ error: "Invalid request payload." }, 400);

  const parsed = noteCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: formatValidationError(parsed.error.issues, "Please enter a valid note.") },
      400,
    );
  }

  const target = await c.env.DB.prepare(`SELECT id FROM members WHERE id = ?`)
    .bind(memberId)
    .first<{ id: string }>();

  if (!target) {
    return c.json({ error: "Member not found." }, 404);
  }

  const noteId = `note-${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const { note, category } = parsed.data;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO operator_member_notes (id, member_id, operator_id, category, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(noteId, target.id, operator.id, category, note, nowIso),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_note_added",
      target.id,
      { noteId, category, preview: note.slice(0, 120) },
      nowIso,
    ),
  ]);

  return c.json(
    {
      ok: true,
      note: {
        id: noteId,
        member_id: target.id,
        operator_id: operator.id,
        operator_name: operator.full_name,
        category,
        note,
        created_at: nowIso,
      },
    },
    201,
  );
});

operatorUserActionsRoutes.delete("/:memberId/notes/:noteId", async (c) => {
  const operator = c.get("member")!;
  const memberId = c.req.param("memberId");
  const noteId = c.req.param("noteId");

  const existing = await c.env.DB.prepare(
    `SELECT id, member_id, category FROM operator_member_notes WHERE id = ? AND member_id = ?`,
  )
    .bind(noteId, memberId)
    .first<{ id: string; member_id: string; category: string }>();

  if (!existing) {
    return c.json({ error: "Note not found." }, 404);
  }

  const nowIso = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM operator_member_notes WHERE id = ? AND member_id = ?`).bind(
      noteId,
      memberId,
    ),
    buildAuditStmt(
      c.env.DB,
      operator.id,
      "member_note_deleted",
      memberId,
      { noteId, category: existing.category },
      nowIso,
    ),
  ]);

  return c.json({ ok: true, deletedId: noteId });
});
