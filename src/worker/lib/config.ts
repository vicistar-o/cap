import { z } from "zod";
import {
  sanitizeMetaDomainVerification,
  sanitizeMetaPixelId,
  type MetaTrackingPublicConfig,
} from "../../shared/meta";
import type { ContributionActionType, CreditStoreItemType, TierId } from "../../shared/tiers";
import type {
  ContributionActionConfigEditable,
  CreditStoreConfigEditable,
  SystemConfigBundle,
  TierConfigEditable,
} from "../../shared/types";

interface SystemConfigRow {
  elder_max_slots: number;
  min_payout_ngn: number;
  manual_review_threshold_ngn: number;
  activity_bonus_window_days: number;
  activity_bonus_min_contributions: number;
  weekly_draw_min_contributions: number;
  weekly_draw_prize_1_ngn: number;
  weekly_draw_prize_2_ngn: number;
  weekly_draw_prize_3_ngn: number;
  monthly_grand_prize_ngn: number;
  growth_lock_days: number;
  growth_lock_bonus_rate: number;
  min_growth_lock_ngn: number;
  capital_refund_days: number;
  capital_refund_fee_ngn: number;
  activation_text_enabled: number;
  activation_compact_text_enabled: number;
  activation_audio_enabled: number;
  activation_audio_url: string;
  activation_anchor_price_ngn?: number;
  meta_pixel_enabled?: number;
  meta_pixel_id?: string;
  meta_domain_verification?: string;
  meta_iab_breakout_enabled?: number;
  meta_capi_enabled?: number;
  meta_capi_access_token?: string;
  meta_test_event_code?: string;
  updated_at: string;
}

interface TierDbRow {
  id: TierId;
  name: string;
  tagline: string;
  credential: string;
  stake_ngn: number;
  referral_instant_cash_ngn: number;
  referral_activity_credits_ngn: number;
  recovery_referrals: number;
  daily_slots: number;
  draw_weight: number;
  draw_label: string;
  growth_lock_min_referrals: number;
  growth_lock_label: string;
  team_drip_credits_ngn: number;
  max_slots: number | null;
  stake_flow_draw_pct: number;
  stake_flow_reserve_pct: number;
  stake_flow_ops_pct: number;
}

interface ContribDbRow {
  id: ContributionActionType;
  label: string;
  description: string;
  credits_ngn: number;
}

interface StoreDbRow {
  id: CreditStoreItemType;
  name: string;
  description: string;
  effect_label: string;
  cost_credits_ngn: number;
}

/** Strictly load all money rules, tier economics, daily rewards & credit store costs from D1 */
export async function getSystemConfig(db: D1Database): Promise<SystemConfigBundle> {
  const [sysRow, tierRes, contribRes, storeRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM system_config WHERE id = 'default'`)
      .first<SystemConfigRow>(),
    db
      .prepare(`SELECT * FROM tier_configs ORDER BY sort_order ASC`)
      .all<TierDbRow>(),
    db
      .prepare(`SELECT * FROM contribution_action_configs ORDER BY sort_order ASC`)
      .all<ContribDbRow>(),
    db
      .prepare(`SELECT * FROM credit_store_configs ORDER BY sort_order ASC`)
      .all<StoreDbRow>(),
  ]);

  if (!sysRow) {
    throw new Error("System configuration is missing in database (run migration 0005_system_config.sql).");
  }

  const tiers = {} as Record<TierId, TierConfigEditable>;
  for (const r of tierRes.results ?? []) {
    const rawInstant = Number(r.referral_instant_cash_ngn ?? 0);
    const rawActivity = Number(r.referral_activity_credits_ngn ?? 0);
    const rawDrawPct = Number(r.stake_flow_draw_pct ?? 0);
    const rawReservePct = Number(r.stake_flow_reserve_pct ?? 80);
    const rawOpsPct = Number(r.stake_flow_ops_pct ?? 20);
    const cleanDrawLabel = /draw|rotat/i.test(r.draw_label || "")
      ? r.id === "elder"
        ? "Elder seat (direct cash payouts)"
        : "Direct cash payouts"
      : r.draw_label || "Direct cash payouts";

    tiers[r.id] = {
      id: r.id,
      name: r.name,
      tagline: r.tagline,
      credential: r.credential,
      stakeNgn: Number(r.stake_ngn),
      referralInstantCashNgn: rawInstant + rawActivity,
      referralActivityCreditsNgn: 0,
      recoveryReferrals: Number(r.recovery_referrals),
      dailySlots: Number(r.daily_slots),
      drawWeight: Number(r.draw_weight),
      drawLabel: cleanDrawLabel,
      growthLockMinReferrals: Number(r.growth_lock_min_referrals),
      growthLockLabel: r.growth_lock_label,
      teamDripCreditsNgn: Number(r.team_drip_credits_ngn),
      maxSlots: r.max_slots === null || r.max_slots === undefined ? null : Number(r.max_slots),
      stakeFlowDrawPct: 0,
      stakeFlowReservePct: rawReservePct + rawDrawPct,
      stakeFlowOpsPct: rawOpsPct,
    };
  }

  if (!tiers.starter || !tiers.agent || !tiers.elder) {
    throw new Error("Tier configuration rows are incomplete in database.");
  }

  const contributionActions = {} as Record<ContributionActionType, ContributionActionConfigEditable>;
  for (const c of contribRes.results ?? []) {
    contributionActions[c.id] = {
      id: c.id,
      label: c.label,
      description: c.description,
      creditsNgn: Number(c.credits_ngn),
    };
  }
  if (!contributionActions.checkin || !contributionActions.share || !contributionActions.refer_action) {
    throw new Error("Contribution action config rows are incomplete in database.");
  }

  const creditStore = {} as Record<CreditStoreItemType, CreditStoreConfigEditable>;
  for (const s of storeRes.results ?? []) {
    if (s.id === "slot_boost" || s.id === "directory_boost") {
      creditStore[s.id] = {
        id: s.id,
        name: s.name,
        description: s.description,
        effectLabel: s.effect_label,
        costCreditsNgn: Number(s.cost_credits_ngn),
      };
    }
  }
  if (!creditStore.slot_boost || !creditStore.directory_boost) {
    throw new Error("Credit store config rows are incomplete in database.");
  }

  return {
    rules: {
      elderMaxSlots: Number(sysRow.elder_max_slots),
      minPayoutNgn: Number(sysRow.min_payout_ngn),
      manualReviewThresholdNgn: Number(sysRow.manual_review_threshold_ngn),
      activityBonusWindowDays: Number(sysRow.activity_bonus_window_days),
      activityBonusMinContributions: Number(sysRow.activity_bonus_min_contributions),
      weeklyDrawMinContributions: Number(sysRow.weekly_draw_min_contributions),
      weeklyDrawPrizesNgn: [0, 0, 0],
      monthlyGrandPrizeNgn: 0,
      growthLockDays: Number(sysRow.growth_lock_days),
      growthLockBonusRate: Number(sysRow.growth_lock_bonus_rate),
      minGrowthLockNgn: Number(sysRow.min_growth_lock_ngn),
      capitalRefundDays: Number(sysRow.capital_refund_days),
      capitalRefundFeeNgn: Number(sysRow.capital_refund_fee_ngn),
    },
    tiers,
    contributionActions,
    creditStore,
    activationFlow: {
      textEnabled: Boolean(sysRow.activation_text_enabled ?? 1),
      compactTextEnabled: Boolean(sysRow.activation_compact_text_enabled ?? 1),
      audioEnabled: Boolean(sysRow.activation_audio_enabled ?? 0),
      audioUrl: sysRow.activation_audio_url || "/audio/final-cta.ogg",
      anchorPriceNgn: Number(sysRow.activation_anchor_price_ngn ?? 15000),
    },
    metaTracking: {
      pixelEnabled: Boolean(sysRow.meta_pixel_enabled ?? 1),
      pixelId: sanitizeMetaPixelId(sysRow.meta_pixel_id),
      domainVerification: sanitizeMetaDomainVerification(sysRow.meta_domain_verification),
      iabBreakoutEnabled: Boolean(sysRow.meta_iab_breakout_enabled ?? 1),
      capiEnabled: Boolean(sysRow.meta_capi_enabled ?? 0),
    },
    updatedAt: sysRow.updated_at,
  };
}

export interface MetaTrackingServerConfig extends MetaTrackingPublicConfig {
  accessToken: string;
  tokenSource: "env" | "db" | "none";
  testEventCode: string;
}

/** Load full Meta Ads tracking settings including secret CAPI token (Worker-only — never expose publicly) */
export async function getMetaTrackingServerConfig(
  db: D1Database,
  env: Env,
): Promise<MetaTrackingServerConfig> {
  const row = await db
    .prepare(
      `SELECT meta_pixel_enabled, meta_pixel_id, meta_domain_verification,
              meta_iab_breakout_enabled, meta_capi_enabled, meta_capi_access_token, meta_test_event_code
       FROM system_config WHERE id = 'default'`,
    )
    .first<{
      meta_pixel_enabled?: number;
      meta_pixel_id?: string;
      meta_domain_verification?: string;
      meta_iab_breakout_enabled?: number;
      meta_capi_enabled?: number;
      meta_capi_access_token?: string;
      meta_test_event_code?: string;
    }>();

  const envToken = (env as { META_CAPI_ACCESS_TOKEN?: string }).META_CAPI_ACCESS_TOKEN?.trim() || "";
  const dbToken = (row?.meta_capi_access_token || "").trim();
  const accessToken = envToken || dbToken;
  const tokenSource: "env" | "db" | "none" = envToken ? "env" : dbToken ? "db" : "none";

  return {
    pixelEnabled: Boolean(row?.meta_pixel_enabled ?? 1),
    pixelId: sanitizeMetaPixelId(row?.meta_pixel_id),
    domainVerification: sanitizeMetaDomainVerification(row?.meta_domain_verification),
    iabBreakoutEnabled: Boolean(row?.meta_iab_breakout_enabled ?? 1),
    capiEnabled: Boolean(row?.meta_capi_enabled ?? 0),
    accessToken,
    tokenSource,
    testEventCode: (row?.meta_test_event_code || "").trim(),
  };
}

const tierEditableSchema = z
  .object({
    id: z.enum(["starter", "agent", "elder"]),
    name: z.string().trim().min(2).max(40),
    tagline: z.string().trim().min(2).max(160),
    credential: z.string().trim().min(2).max(80),
    stakeNgn: z.number().int().min(100).max(50_000_000),
    referralInstantCashNgn: z.number().int().min(0).max(50_000_000),
    referralActivityCreditsNgn: z.number().int().min(0).max(50_000_000).optional().default(0),
    recoveryReferrals: z.number().int().min(1).max(100),
    dailySlots: z.number().int().min(1).max(50),
    drawWeight: z.number().int().min(1).max(20).optional().default(1),
    drawLabel: z.string().trim().min(2).max(60).optional().default("Direct cash payouts"),
    growthLockMinReferrals: z.number().int().min(0).max(100),
    growthLockLabel: z.string().trim().min(2).max(60),
    teamDripCreditsNgn: z.number().int().min(0).max(1_000_000),
    maxSlots: z.number().int().min(1).max(1_000_000).nullable(),
    stakeFlowDrawPct: z.number().int().min(0).max(100).optional().default(0),
    stakeFlowReservePct: z.number().int().min(0).max(100),
    stakeFlowOpsPct: z.number().int().min(0).max(100),
  })
  .refine(
    (t) => (t.stakeFlowDrawPct ?? 0) + t.stakeFlowReservePct + t.stakeFlowOpsPct === 100,
    { message: "Stake flow split percentages (Reserve + Ops) must add up to exactly 100%." },
  );

const contribEditableSchema = z.object({
  id: z.enum(["checkin", "share", "refer_action"]),
  label: z.string().trim().min(2).max(60),
  description: z.string().trim().min(2).max(160),
  creditsNgn: z.number().int().min(0).max(1_000_000),
});

const storeEditableSchema = z.object({
  id: z.enum(["slot_boost", "directory_boost"]),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().min(2).max(180),
  effectLabel: z.string().trim().min(2).max(60),
  costCreditsNgn: z.number().int().min(0).max(1_000_000),
});

export const updateSystemConfigSchema = z.object({
  rules: z.object({
    elderMaxSlots: z.number().int().min(1).max(1_000_000),
    minPayoutNgn: z.number().int().min(0).max(50_000_000),
    manualReviewThresholdNgn: z.number().int().min(0).max(50_000_000),
    activityBonusWindowDays: z.number().int().min(1).max(90).optional(),
    activityBonusMinContributions: z.number().int().min(1).max(100).optional(),
    weeklyDrawMinContributions: z.number().int().min(1).max(100).optional(),
    weeklyDrawPrizesNgn: z
      .tuple([
        z.number().int().min(0).max(50_000_000),
        z.number().int().min(0).max(50_000_000),
        z.number().int().min(0).max(50_000_000),
      ])
      .optional(),
    monthlyGrandPrizeNgn: z.number().int().min(0).max(50_000_000).optional(),
    growthLockDays: z.number().int().min(1).max(365),
    growthLockBonusRate: z.number().min(0).max(1),
    minGrowthLockNgn: z.number().int().min(0).max(50_000_000),
    capitalRefundDays: z.number().int().min(0).max(730),
    capitalRefundFeeNgn: z.number().int().min(0).max(50_000_000),
  }),
  tiers: z.object({
    starter: tierEditableSchema,
    agent: tierEditableSchema,
    elder: tierEditableSchema,
  }),
  contributionActions: z.object({
    checkin: contribEditableSchema,
    share: contribEditableSchema,
    refer_action: contribEditableSchema,
  }),
  creditStore: z.object({
    slot_boost: storeEditableSchema,
    directory_boost: storeEditableSchema,
  }),
  activationFlow: z
    .object({
      textEnabled: z.boolean(),
      compactTextEnabled: z.boolean(),
      audioEnabled: z.boolean(),
      audioUrl: z.string().trim().min(1).max(300),
      anchorPriceNgn: z.number().int().min(0).max(50_000_000).optional(),
    })
    .optional(),
  metaTracking: z
    .object({
      pixelEnabled: z.boolean(),
      pixelId: z
        .string()
        .trim()
        .max(32)
        .transform((v) => v.replace(/\s+/g, ""))
        .refine((v) => v === "" || /^\d{5,24}$/.test(v), "Meta Pixel ID must be 5 to 24 digits."),
      domainVerification: z.string().trim().max(240),
      iabBreakoutEnabled: z.boolean(),
      capiEnabled: z.boolean(),
      capiAccessToken: z.string().trim().max(512).optional(),
      clearCapiAccessToken: z.boolean().optional(),
      testEventCode: z.string().trim().max(64).optional().default(""),
    })
    .optional(),
});

export type UpdateSystemConfigInput = z.infer<typeof updateSystemConfigSchema>;

/** Atomically save all money rules, tier economics, rewards & store costs + audit log entry */
export async function updateSystemConfig(
  db: D1Database,
  input: UpdateSystemConfigInput,
  operatorId: string,
): Promise<SystemConfigBundle> {
  const nowIso = new Date().toISOString();
  const r = input.rules;
  const af = input.activationFlow;
  const mt = input.metaTracking;
  const cleanedDomainVerification = mt ? sanitizeMetaDomainVerification(mt.domainVerification) : null;
  const cleanedPixelId = mt ? sanitizeMetaPixelId(mt.pixelId) : null;
  const shouldUpdateToken = Boolean(mt && (mt.clearCapiAccessToken || (mt.capiAccessToken && mt.capiAccessToken.trim().length > 0)));
  const nextTokenValue = mt?.clearCapiAccessToken ? "" : mt?.capiAccessToken?.trim() ?? "";

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE system_config SET
           elder_max_slots = ?,
           min_payout_ngn = ?,
           manual_review_threshold_ngn = ?,
           activity_bonus_window_days = ?,
           activity_bonus_min_contributions = ?,
           weekly_draw_min_contributions = ?,
           weekly_draw_prize_1_ngn = ?,
           weekly_draw_prize_2_ngn = ?,
           weekly_draw_prize_3_ngn = ?,
           monthly_grand_prize_ngn = ?,
           growth_lock_days = ?,
           growth_lock_bonus_rate = ?,
           min_growth_lock_ngn = ?,
           capital_refund_days = ?,
           capital_refund_fee_ngn = ?,
           activation_text_enabled = COALESCE(?, activation_text_enabled),
           activation_compact_text_enabled = COALESCE(?, activation_compact_text_enabled),
           activation_audio_enabled = COALESCE(?, activation_audio_enabled),
           activation_audio_url = COALESCE(?, activation_audio_url),
           activation_anchor_price_ngn = COALESCE(?, activation_anchor_price_ngn),
           meta_pixel_enabled = COALESCE(?, meta_pixel_enabled),
           meta_pixel_id = COALESCE(?, meta_pixel_id),
           meta_domain_verification = COALESCE(?, meta_domain_verification),
           meta_iab_breakout_enabled = COALESCE(?, meta_iab_breakout_enabled),
           meta_capi_enabled = COALESCE(?, meta_capi_enabled),
           meta_capi_access_token = CASE WHEN ? = 1 THEN ? ELSE meta_capi_access_token END,
           meta_test_event_code = COALESCE(?, meta_test_event_code),
           updated_at = ?,
           updated_by = ?
         WHERE id = 'default'`,
      )
      .bind(
        r.elderMaxSlots,
        r.minPayoutNgn,
        r.manualReviewThresholdNgn,
        r.activityBonusWindowDays ?? 7,
        r.activityBonusMinContributions ?? 3,
        r.weeklyDrawMinContributions ?? 3,
        r.weeklyDrawPrizesNgn?.[0] ?? 0,
        r.weeklyDrawPrizesNgn?.[1] ?? 0,
        r.weeklyDrawPrizesNgn?.[2] ?? 0,
        r.monthlyGrandPrizeNgn ?? 0,
        r.growthLockDays,
        r.growthLockBonusRate,
        r.minGrowthLockNgn,
        r.capitalRefundDays,
        r.capitalRefundFeeNgn,
        af ? (af.textEnabled ? 1 : 0) : null,
        af ? (af.compactTextEnabled ? 1 : 0) : null,
        af ? (af.audioEnabled ? 1 : 0) : null,
        af ? af.audioUrl : null,
        af && af.anchorPriceNgn !== undefined ? af.anchorPriceNgn : null,
        mt ? (mt.pixelEnabled ? 1 : 0) : null,
        mt ? cleanedPixelId : null,
        mt ? cleanedDomainVerification : null,
        mt ? (mt.iabBreakoutEnabled ? 1 : 0) : null,
        mt ? (mt.capiEnabled ? 1 : 0) : null,
        shouldUpdateToken ? 1 : 0,
        nextTokenValue,
        mt ? mt.testEventCode.trim() : null,
        nowIso,
        operatorId,
      ),
  ];

  for (const tierId of ["starter", "agent", "elder"] as const) {
    const t = input.tiers[tierId];
    stmts.push(
      db
        .prepare(
          `UPDATE tier_configs SET
             name = ?, tagline = ?, credential = ?,
             stake_ngn = ?, referral_instant_cash_ngn = ?, referral_activity_credits_ngn = ?,
             recovery_referrals = ?, daily_slots = ?, draw_weight = ?, draw_label = ?,
             growth_lock_min_referrals = ?, growth_lock_label = ?, team_drip_credits_ngn = ?,
             max_slots = ?, stake_flow_draw_pct = ?, stake_flow_reserve_pct = ?, stake_flow_ops_pct = ?,
             updated_at = ?
           WHERE id = ?`,
        )
        .bind(
          t.name,
          t.tagline,
          t.credential,
          t.stakeNgn,
          t.referralInstantCashNgn + (t.referralActivityCreditsNgn ?? 0),
          0,
          t.recoveryReferrals,
          t.dailySlots,
          t.drawWeight ?? 1,
          t.drawLabel ?? "Direct cash payouts",
          t.growthLockMinReferrals,
          t.growthLockLabel,
          t.teamDripCreditsNgn,
          tierId === "elder" ? r.elderMaxSlots : t.maxSlots,
          0,
          t.stakeFlowReservePct + (t.stakeFlowDrawPct ?? 0),
          t.stakeFlowOpsPct,
          nowIso,
          tierId,
        ),
    );
  }

  for (const actionId of ["checkin", "share", "refer_action"] as const) {
    const a = input.contributionActions[actionId];
    stmts.push(
      db
        .prepare(
          `UPDATE contribution_action_configs SET label = ?, description = ?, credits_ngn = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(a.label, a.description, a.creditsNgn, nowIso, actionId),
    );
  }

  for (const storeId of ["slot_boost", "directory_boost"] as const) {
    const s = input.creditStore[storeId];
    stmts.push(
      db
        .prepare(
          `UPDATE credit_store_configs SET name = ?, description = ?, effect_label = ?, cost_credits_ngn = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(s.name, s.description, s.effectLabel, s.costCreditsNgn, nowIso, storeId),
    );
  }

  stmts.push(
    db
      .prepare(
        `INSERT INTO operator_audit_log (id, operator_id, action, target_id, details_json, created_at)
         VALUES (?, ?, 'system_config_updated', 'default', ?, ?)`,
      )
      .bind(
        `aud-${crypto.randomUUID()}`,
        operatorId,
        JSON.stringify({
          starterStake: input.tiers.starter.stakeNgn,
          starterAnchorPrice: af?.anchorPriceNgn,
          agentStake: input.tiers.agent.stakeNgn,
          elderStake: input.tiers.elder.stakeNgn,
          minPayout: r.minPayoutNgn,
          elderMaxSlots: r.elderMaxSlots,
        }),
        nowIso,
      ),
  );

  await db.batch(stmts);
  return getSystemConfig(db);
}
