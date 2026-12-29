import { ArrowRight, Check } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";

export type GenderOption = "female" | "male";

const OPTIONS: Array<{ id: GenderOption; label: string; hint: string; symbol: string }> = [
  { id: "female", label: "Woman", hint: "Madam · Mama · Auntie", symbol: "♀" },
  { id: "male", label: "Man", hint: "Elder · Baba · Uncle", symbol: "♂" },
];

export function GenderPicker({
  value,
  onChange,
  onContinue,
}: {
  value: GenderOption | null;
  onChange: (gender: GenderOption) => void;
  onContinue: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3">
        {OPTIONS.map((opt) => {
          const selected = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                onChange(opt.id);
              }}
              aria-pressed={selected}
              className={`w-full text-left rounded-2xl border-2 px-4 py-4 flex items-center justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer min-h-[76px] ${
                selected
                  ? "border-emerald-deep bg-emerald-soft/75 shadow-sm"
                  : "border-border-warm bg-ivory hover:border-border-strong"
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl font-semibold shrink-0 transition-colors ${
                    selected ? "bg-emerald-deep text-white" : "bg-parchment text-emerald-deep"
                  }`}
                >
                  {opt.symbol}
                </span>
                <div className="min-w-0">
                  <div className="text-lg font-bold text-ink leading-tight">{opt.label}</div>
                  <div className="text-xs text-ink-muted mt-0.5">{opt.hint}</div>
                </div>
              </div>
              <span
                className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                  selected
                    ? "border-emerald-deep bg-emerald-deep text-white"
                    : "border-border-strong bg-paper"
                }`}
              >
                {selected && <Check className="w-4 h-4 stroke-[3]" />}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!value}
        onClick={() => {
          triggerHaptic("medium");
          onContinue();
        }}
        className="btn-primary w-full btn-lg"
      >
        Continue
        <ArrowRight className="w-5 h-5" />
      </button>
    </div>
  );
}
