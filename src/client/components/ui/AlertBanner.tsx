import React from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type AlertTone = "success" | "error" | "warning" | "info";

export function AlertBanner({
  tone = "info",
  children,
  onDismiss,
  className = "",
}: {
  tone?: AlertTone;
  children: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  const styles: Record<AlertTone, string> = {
    success: "bg-emerald-soft border-border-emerald text-emerald-deep",
    error: "bg-crimson-soft border-crimson-border text-crimson",
    warning: "bg-gold-soft border-border-gold text-gold-ink",
    info: "bg-parchment border-border-warm text-ink",
  };
  const Icon = tone === "success" ? CheckCircle2 : tone === "error" || tone === "warning" ? AlertCircle : Info;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3.5 text-sm sm:text-base font-medium flex items-start gap-3 ${styles[tone]} ${className}`}
    >
      <Icon className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
          aria-label="Dismiss message"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

/** Fixed floating toast so feedback is ALWAYS visible even on long mobile screens */
export function ToastBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: "success" | "error";
  message: string | null;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div className="no-print fixed left-4 right-4 bottom-24 lg:bottom-6 lg:left-auto lg:right-6 lg:max-w-md z-50">
      <AlertBanner tone={tone} onDismiss={onDismiss} className="shadow-lg">
        {message}
      </AlertBanner>
    </div>
  );
}
