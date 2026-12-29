import React from "react";
import type { HumanStatus } from "../../../shared/labels";

export function StatusBadge({ status }: { status: HumanStatus }) {
  const cls =
    status.tone === "emerald"
      ? "bg-emerald-soft text-emerald-deep border-border-emerald"
      : status.tone === "gold"
        ? "bg-gold-soft text-gold-ink border-border-gold"
        : status.tone === "crimson"
          ? "bg-crimson-soft text-crimson border-crimson-border"
          : "bg-parchment text-ink-body border-border-warm";

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-semibold border whitespace-nowrap ${cls}`}>
      {status.label}
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  label,
  tone = "emerald",
}: {
  value: number;
  max: number;
  label?: string;
  tone?: "emerald" | "gold";
}) {
  const safeMax = Math.max(1, max);
  const pct = Math.min(100, Math.max(value > 0 ? 4 : 0, Math.round((value / safeMax) * 100)));
  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between text-sm font-semibold text-ink-body">
          <span>{label}</span>
          <span className="num">
            {value} / {max}
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        className="w-full h-2.5 rounded-full bg-sand overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${tone === "gold" ? "bg-gold" : "bg-emerald-deep"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function StatTile({
  label,
  value,
  footnote,
  tone = "default",
}: {
  label: string;
  value: string;
  footnote?: string;
  tone?: "emerald" | "gold" | "default";
}) {
  const styles =
    tone === "emerald"
      ? "bg-emerald-deep text-white border-emerald-deep"
      : tone === "gold"
        ? "bg-paper-warm text-ink border-border-gold"
        : "bg-paper text-ink border-border-warm";
  const labelColor =
    tone === "emerald" ? "text-emerald-soft" : tone === "gold" ? "text-gold-ink" : "text-ink-muted";
  const valColor = tone === "gold" ? "text-gold-ink" : tone === "emerald" ? "text-white" : "text-ink";
  const footColor = tone === "emerald" ? "text-emerald-soft/90" : "text-ink-muted";

  return (
    <div className={`rounded-2xl border p-5 space-y-1 ${styles}`} style={{ boxShadow: "var(--shadow-card)" }}>
      <div className={`text-sm font-semibold ${labelColor}`}>{label}</div>
      <div className={`font-display text-3xl font-bold num leading-tight ${valColor}`}>{value}</div>
      {footnote && <div className={`text-sm ${footColor}`}>{footnote}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="tablist" className="flex flex-wrap gap-2 border-b border-border-warm pb-3">
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={`min-h-[44px] px-4 py-2 rounded-xl font-semibold text-sm sm:text-base cursor-pointer inline-flex items-center gap-2 ${
              selected
                ? "bg-emerald-deep text-white"
                : "bg-paper text-ink-body border border-border-warm hover:bg-emerald-soft hover:text-emerald-deep"
            }`}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold num ${
                  selected ? "bg-white/20 text-white" : "bg-parchment text-ink-muted"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
      <div className="space-y-2 max-w-[65ch]">
        {eyebrow && (
          <div className="inline-flex items-center px-3.5 py-1 rounded-full bg-emerald-soft border border-border-emerald text-emerald-deep text-sm font-semibold">
            {eyebrow}
          </div>
        )}
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-base sm:text-lg text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}
