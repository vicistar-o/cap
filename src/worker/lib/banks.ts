import { cleanBankName, NIGERIAN_BANKS_FALLBACK, sortNigerianBanks, type NigerianBank } from "../../shared/banks";
import { logError, logInfo } from "./env";
import { KorapayClient } from "./korapay";

/**
 * Sync the live Korapay Nigerian bank directory into D1 `nigerian_banks`.
 * Called by daily cron, operator sync, or once automatically if the table is empty.
 */
export async function syncNigerianBanksToDb(
  db: D1Database,
  env: Env,
): Promise<{ count: number; source: "korapay" | "fallback" }> {
  const korapay = new KorapayClient(env);
  let banks: NigerianBank[] = [];
  let source: "korapay" | "fallback" = "korapay";

  try {
    banks = await korapay.fetchLiveNigerianBanks();
  } catch (err) {
    logError("sync_nigerian_banks_korapay_failed", err);
  }

  if (banks.length === 0) {
    // Only seed fallback if DB currently has no rows (never overwrite a live 290-bank table with fallback)
    const existing = await db.prepare(`SELECT COUNT(*) AS cnt FROM nigerian_banks`).first<{ cnt: number }>();
    if (Number(existing?.cnt ?? 0) > 0) {
      return { count: Number(existing?.cnt ?? 0), source: "korapay" };
    }
    banks = NIGERIAN_BANKS_FALLBACK;
    source = "fallback";
  }

  const nowIso = new Date().toISOString();
  const deduped = new Map<string, NigerianBank>();
  for (const b of banks) {
    const code = String(b.code || "").trim();
    const name = cleanBankName(b.name);
    if (code && name && !deduped.has(code)) {
      deduped.set(code, { code, name, slug: String(b.slug || code).trim() });
    }
  }
  const uniqueBanks = sortNigerianBanks(Array.from(deduped.values()));

  // D1 batch in chunks of 50 statements
  const CHUNK_SIZE = 50;
  for (let i = 0; i < uniqueBanks.length; i += CHUNK_SIZE) {
    const chunk = uniqueBanks.slice(i, i + CHUNK_SIZE);
    await db.batch(
      chunk.map((b) =>
        db
          .prepare(
            `INSERT INTO nigerian_banks (code, name, slug, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(code) DO UPDATE SET
               name = excluded.name,
               slug = excluded.slug,
               updated_at = excluded.updated_at`,
          )
          .bind(b.code, b.name, b.slug || b.code, nowIso),
      ),
    );
  }

  logInfo("nigerian_banks_synced_to_db", { count: uniqueBanks.length, source });
  return { count: uniqueBanks.length, source };
}

/**
 * Primary read path for all members: reads the full bank list straight from D1 (~0.2ms, zero external network calls).
 * If the table is empty (brand-new DB), seeds once automatically from Korapay (or fallback if offline).
 */
export async function getNigerianBanksFromDb(db: D1Database, env: Env): Promise<NigerianBank[]> {
  const res = await db
    .prepare(`SELECT code, name, slug FROM nigerian_banks ORDER BY LOWER(TRIM(name)) ASC, code ASC`)
    .all<NigerianBank>();
  const rows = res.results ?? [];
  if (rows.length > 0) {
    return sortNigerianBanks(rows);
  }

  await syncNigerianBanksToDb(db, env);
  const seeded = await db
    .prepare(`SELECT code, name, slug FROM nigerian_banks ORDER BY LOWER(TRIM(name)) ASC, code ASC`)
    .all<NigerianBank>();
  return seeded.results && seeded.results.length > 0 ? sortNigerianBanks(seeded.results) : NIGERIAN_BANKS_FALLBACK;
}

/** Fast 1-row primary-key lookup of a bank name by code straight from D1 */
export async function getNigerianBankNameByCode(db: D1Database, code: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT name FROM nigerian_banks WHERE code = ?`)
    .bind(code)
    .first<{ name: string }>();
  if (row?.name) return cleanBankName(row.name);
  return NIGERIAN_BANKS_FALLBACK.find((b) => b.code === code)?.name ?? null;
}
