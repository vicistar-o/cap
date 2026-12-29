import React, { useEffect, useRef } from "react";
import { Check, X } from "lucide-react";
import {
  formatNigerianPhoneInternational,
  normalizeNigerianPhone,
} from "../../shared/phone";

/** Crisp inline Nigerian flag SVG (renders identically on Windows, Android & iOS — never "NG" text) */
function NigeriaFlag() {
  return (
    <svg
      width="20"
      height="14"
      viewBox="0 0 21 14"
      aria-hidden="true"
      className="rounded-[2px] border border-border-warm shrink-0"
    >
      <rect width="7" height="14" x="0" y="0" fill="#008751" />
      <rect width="7" height="14" x="7" y="0" fill="#FFFFFF" />
      <rect width="7" height="14" x="14" y="0" fill="#008751" />
    </svg>
  );
}

const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00A0]/g;

/**
 * Calm, non-intrusive Nigerian phone input.
 * Lets the user type or paste freely (`0803...`, `803...`, `234...`, `+234 0803...`,
 * `00234...`, dashes, spaces) without jumping the cursor or stripping digits while typing.
 * Canonical E.164 normalization happens silently behind the scenes when they proceed.
 */
export function NigerianPhoneInput({
  id,
  value,
  onChange,
  onEnter,
  enterKeyHint = "next",
  required = false,
  autoFocus = false,
  autoComplete = "tel",
  placeholder = "0803 123 4567",
  helperText = "One phone number gives you your own personal Member ID.",
}: {
  id: string;
  value: string;
  onChange: (raw: string) => void;
  onEnter?: () => void;
  enterKeyHint?: "next" | "done";
  required?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
  helperText?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const e164 = normalizeNigerianPhone(value);
  const isValid = Boolean(e164);

  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 40);
    return () => window.clearTimeout(t);
  }, [autoFocus]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Only strip invisible Unicode marks from WhatsApp/iOS — never disturb what the user types!
    onChange(e.target.value.replace(INVISIBLE_RE, ""));
  };

  return (
    <div className="space-y-1.5">
      <div className="relative flex items-center">
        <div className="absolute left-3.5 flex items-center gap-2 border-r border-border-warm pr-2.5 pointer-events-none select-none text-sm font-bold text-ink">
          <NigeriaFlag />
          <span className="num">+234</span>
        </div>

        <input
          ref={inputRef}
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          enterKeyHint={enterKeyHint}
          required={required}
          value={value}
          onChange={handleChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          placeholder={placeholder}
          className={`input-field !pl-[104px] !pr-11 !text-lg !font-semibold num tracking-wide ${
            isValid ? "!border-emerald-deep" : ""
          }`}
        />

        {value.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              inputRef.current?.focus({ preventScroll: true });
            }}
            aria-label="Clear phone number"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-parchment cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isValid && e164 ? (
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-deep num">
          <Check className="w-3.5 h-3.5 stroke-[3]" />
          {formatNigerianPhoneInternational(e164)}
        </p>
      ) : helperText ? (
        <p className="text-xs text-ink-muted">{helperText}</p>
      ) : null}
    </div>
  );
}
