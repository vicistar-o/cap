import { useState } from "react";
import { CheckCircle2, Copy } from "lucide-react";

/** Resilient copy-to-clipboard button with manual-select fallback for older Android / WhatsApp WebViews */
export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  className = "btn-secondary btn-sm",
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "fallback">("idle");

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setState("copied");
        window.setTimeout(() => setState("idle"), 2200);
        return;
      }
      throw new Error("Clipboard API unavailable");
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        setState(ok ? "copied" : "fallback");
        if (ok) window.setTimeout(() => setState("idle"), 2200);
      } catch {
        setState("fallback");
      }
    }
  };

  return (
    <div className="space-y-2">
      <button type="button" onClick={() => void handleCopy()} className={className}>
        {state === "copied" ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {state === "copied" ? copiedLabel : label}
      </button>
      {state === "fallback" && (
        <textarea
          readOnly
          value={text}
          rows={2}
          onFocus={(e) => e.currentTarget.select()}
          className="input-field text-sm font-mono"
          aria-label="Press and hold to copy text"
        />
      )}
    </div>
  );
}
