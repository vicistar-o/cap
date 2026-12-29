import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, MapPin, Search, X } from "lucide-react";
import { NIGERIAN_STATES } from "../../../shared/nigeria";
import { triggerHaptic } from "../../lib/haptics";

export function StatePicker({
  value,
  onChange,
  onContinue,
  onBack,
}: {
  value: string | null;
  onChange: (state: string) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");

  const filteredStates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NIGERIAN_STATES;
    return NIGERIAN_STATES.filter((st) => st.toLowerCase().includes(q));
  }, [query]);

  return (
    <div className="space-y-3.5">
      {/* Clean search input — short placeholder that never clips on 390px */}
      <div className="relative">
        <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your state..."
          className="input-field !pl-10 !pr-9"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Full scrollable state list (no common states shortcut block) */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          {query.trim() ? `Matching States (${filteredStates.length})` : "All 36 States & FCT"}
        </div>
        <div className="max-h-[290px] overflow-y-auto rounded-2xl border border-border-warm bg-ivory p-2 grid grid-cols-2 gap-1.5">
          {filteredStates.length === 0 ? (
            <div className="col-span-2 py-8 text-center text-sm text-ink-muted">
              No state matched &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredStates.map((st) => {
              const selected = value === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    triggerHaptic("selection");
                    onChange(st);
                  }}
                  aria-pressed={selected}
                  className={`flex items-center justify-between gap-1.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold border transition-colors cursor-pointer min-h-[46px] ${
                    selected
                      ? "bg-emerald-deep text-white border-emerald-deep"
                      : "bg-paper text-ink border-border-warm hover:border-emerald-deep/40"
                  }`}
                >
                  <span className="leading-snug break-words">{st}</span>
                  {selected && <Check className="w-4 h-4 shrink-0 stroke-[3]" />}
                </button>
              );
            })
          )}
        </div>
      </div>

      {value && (
        <div className="rounded-xl bg-emerald-soft/75 border border-border-emerald px-3.5 py-2.5 flex items-center gap-2 text-sm text-emerald-deep font-semibold">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>Selected: {value}</span>
        </div>
      )}

      <div className="flex items-center gap-2.5 pt-1">
        <button type="button" onClick={onBack} className="btn-secondary shrink-0 px-5">
          <ArrowLeft className="w-5 h-5" /> Back
        </button>
        <button
          type="button"
          disabled={!value}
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
