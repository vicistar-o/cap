import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { BIRTH_MONTHS, MIN_BIRTH_YEAR, getMaxBirthYear, getMonthShortLabel } from "../../../shared/nigeria";
import { triggerHaptic } from "../../lib/haptics";

export function BirthYearStep({
  yearInput,
  onYearInputChange,
  onContinue,
  onBack,
}: {
  yearInput: string;
  onYearInputChange: (val: string) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const currentYear = new Date().getFullYear();
  const maxYear = getMaxBirthYear();
  const minYear = MIN_BIRTH_YEAR;

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 40);
    return () => window.clearTimeout(t);
  }, []);

  const digits = yearInput.replace(/\D/g, "").slice(0, 4);
  const parsed = digits.length === 4 ? Number(digits) : null;
  const isValid = parsed !== null && parsed >= minYear && parsed <= maxYear;
  const agePreview = isValid && parsed !== null ? currentYear - parsed : null;
  const showRangeError = digits.length === 4 && !isValid;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-sm font-semibold text-ink" htmlFor="joinBirthYear">
            Year you were born
          </label>
          {agePreview !== null && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-deep bg-emerald-soft border border-border-emerald px-2.5 py-0.5 rounded-full num">
              <Check className="w-3 h-3 stroke-[3]" /> {agePreview} years old
            </span>
          )}
        </div>

        <input
          ref={inputRef}
          id="joinBirthYear"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="next"
          autoFocus
          maxLength={4}
          value={digits}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, "").slice(0, 4);
            onYearInputChange(next);
            if (next.length === 4) {
              const n = Number(next);
              if (n >= minYear && n <= maxYear) {
                triggerHaptic("selection");
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && isValid) {
              e.preventDefault();
              triggerHaptic("medium");
              onContinue();
            }
          }}
          placeholder="e.g. 1984"
          className="input-field !text-2xl !font-bold tracking-[0.18em] text-center num !min-h-[58px]"
        />

        {showRangeError ? (
          <p className="text-xs font-semibold text-crimson">
            Please enter a valid birth year between {minYear} and {maxYear}.
          </p>
        ) : (
          <p className="text-xs text-ink-muted">
            Type the 4-digit year you were born (for example, <span className="font-mono font-semibold text-ink">1984</span>).
          </p>
        )}
      </div>

      <div className="flex items-center gap-2.5 pt-1">
        <button type="button" onClick={onBack} className="btn-secondary shrink-0 px-5">
          <ArrowLeft className="w-5 h-5" /> Back
        </button>
        <button
          type="button"
          disabled={!isValid}
          onClick={() => {
            triggerHaptic("medium");
            onContinue();
          }}
          className="btn-primary flex-1 btn-lg"
        >
          Continue
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export function BirthMonthStep({
  year,
  month,
  onMonthChange,
  onContinue,
  onBack,
  continueLabel = "Continue",
  busy = false,
}: {
  year: number | null;
  month: number | null;
  onMonthChange: (month: number) => void;
  onContinue: () => void;
  onBack: () => void;
  continueLabel?: string;
  busy?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">Month of Birth</span>
          {month && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-deep bg-emerald-soft border border-border-emerald px-2.5 py-0.5 rounded-full num">
              <Check className="w-3 h-3 stroke-[3]" /> {getMonthShortLabel(month)}
              {year ? ` ${year}` : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {BIRTH_MONTHS.map((m) => {
            const selected = month === m.value;
            return (
              <button
                key={m.value}
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  onMonthChange(m.value);
                }}
                aria-pressed={selected}
                className={`rounded-xl py-3 px-2 text-sm font-semibold border transition-all active:scale-[0.98] cursor-pointer min-h-[48px] ${
                  selected
                    ? "bg-emerald-deep text-white border-emerald-deep shadow-xs"
                    : "bg-ivory text-ink border-border-warm hover:border-emerald-deep/40"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2.5 pt-1">
        <button type="button" disabled={busy} onClick={onBack} className="btn-secondary shrink-0 px-5">
          <ArrowLeft className="w-5 h-5" /> Back
        </button>
        <button
          type="button"
          disabled={!month || busy}
          onClick={() => {
            triggerHaptic("medium");
            onContinue();
          }}
          className="btn-primary flex-1 btn-lg"
        >
          {busy ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
              <span>Checking…</span>
            </>
          ) : (
            <>
              <span>{continueLabel}</span>
              <ArrowRight className="w-5 h-5 shrink-0" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
