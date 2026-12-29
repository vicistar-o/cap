import {
  FUNNEL_STEPS,
  HIGH_FRICTION_EVENT_NAMES,
  formatTelemetryEventLabel,
  getFunnelStepDepth,
  getFunnelStepLabel,
  getFunnelStepShortLabel,
  type ActivationInquirySummary,
  type MemberFunnelStateRow,
  type MemberTelemetryDetailResponse,
  type TelemetryEventRow,
  type TelemetryFunnelBucket,
  type TelemetryInsightsResponse,
  type TelemetryRecentEventItem,
  type TelemetrySessionSummary,
  type TelemetryStepDwell,
} from "../../shared/telemetry";

function parseMetadataJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function pct(part: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function computeWindowCutoffIso(days: number | null | undefined): string | null {
  if (!days || !Number.isFinite(days) || days <= 0) return null;
  const clamped = Math.min(Math.max(1, Math.round(days)), 365);
  return new Date(Date.now() - clamped * 86_400_000).toISOString();
}

export async function getTelemetryInsights(
  db: D1Database,
  opts: { days?: number | null; recentLimit?: number } = {},
): Promise<TelemetryInsightsResponse> {
  const windowDays =
    opts.days && Number.isFinite(opts.days) && opts.days > 0
      ? Math.min(Math.max(1, Math.round(opts.days)), 365)
      : null;
  const recentLimit =
    opts.recentLimit && Number.isFinite(opts.recentLimit)
      ? Math.min(Math.max(10, Math.round(opts.recentLimit)), 100)
      : 40;
  const cutoffIso = computeWindowCutoffIso(windowDays);

  const stateWhere = cutoffIso ? "WHERE s.last_seen_at >= ?" : "";
  const stateParams = cutoffIso ? [cutoffIso] : [];
  const evtWhere = cutoffIso ? "WHERE e.created_at >= ?" : "";
  const evtParams = cutoffIso ? [cutoffIso] : [];
  const inqWhere = cutoffIso ? "WHERE i.created_at >= ?" : "";
  const inqParams = cutoffIso ? [cutoffIso] : [];

  const frictionPlaceholders = HIGH_FRICTION_EVENT_NAMES.map(() => "?").join(",");
  const frictionWhere = cutoffIso
    ? `WHERE e.created_at >= ? AND e.event_name IN (${frictionPlaceholders})`
    : `WHERE e.event_name IN (${frictionPlaceholders})`;
  const frictionParams = cutoffIso
    ? [cutoffIso, ...HIGH_FRICTION_EVENT_NAMES]
    : [...HIGH_FRICTION_EVENT_NAMES];

  const [
    totalsRow,
    stoppedRes,
    dwellRes,
    stepEventsRes,
    deviceRes,
    payoutRes,
    notifRes,
    topFrictionRes,
    recentEventsRes,
    recentFrictionRes,
    recentInquiriesRes,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT
           COUNT(*) AS tracked_members,
           SUM(CASE WHEN m.status = 'active' THEN 1 ELSE 0 END) AS active_converted_members,
           COALESCE(SUM(s.total_events), 0) AS total_events,
           COALESCE(SUM(s.total_sessions), 0) AS total_sessions,
           COALESCE(SUM(s.total_flow_opens), 0) AS total_flow_opens,
           COALESCE(SUM(s.total_back_navigations), 0) AS back_navigations,
           COALESCE(SUM(s.total_hardware_backs), 0) AS hardware_backs,
           COALESCE(SUM(s.total_exit_attempts), 0) AS exit_attempts,
           COALESCE(SUM(s.total_skips), 0) AS skips,
           COALESCE(SUM(s.total_inquiries_submitted), 0) AS inquiries_submitted,
           COALESCE(SUM(s.bank_verified), 0) AS bank_verified_members,
           COALESCE(SUM(s.bank_verify_attempts), 0) AS bank_verify_attempts,
           COALESCE(SUM(s.bank_verify_failures), 0) AS bank_verify_failures,
           SUM(CASE WHEN s.reader_opened_count > 0 THEN 1 ELSE 0 END) AS reader_opened_members,
           COALESCE(SUM(s.reader_completed), 0) AS reader_completed_members,
           COALESCE(SUM(s.reader_early_locked_taps), 0) AS reader_early_locked_taps,
           COALESCE(SUM(s.audio_play_count), 0) AS audio_play_count,
           COALESCE(SUM(s.audio_qualified), 0) AS audio_qualified_members,
           COALESCE(SUM(s.audio_error_count), 0) AS audio_error_count,
           COALESCE(SUM(s.audio_scrub_count), 0) AS audio_scrub_count,
           COALESCE(SUM(s.checkout_init_count), 0) AS checkout_init_count,
           COALESCE(SUM(s.checkout_open_count), 0) AS checkout_open_count,
           AVG(CASE WHEN s.total_time_in_flow_ms > 0 THEN s.total_time_in_flow_ms ELSE NULL END) AS avg_time_in_flow_ms
         FROM member_funnel_state s
         JOIN members m ON m.id = s.member_id
         ${stateWhere}`,
      )
      .bind(...stateParams)
      .first<Record<string, number | null>>(),
    db
      .prepare(
        `SELECT s.max_step_depth AS depth, COUNT(*) AS cnt
         FROM member_funnel_state s
         ${stateWhere}
         GROUP BY s.max_step_depth`,
      )
      .bind(...stateParams)
      .all<{ depth: number; cnt: number }>(),
    db
      .prepare(
        `SELECT e.from_step AS step_name, AVG(e.step_duration_ms) AS avg_ms
         FROM member_telemetry_events e
         ${cutoffIso ? "WHERE e.created_at >= ? AND" : "WHERE"}
           e.from_step IS NOT NULL AND e.step_duration_ms IS NOT NULL
           AND e.step_duration_ms > 0 AND e.step_duration_ms <= 1800000
         GROUP BY e.from_step`,
      )
      .bind(...evtParams)
      .all<{ step_name: string; avg_ms: number }>(),
    db
      .prepare(
        `SELECT e.step_name AS step_name, COUNT(*) AS cnt
         FROM member_telemetry_events e
         ${cutoffIso ? "WHERE e.created_at >= ? AND" : "WHERE"} e.step_name IS NOT NULL
         GROUP BY e.step_name`,
      )
      .bind(...evtParams)
      .all<{ step_name: string; cnt: number }>(),
    db
      .prepare(
        `SELECT COALESCE(s.device_class, 'unknown') AS key_name, COUNT(*) AS cnt
         FROM member_funnel_state s
         ${stateWhere}
         GROUP BY key_name
         ORDER BY cnt DESC`,
      )
      .bind(...stateParams)
      .all<{ key_name: string; cnt: number }>(),
    db
      .prepare(
        `SELECT COALESCE(s.payout_method, 'unset') AS key_name, COUNT(*) AS cnt
         FROM member_funnel_state s
         ${stateWhere}
         GROUP BY key_name
         ORDER BY cnt DESC`,
      )
      .bind(...stateParams)
      .all<{ key_name: string; cnt: number }>(),
    db
      .prepare(
        `SELECT COALESCE(s.notif_channel, 'unset') AS key_name, COUNT(*) AS cnt
         FROM member_funnel_state s
         ${stateWhere}
         GROUP BY key_name
         ORDER BY cnt DESC`,
      )
      .bind(...stateParams)
      .all<{ key_name: string; cnt: number }>(),
    db
      .prepare(
        `SELECT e.event_name, e.category, COUNT(*) AS cnt, COUNT(DISTINCT e.member_id) AS unique_members
         FROM member_telemetry_events e
         ${frictionWhere}
         GROUP BY e.event_name, e.category
         ORDER BY cnt DESC
         LIMIT 12`,
      )
      .bind(...frictionParams)
      .all<{ event_name: string; category: string; cnt: number; unique_members: number }>(),
    db
      .prepare(
        `SELECT e.id, e.member_id, m.full_name, m.member_code, m.status AS member_status,
                e.event_name, e.category, e.direction, e.step_name, e.from_step, e.to_step,
                e.step_duration_ms, e.device_class, e.created_at
         FROM member_telemetry_events e
         JOIN members m ON m.id = e.member_id
         ${evtWhere}
         ORDER BY e.created_at DESC, e.seq DESC
         LIMIT ?`,
      )
      .bind(...evtParams, recentLimit)
      .all<TelemetryRecentEventItem>(),
    db
      .prepare(
        `SELECT e.id, e.member_id, m.full_name, m.member_code, m.status AS member_status,
                e.event_name, e.category, e.direction, e.step_name, e.from_step, e.to_step,
                e.step_duration_ms, e.device_class, e.created_at
         FROM member_telemetry_events e
         JOIN members m ON m.id = e.member_id
         ${frictionWhere}
         ORDER BY e.created_at DESC, e.seq DESC
         LIMIT 25`,
      )
      .bind(...frictionParams)
      .all<TelemetryRecentEventItem>(),
    db
      .prepare(
        `SELECT i.id, i.member_id, m.full_name, m.member_code, i.question,
                i.has_voice_note, i.voice_duration_sec, i.voice_mime,
                i.contact_info, i.source, i.created_at
         FROM activation_inquiries i
         JOIN members m ON m.id = i.member_id
         ${inqWhere}
         ORDER BY i.created_at DESC
         LIMIT 25`,
      )
      .bind(...inqParams)
      .all<ActivationInquirySummary>(),
  ]);

  const trackedMembers = Number(totalsRow?.tracked_members ?? 0);
  const stoppedByDepth = new Map<number, number>();
  for (const row of stoppedRes.results ?? []) {
    stoppedByDepth.set(Number(row.depth ?? 0), Number(row.cnt ?? 0));
  }

  const avgDwellByStep = new Map<string, number>();
  for (const row of dwellRes.results ?? []) {
    if (row.step_name && Number.isFinite(Number(row.avg_ms))) {
      avgDwellByStep.set(row.step_name, Math.round(Number(row.avg_ms)));
    }
  }

  const eventCountByStep = new Map<string, number>();
  for (const row of stepEventsRes.results ?? []) {
    if (row.step_name) {
      eventCountByStep.set(row.step_name, Number(row.cnt ?? 0));
    }
  }

  // Compute cumulative reached counts from max_step_depth buckets
  const funnel: TelemetryFunnelBucket[] = FUNNEL_STEPS.map((step, index) => {
    const depth = getFunnelStepDepth(step);
    let reached = 0;
    for (const [d, cnt] of stoppedByDepth.entries()) {
      if (d >= depth) reached += cnt;
    }
    const stopped = stoppedByDepth.get(depth) ?? 0;
    let prevReached = trackedMembers;
    if (index > 0) {
      const prevDepth = getFunnelStepDepth(FUNNEL_STEPS[index - 1]);
      prevReached = 0;
      for (const [d, cnt] of stoppedByDepth.entries()) {
        if (d >= prevDepth) prevReached += cnt;
      }
    }
    const conversionFromPrevPct = index === 0 ? (trackedMembers > 0 ? 100 : 0) : pct(reached, prevReached);
    const dropoffPct =
      index === 0 || prevReached === 0 ? 0 : Math.max(0, Math.round((100 - conversionFromPrevPct) * 10) / 10);

    return {
      step,
      depth,
      label: getFunnelStepLabel(step),
      shortLabel: getFunnelStepShortLabel(step),
      reachedMembers: reached,
      stoppedMembers: stopped,
      conversionFromStartPct: pct(reached, trackedMembers),
      conversionFromPrevPct,
      dropoffPct,
      avgDwellMs: avgDwellByStep.get(step) ?? null,
      eventCount: eventCountByStep.get(step) ?? 0,
    };
  });

  const bankVerifyAttempts = Number(totalsRow?.bank_verify_attempts ?? 0);
  const bankVerifyFailures = Number(totalsRow?.bank_verify_failures ?? 0);

  return {
    windowDays,
    generatedAt: new Date().toISOString(),
    totals: {
      trackedMembers,
      activeConvertedMembers: Number(totalsRow?.active_converted_members ?? 0),
      totalEvents: Number(totalsRow?.total_events ?? 0),
      totalSessions: Number(totalsRow?.total_sessions ?? 0),
      totalFlowOpens: Number(totalsRow?.total_flow_opens ?? 0),
      backNavigations: Number(totalsRow?.back_navigations ?? 0),
      hardwareBacks: Number(totalsRow?.hardware_backs ?? 0),
      exitAttempts: Number(totalsRow?.exit_attempts ?? 0),
      skips: Number(totalsRow?.skips ?? 0),
      inquiriesSubmitted: Number(totalsRow?.inquiries_submitted ?? 0),
      bankVerifiedMembers: Number(totalsRow?.bank_verified_members ?? 0),
      bankVerifyAttempts,
      bankVerifyFailures,
      bankVerifyFailureRatePct: pct(bankVerifyFailures, bankVerifyAttempts),
      readerOpenedMembers: Number(totalsRow?.reader_opened_members ?? 0),
      readerCompletedMembers: Number(totalsRow?.reader_completed_members ?? 0),
      readerEarlyLockedTaps: Number(totalsRow?.reader_early_locked_taps ?? 0),
      audioPlayCount: Number(totalsRow?.audio_play_count ?? 0),
      audioQualifiedMembers: Number(totalsRow?.audio_qualified_members ?? 0),
      audioErrorCount: Number(totalsRow?.audio_error_count ?? 0),
      audioScrubCount: Number(totalsRow?.audio_scrub_count ?? 0),
      checkoutInitCount: Number(totalsRow?.checkout_init_count ?? 0),
      checkoutOpenCount: Number(totalsRow?.checkout_open_count ?? 0),
      avgTimeInFlowMs:
        totalsRow?.avg_time_in_flow_ms !== null && totalsRow?.avg_time_in_flow_ms !== undefined
          ? Math.round(Number(totalsRow.avg_time_in_flow_ms))
          : null,
    },
    funnel,
    deviceBreakdown: (deviceRes.results ?? []).map((r) => ({
      deviceClass: r.key_name,
      members: Number(r.cnt ?? 0),
      pct: pct(Number(r.cnt ?? 0), trackedMembers),
    })),
    payoutMethodBreakdown: (payoutRes.results ?? []).map((r) => ({
      method: r.key_name,
      members: Number(r.cnt ?? 0),
      pct: pct(Number(r.cnt ?? 0), trackedMembers),
    })),
    notifChannelBreakdown: (notifRes.results ?? []).map((r) => ({
      channel: r.key_name,
      members: Number(r.cnt ?? 0),
      pct: pct(Number(r.cnt ?? 0), trackedMembers),
    })),
    topFrictionEvents: (topFrictionRes.results ?? []).map((r) => ({
      eventName: r.event_name,
      category: r.category,
      label: formatTelemetryEventLabel(r.event_name),
      count: Number(r.cnt ?? 0),
      uniqueMembers: Number(r.unique_members ?? 0),
    })),
    recentEvents: recentEventsRes.results ?? [],
    recentHighFriction: recentFrictionRes.results ?? [],
    recentInquiries: recentInquiriesRes.results ?? [],
  };
}

export async function getMemberTelemetryDetail(
  db: D1Database,
  memberId: string,
  opts: {
    limit?: number;
    order?: "asc" | "desc";
    category?: string | null;
    step?: string | null;
    sessionId?: string | null;
  } = {},
): Promise<MemberTelemetryDetailResponse> {
  const limit =
    opts.limit && Number.isFinite(opts.limit) ? Math.min(Math.max(1, Math.round(opts.limit)), 500) : 250;
  const orderSql = opts.order === "asc" ? "ASC" : "DESC";

  const whereParts: string[] = ["member_id = ?"];
  const eventParams: (string | number)[] = [memberId];

  if (opts.category && opts.category !== "all") {
    whereParts.push("category = ?");
    eventParams.push(opts.category);
  }
  if (opts.step && opts.step !== "all") {
    whereParts.push("step_name = ?");
    eventParams.push(opts.step);
  }
  if (opts.sessionId && opts.sessionId !== "all") {
    whereParts.push("flow_session_id = ?");
    eventParams.push(opts.sessionId);
  }

  const [stateRow, countRow, eventsRes, allStepStatsRes, inquiriesRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM member_funnel_state WHERE member_id = ?`)
      .bind(memberId)
      .first<MemberFunnelStateRow>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM member_telemetry_events WHERE member_id = ?`)
      .bind(memberId)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT id, flow_session_id, attempt_id, seq, event_name, category, direction,
                step_name, from_step, to_step, step_number, step_duration_ms,
                time_since_open_ms, device_class, viewport, referrer_path,
                metadata_json, client_ts, created_at
         FROM member_telemetry_events
         WHERE ${whereParts.join(" AND ")}
         ORDER BY created_at ${orderSql}, seq ${orderSql}
         LIMIT ?`,
      )
      .bind(...eventParams, limit)
      .all<TelemetryEventRow>(),
    db
      .prepare(
        `SELECT flow_session_id, event_name, category, step_name, from_step,
                step_duration_ms, device_class, viewport, created_at
         FROM member_telemetry_events
         WHERE member_id = ?
         ORDER BY created_at ASC, seq ASC
         LIMIT 1000`,
      )
      .bind(memberId)
      .all<{
        flow_session_id: string;
        event_name: string;
        category: string;
        step_name: string | null;
        from_step: string | null;
        step_duration_ms: number | null;
        device_class: string | null;
        viewport: string | null;
        created_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, member_id, question, has_voice_note, voice_duration_sec,
                voice_mime, contact_info, source, created_at
         FROM activation_inquiries
         WHERE member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .bind(memberId)
      .all<ActivationInquirySummary>(),
  ]);

  const events: TelemetryEventRow[] = (eventsRes.results ?? []).map((evt) => ({
    ...evt,
    metadata: parseMetadataJson(evt.metadata_json),
  }));

  // Group session summaries + per-step dwell from full member history
  const sessionMap = new Map<
    string,
    {
      flowSessionId: string;
      startedAt: string;
      lastEventAt: string;
      startedMs: number;
      lastMs: number;
      eventCount: number;
      maxStepReached: string | null;
      maxStepDepth: number;
      deviceClass: string | null;
      viewport: string | null;
      errorCount: number;
      backCount: number;
      exitCount: number;
    }
  >();

  const reachedSteps = new Set<string>();
  const dwellAgg = new Map<string, { visits: number; totalMs: number; maxMs: number; countMs: number }>();

  for (const row of allStepStatsRes.results ?? []) {
    const tsMs = Date.parse(row.created_at) || 0;
    const stepDepth = getFunnelStepDepth(row.step_name);
    if (row.step_name) reachedSteps.add(row.step_name);

    const existing = sessionMap.get(row.flow_session_id);
    const isError =
      row.category === "error" ||
      row.event_name.includes("failed") ||
      row.event_name.includes("error");
    const isBack =
      row.event_name === "navigated_back_ui" || row.event_name === "navigated_back_hardware";
    const isExit =
      row.event_name === "exit_prompt_intercepted_ui" ||
      row.event_name === "exit_prompt_intercepted_hardware" ||
      row.event_name === "clicked_exit_prompt_skip";

    if (!existing) {
      sessionMap.set(row.flow_session_id, {
        flowSessionId: row.flow_session_id,
        startedAt: row.created_at,
        lastEventAt: row.created_at,
        startedMs: tsMs,
        lastMs: tsMs,
        eventCount: 1,
        maxStepReached: row.step_name,
        maxStepDepth: stepDepth,
        deviceClass: row.device_class,
        viewport: row.viewport,
        errorCount: isError ? 1 : 0,
        backCount: isBack ? 1 : 0,
        exitCount: isExit ? 1 : 0,
      });
    } else {
      existing.eventCount += 1;
      if (tsMs && tsMs < existing.startedMs) {
        existing.startedMs = tsMs;
        existing.startedAt = row.created_at;
      }
      if (tsMs >= existing.lastMs) {
        existing.lastMs = tsMs;
        existing.lastEventAt = row.created_at;
      }
      if (stepDepth >= existing.maxStepDepth && row.step_name) {
        existing.maxStepDepth = stepDepth;
        existing.maxStepReached = row.step_name;
      }
      if (row.device_class) existing.deviceClass = row.device_class;
      if (row.viewport) existing.viewport = row.viewport;
      if (isError) existing.errorCount += 1;
      if (isBack) existing.backCount += 1;
      if (isExit) existing.exitCount += 1;
    }

    if (row.step_name && row.event_name.startsWith("viewed_step_")) {
      const agg = dwellAgg.get(row.step_name) ?? { visits: 0, totalMs: 0, maxMs: 0, countMs: 0 };
      agg.visits += 1;
      dwellAgg.set(row.step_name, agg);
    }

    if (
      row.from_step &&
      row.step_duration_ms !== null &&
      row.step_duration_ms > 0 &&
      row.step_duration_ms <= 1_800_000
    ) {
      const agg = dwellAgg.get(row.from_step) ?? { visits: 0, totalMs: 0, maxMs: 0, countMs: 0 };
      agg.totalMs += row.step_duration_ms;
      agg.countMs += 1;
      if (row.step_duration_ms > agg.maxMs) agg.maxMs = row.step_duration_ms;
      dwellAgg.set(row.from_step, agg);
    }
  }

  const maxDepthOverall = Number(stateRow?.max_step_depth ?? 0);
  const stepDwell: TelemetryStepDwell[] = FUNNEL_STEPS.map((step) => {
    const depth = getFunnelStepDepth(step);
    const agg = dwellAgg.get(step);
    const reached = reachedSteps.has(step) || (maxDepthOverall > 0 && depth <= maxDepthOverall);
    return {
      step,
      depth,
      label: getFunnelStepLabel(step),
      shortLabel: getFunnelStepShortLabel(step),
      reached,
      visits: agg?.visits ?? (reached ? 1 : 0),
      totalDwellMs: agg?.totalMs ?? 0,
      avgDwellMs: agg && agg.countMs > 0 ? Math.round(agg.totalMs / agg.countMs) : null,
      maxDwellMs: agg && agg.maxMs > 0 ? agg.maxMs : null,
    };
  });

  const sessions: TelemetrySessionSummary[] = Array.from(sessionMap.values())
    .sort((a, b) => b.lastMs - a.lastMs)
    .map((s) => ({
      flowSessionId: s.flowSessionId,
      startedAt: s.startedAt,
      lastEventAt: s.lastEventAt,
      eventCount: s.eventCount,
      maxStepReached: s.maxStepReached,
      maxStepDepth: s.maxStepDepth,
      durationMs: Math.max(0, s.lastMs - s.startedMs),
      deviceClass: s.deviceClass,
      viewport: s.viewport,
      errorCount: s.errorCount,
      backCount: s.backCount,
      exitCount: s.exitCount,
    }));

  return {
    funnelState: stateRow ?? null,
    events,
    totalEventCount: Number(countRow?.cnt ?? 0),
    sessions,
    stepDwell,
    inquiries: inquiriesRes.results ?? [],
  };
}

export async function getMemberInquiryVoice(
  db: D1Database,
  memberId: string,
  inquiryId: string,
): Promise<{ voice_mime: string | null; voice_data_url: string | null; voice_duration_sec: number } | null> {
  return db
    .prepare(
      `SELECT voice_mime, voice_data_url, voice_duration_sec
       FROM activation_inquiries
       WHERE id = ? AND member_id = ?`,
    )
    .bind(inquiryId, memberId)
    .first<{ voice_mime: string | null; voice_data_url: string | null; voice_duration_sec: number }>();
}
