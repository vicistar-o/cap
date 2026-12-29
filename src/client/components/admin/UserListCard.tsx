import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ChevronRight,
  Headphones,
  MapPin,
  MessageSquareText,
  Phone,
  ShieldCheck,
  ShieldQuestion,
} from "lucide-react";
import { getMemberStatusLabel, type AdminUserListItem } from "../../../shared/adminUsers";
import { formatNigerianPhone } from "../../../shared/phone";
import { formatReadableDate } from "../../../shared/schedule";
import { formatDurationMs, getFunnelStepLabel } from "../../../shared/telemetry";
import { formatNgn } from "../../../shared/tiers";
import { TierBadge } from "../SealMark";
import { StatusBadge } from "../ui/Primitives";

const MAX_FUNNEL_DEPTH = 12;

function getFunnelPercent(depth: number | null | undefined): number {
  if (!depth || depth <= 0) return 0;
  return Math.min(100, Math.round((depth / MAX_FUNNEL_DEPTH) * 100));
}

function getLocationLabel(item: AdminUserListItem): string {
  const parts = [item.state_of_residence, item.city_state].filter(Boolean);
  if (parts.length === 0) return "Location not set";
  if (parts.length === 2 && parts[1]!.toLowerCase().includes(parts[0]!.toLowerCase())) {
    return parts[1]!;
  }
  return Array.from(new Set(parts)).join(" · ");
}

export function UserListCard({ item }: { item: AdminUserListItem }) {
  const statusBadge = getMemberStatusLabel(item.status);
  const depth = item.max_step_depth ?? 0;
  const totalEvents = item.total_events ?? 0;
  const funnelPct = getFunnelPercent(depth);
  const hasBank = Boolean(item.bank_name || item.account_last4);
  const selfRefCount = item.self_referral_flags_count ?? 0;
  const inquiryCount = item.inquiry_count ?? 0;
  const audioDone = (item.audio_qualified ?? 0) > 0;
  const readerDone = (item.reader_completed ?? 0) > 0;

  return (
    <Link
      to={`/operator/users/${item.id}`}
      className="block card-surface p-4 space-y-3 hover:border-border-emerald active:scale-[0.995] transition-all"
    >
      {/* Identity Header — wraps cleanly with zero awkward truncation */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-base text-ink leading-snug break-words">
              {item.full_name}
            </h3>
            {item.role === "operator" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-band text-gold-highlight border border-emerald-deep">
                Operator
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
            <span className="font-mono font-semibold text-emerald-deep">{item.member_code}</span>
            <span className="inline-flex items-center gap-1 num">
              <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
              {formatNigerianPhone(item.phone_e164)}
            </span>
          </div>
        </div>
        <span className="w-10 h-10 rounded-xl bg-ivory border border-border-warm inline-flex items-center justify-center text-emerald-deep shrink-0">
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </span>
      </div>

      {/* Status + Tier + Signal Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={statusBadge} />
        <TierBadge tier={item.tier} />
        {item.bank_verified ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-soft text-emerald-deep border border-border-emerald">
            <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
            Bank verified
          </span>
        ) : hasBank ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gold-soft text-gold-ink border border-border-gold">
            <ShieldQuestion className="w-3 h-3 shrink-0" aria-hidden="true" />
            Bank unverified
          </span>
        ) : null}
        {selfRefCount > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-crimson-soft text-crimson border border-crimson-border num">
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            {selfRefCount} self-ref flag{selfRefCount === 1 ? "" : "s"}
          </span>
        )}
        {inquiryCount > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-parchment text-ink-body border border-border-warm num">
            <MessageSquareText className="w-3 h-3 shrink-0" aria-hidden="true" />
            {inquiryCount} question{inquiryCount === 1 ? "" : "s"}
          </span>
        )}
        {audioDone && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-soft text-emerald-deep border border-border-emerald">
            <Headphones className="w-3 h-3 shrink-0" aria-hidden="true" />
            Audio done
          </span>
        )}
        {!audioDone && readerDone && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-parchment text-emerald-deep border border-border-emerald">
            Explainer read
          </span>
        )}
      </div>

      {/* Location & Bank Details */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1 break-words">
          <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
          {getLocationLabel(item)}
        </span>
        {hasBank && (
          <span className="break-words num">
            {item.bank_name || "Bank"}
            {item.account_last4 ? ` ••••${item.account_last4}` : ""}
          </span>
        )}
      </div>

      {/* Compact Money Strip */}
      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-sand text-xs">
        <div>
          <div className="text-ink-muted">Stake</div>
          <div className="font-semibold text-ink num">{formatNgn(item.capital_stake_ngn)}</div>
        </div>
        <div>
          <div className="text-ink-muted">Cash</div>
          <div className="font-semibold text-emerald-deep num">{formatNgn(item.cash_balance_ngn)}</div>
        </div>
        <div>
          <div className="text-ink-muted">Credits</div>
          <div className="font-semibold text-gold-ink num">{formatNgn(item.credit_balance_ngn)}</div>
        </div>
      </div>

      {/* Funnel Progress Footer */}
      <div className="pt-2 border-t border-sand space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-ink-body break-words">
            Funnel: {getFunnelStepLabel(item.max_step_reached)}{" "}
            <span className="text-ink-muted font-normal num">
              ({depth}/{MAX_FUNNEL_DEPTH})
            </span>
          </span>
          <span className="text-ink-muted num">
            {totalEvents} event{totalEvents === 1 ? "" : "s"} ·{" "}
            {item.level1_referrals_count} ref{item.level1_referrals_count === 1 ? "" : "s"}
            {item.total_time_in_flow_ms ? ` · ${formatDurationMs(item.total_time_in_flow_ms)}` : ""}
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-sand overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-deep transition-all"
            style={{ width: `${totalEvents > 0 ? Math.max(6, funnelPct) : 0}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted num">
          <span>Joined {formatReadableDate(item.created_at)}</span>
          <span>
            {item.last_seen_at ? `Seen ${formatReadableDate(item.last_seen_at)}` : "No funnel activity yet"}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function UserDesktopTable({ items }: { items: AdminUserListItem[] }) {
  return (
    <div className="hidden lg:block card-surface overflow-x-auto">
      <table className="w-full text-left border-collapse text-sm">
        <thead>
          <tr className="bg-parchment/70 border-b border-border-warm text-xs font-bold uppercase tracking-wide text-ink-muted">
            <th className="py-3.5 px-4">Member</th>
            <th className="py-3.5 px-3">Standing &amp; Bank</th>
            <th className="py-3.5 px-3">Location &amp; Signals</th>
            <th className="py-3.5 px-3">Activation Funnel</th>
            <th className="py-3.5 px-3 text-right">Balances</th>
            <th className="py-3.5 px-4 text-right">Joined</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sand">
          {items.map((item) => {
            const statusBadge = getMemberStatusLabel(item.status);
            const depth = item.max_step_depth ?? 0;
            const totalEvents = item.total_events ?? 0;
            const funnelPct = getFunnelPercent(depth);
            const hasBank = Boolean(item.bank_name || item.account_last4);
            const selfRefCount = item.self_referral_flags_count ?? 0;
            const inquiryCount = item.inquiry_count ?? 0;

            return (
              <tr key={item.id} className="hover:bg-emerald-soft/35 transition-colors align-top">
                <td className="py-3.5 px-4 min-w-[215px]">
                  <Link to={`/operator/users/${item.id}`} className="group block space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink group-hover:text-emerald-deep group-hover:underline break-words">
                        {item.full_name}
                      </span>
                      {item.role === "operator" && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-band text-gold-highlight">
                          Operator
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-emerald-deep font-semibold">
                      {item.member_code}
                    </div>
                    <div className="text-xs text-ink-muted num">
                      {formatNigerianPhone(item.phone_e164)}
                    </div>
                  </Link>
                </td>

                <td className="py-3.5 px-3 min-w-[170px] space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={statusBadge} />
                    <TierBadge tier={item.tier} />
                  </div>
                  <div className="text-xs text-ink-muted flex items-center gap-1">
                    {item.bank_verified ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-deep shrink-0" />
                        <span className="text-emerald-deep font-semibold">
                          Verified{item.account_last4 ? ` ••••${item.account_last4}` : ""}
                        </span>
                      </>
                    ) : hasBank ? (
                      <>
                        <ShieldQuestion className="w-3.5 h-3.5 text-gold-ink shrink-0" />
                        <span className="text-gold-ink">
                          Unverified{item.account_last4 ? ` ••••${item.account_last4}` : ""}
                        </span>
                      </>
                    ) : (
                      <span>No bank linked</span>
                    )}
                  </div>
                </td>

                <td className="py-3.5 px-3 min-w-[155px] space-y-1.5">
                  <div className="text-xs text-ink-body break-words">{getLocationLabel(item)}</div>
                  <div className="flex flex-wrap gap-1">
                    {item.level1_referrals_count > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-parchment text-ink-body border border-border-warm num">
                        {item.level1_referrals_count} ref
                        {item.level1_referrals_count === 1 ? "" : "s"}
                      </span>
                    )}
                    {selfRefCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-crimson-soft text-crimson border border-crimson-border num">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {selfRefCount} flag{selfRefCount === 1 ? "" : "s"}
                      </span>
                    )}
                    {inquiryCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gold-soft text-gold-ink border border-border-gold num">
                        <MessageSquareText className="w-3 h-3 shrink-0" />
                        {inquiryCount}
                      </span>
                    )}
                  </div>
                </td>

                <td className="py-3.5 px-3 min-w-[180px] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink-body">
                      {getFunnelStepLabel(item.max_step_reached)}
                    </span>
                    <span className="text-ink-muted num">
                      {depth}/{MAX_FUNNEL_DEPTH}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-sand overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-deep"
                      style={{ width: `${totalEvents > 0 ? Math.max(6, funnelPct) : 0}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted num">
                    <span>{totalEvents} evt</span>
                    {(item.reader_completed ?? 0) > 0 && (
                      <span className="text-emerald-deep font-semibold">Read</span>
                    )}
                    {(item.audio_qualified ?? 0) > 0 && (
                      <span className="text-emerald-deep font-semibold">Audio</span>
                    )}
                    {item.total_time_in_flow_ms ? (
                      <span>{formatDurationMs(item.total_time_in_flow_ms)}</span>
                    ) : null}
                    {item.device_class && <span className="capitalize">{item.device_class}</span>}
                  </div>
                </td>

                <td className="py-3.5 px-3 text-right min-w-[130px] num space-y-0.5">
                  <div className="font-semibold text-emerald-deep">
                    {formatNgn(item.cash_balance_ngn)}
                  </div>
                  <div className="text-xs text-ink-muted">
                    Stake {formatNgn(item.capital_stake_ngn)}
                  </div>
                  <div className="text-xs text-gold-ink">
                    Cr. {formatNgn(item.credit_balance_ngn)}
                  </div>
                </td>

                <td className="py-3.5 px-4 text-right min-w-[135px] whitespace-nowrap">
                  <div className="text-xs font-medium text-ink num">
                    {formatReadableDate(item.created_at)}
                  </div>
                  <div className="text-[11px] text-ink-muted num mt-0.5">
                    {item.last_seen_at ? `Seen ${formatReadableDate(item.last_seen_at)}` : "No events"}
                  </div>
                  <Link
                    to={`/operator/users/${item.id}`}
                    className="inline-flex items-center gap-1 mt-1.5 text-xs font-bold text-emerald-deep hover:underline"
                  >
                    Inspect <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
