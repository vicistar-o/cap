import { formatNgn, type TierId } from "../../shared/tiers";
import type { SystemConfigBundle } from "../../shared/types";

export const ANCHORED_TIER_ORDER: readonly TierId[] = ["elder", "agent", "starter"];

interface AnchoredTierSelectorProps {
  config: SystemConfigBundle;
  selectedTier: TierId | null;
  onSelectTier: (tierId: TierId) => void;
  elderSlotsRemaining?: number | null;
  disabled?: boolean;
}

export function AnchoredTierSelector({
  config,
  selectedTier,
  onSelectTier,
  elderSlotsRemaining,
  disabled = false,
}: AnchoredTierSelectorProps) {
  const activeTier = selectedTier ? config.tiers[selectedTier] : null;
  const elderSoldOut = typeof elderSlotsRemaining === "number" && elderSlotsRemaining <= 0;

  return (
    <div className="space-y-3">
      {/* 3 compact High-to-Low cards with tinted Future-Vision bottom strips — nothing preselected */}
      <div role="radiogroup" aria-label="Membership levels" className="space-y-2.5">
        {ANCHORED_TIER_ORDER.map((tierId) => {
          const tier = config.tiers[tierId];
          const isSelected = selectedTier === tierId;
          const isElder = tierId === "elder";
          const isAgent = tierId === "agent";
          const isStarter = tierId === "starter";
          const isDisabled = disabled || (isElder && elderSoldOut);
          const cashPerFriend = tier.referralInstantCashNgn + tier.referralActivityCreditsNgn;
          const tenFriendsTotal = cashPerFriend * 10;

          const cardTone = isSelected
            ? isElder
              ? "bg-paper border-2 border-gold shadow-sm"
              : "bg-paper border-2 border-emerald-deep shadow-sm"
            : "bg-paper border border-border-warm hover:border-emerald-deep/40";

          const radioTone = isSelected
            ? isElder
              ? "border-gold bg-gold"
              : "border-emerald-deep bg-emerald-deep"
            : "border-ink-muted/45 bg-paper";

          const stripTone = isElder
            ? isSelected
              ? "bg-gold-soft/85 border-t border-border-gold/70 text-gold-ink"
              : "bg-gold-soft/45 border-t border-border-gold/40 text-gold-ink"
            : isAgent
              ? isSelected
                ? "bg-emerald-soft/85 border-t border-border-emerald/60 text-emerald-deep"
                : "bg-emerald-soft/40 border-t border-border-emerald/30 text-emerald-deep"
              : isSelected
                ? "bg-emerald-soft/75 border-t border-border-emerald/55 text-emerald-deep"
                : "bg-parchment/85 border-t border-border-warm/80 text-ink-body";

          return (
            <button
              key={tier.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isDisabled}
              onClick={() => onSelectTier(tier.id)}
              className={`w-full text-left rounded-2xl overflow-hidden transition-all duration-150 ${cardTone} ${
                isDisabled ? "opacity-55 cursor-not-allowed" : "cursor-pointer active:scale-[0.99]"
              }`}
            >
              {/* Main Row */}
              <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3">
                {/* Left: Radio + Tier Name + Plain-English Cost */}
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${radioTone}`}
                  >
                    {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <span className="font-display text-[17px] sm:text-[19px] font-bold text-ink leading-tight">
                        {tier.name}
                      </span>
                      {isElder && (
                        <span className="text-[11px] sm:text-xs font-semibold text-gold-ink num">
                          {elderSoldOut
                            ? "· Full"
                            : typeof elderSlotsRemaining === "number"
                              ? `· ${elderSlotsRemaining} left`
                              : ""}
                        </span>
                      )}
                      {isAgent && (
                        <span className="text-[11px] sm:text-xs font-semibold text-emerald-deep">
                          · Most chosen
                        </span>
                      )}
                    </div>
                    <div className="text-xs sm:text-[13px] text-ink-body mt-0.5 leading-snug">
                      Pay <span className="font-semibold text-ink num">{formatNgn(tier.stakeNgn)}</span> once
                    </div>
                  </div>
                </div>

                {/* Right: Single Combined Cash Earning Hero */}
                <div className="text-right shrink-0">
                  <div
                    className={`font-display text-[17px] sm:text-[20px] font-bold num leading-tight ${
                      isElder ? "text-gold-ink" : "text-emerald-deep"
                    }`}
                  >
                    Earn {formatNgn(cashPerFriend)}
                  </div>
                  <div className="text-[11px] sm:text-xs text-ink-muted mt-0.5 leading-none">
                    for each friend
                  </div>
                </div>
              </div>

              {/* Tinted Future-Vision Bottom Strip */}
              <div className={`px-3.5 py-1.5 sm:px-4 text-[12px] sm:text-[13px] font-medium leading-snug ${stripTone}`}>
                {isStarter ? (
                  <>
                    10 friends brings <strong className="font-bold num">{formatNgn(tenFriendsTotal)}</strong> straight
                    to your hand
                  </>
                ) : (
                  <>
                    10 friends brings up to <strong className="font-bold num">{formatNgn(tenFriendsTotal)}</strong> to
                    your hand
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Crisp 1–2 line conversational reassurance tailored to the selected level */}
      <p className="text-center text-xs sm:text-[13px] text-ink-body leading-snug px-1 max-w-[40ch] mx-auto min-h-[2.4em]">
        {!activeTier ? (
          <>Tap any level above to choose how you want to start — you can step up anytime by paying the difference.</>
        ) : selectedTier === "elder" ? (
          <>
            Highest payouts every Wednesday,{" "}
            <strong className="text-ink num">{formatNgn(activeTier.teamDripCreditsNgn)}</strong> whenever someone you
            invited earns, plus your physical Elder card.
          </>
        ) : selectedTier === "agent" ? (
          <>
            Paid straight to your balance, plus{" "}
            <strong className="text-ink num">{formatNgn(activeTier.teamDripCreditsNgn)}</strong> whenever someone you
            invited earns. Step up anytime by paying the difference.
          </>
        ) : (
          <>
            Cash lands the same day each friend joins. Step up to Agent or Elder anytime by only paying the difference.
          </>
        )}
      </p>
    </div>
  );
}
