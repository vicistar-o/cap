import React, { useEffect, useRef, useState } from "react";

const PEEK_DELAY_MS = 850;

/**
 * Senior-friendly password input that briefly reveals each newly typed character (~850ms)
 * before masking it into a dot, while keeping full native keyboard, paste, autofill,
 * backspace, and screen-reader support via a single underlying <input>.
 */
export function PasswordInput({
  id,
  value,
  onChange,
  showAll,
  placeholder = "Type your password",
  autoComplete = "new-password",
  enterKeyHint = "done",
  autoFocus = false,
  required = false,
  maxLength = 72,
  inputRef,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  showAll: boolean;
  placeholder?: string;
  autoComplete?: string;
  enterKeyHint?: "next" | "done";
  autoFocus?: boolean;
  required?: boolean;
  maxLength?: number;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const internalRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? internalRef;
  const [peekIndex, setPeekIndex] = useState<number | null>(null);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => ref.current?.focus({ preventScroll: true }), 40);
    return () => window.clearTimeout(t);
  }, [autoFocus, ref]);

  const clearPeek = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPeekIndex(null);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const next = raw.slice(0, maxLength);
    const singleCharInsert = next.length === value.length + 1;
    const caret = e.target.selectionStart;
    onChange(next);

    clearPeek();

    if (singleCharInsert && !showAll) {
      const insertedIdx = caret !== null && caret > 0 ? caret - 1 : next.length - 1;
      setPeekIndex(Math.min(insertedIdx, next.length - 1));
      timerRef.current = window.setTimeout(() => {
        setPeekIndex(null);
        timerRef.current = null;
      }, PEEK_DELAY_MS);
    }
  };

  const updateCapsLock = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="relative rounded-xl border border-border-strong bg-paper min-h-[54px] transition-colors focus-within:border-emerald-deep focus-within:ring-2 focus-within:ring-emerald-deep/15 overflow-hidden">
        {/* Visual peek strip when masked (reveals only the newly typed character for 850ms) */}
        {!showAll && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-start px-4 whitespace-nowrap overflow-hidden select-none"
          >
            {value.length === 0 ? (
              <span className="text-base font-normal text-ink-muted/75">{placeholder}</span>
            ) : (
              <span className="text-xl font-bold tracking-[0.14em] leading-none">
                {Array.from(value).map((ch, idx) => {
                  const reveal = peekIndex === idx;
                  return (
                    <span key={idx} className={reveal ? "text-emerald-deep" : "text-ink"}>
                      {reveal ? (ch === " " ? "␣" : ch) : "•"}
                    </span>
                  );
                })}
              </span>
            )}
          </div>
        )}

        {/* Single persistent native input so Show/Hide never unmounts or drops focus */}
        <input
          ref={ref}
          id={id}
          type={showAll ? "text" : "password"}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          enterKeyHint={enterKeyHint}
          required={required}
          maxLength={maxLength}
          value={value}
          onChange={handleChange}
          onKeyDown={updateCapsLock}
          onKeyUp={updateCapsLock}
          onBlur={() => {
            clearPeek();
            setCapsLockOn(false);
          }}
          placeholder={showAll ? placeholder : undefined}
          className={
            showAll
              ? "relative z-10 w-full min-h-[54px] bg-transparent px-4 text-lg font-semibold text-ink placeholder:font-normal placeholder:text-base placeholder:text-ink-muted/75 outline-none"
              : "relative z-10 w-full min-h-[54px] bg-transparent px-4 text-lg font-semibold text-transparent caret-emerald-deep outline-none cursor-text"
          }
        />
      </div>

      {capsLockOn && (
        <p className="text-xs font-semibold text-gold-ink">Caps Lock is on — capital letters are turned on.</p>
      )}
    </div>
  );
}
