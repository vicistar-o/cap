import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { SealMark } from "../SealMark";

export function Skeleton({ className = "h-6 w-full" }: { className?: string }) {
  return <div className={`bg-sand animate-pulse rounded-xl ${className}`} aria-hidden="true" />;
}

export function PageLoadingSkeleton({
  message = "Loading...",
  subtitle = "Just a moment…",
}: {
  message?: string;
  subtitle?: string;
}) {
  return (
    <div
      className="min-h-[calc(100dvh-80px)] flex flex-col items-center justify-center px-6 py-12 text-center"
      style={{
        background:
          "radial-gradient(ellipse 75% 42% at 50% 24%, rgba(14, 75, 58, 0.055), transparent 70%), radial-gradient(ellipse 65% 38% at 50% 82%, rgba(182, 134, 44, 0.065), transparent 70%)",
      }}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={message}
    >
      <div className="w-full max-w-xs flex flex-col items-center gap-5 animate-step-in">
        <div className="relative flex items-center justify-center w-[78px] h-[78px]">
          <div
            className="absolute inset-0 rounded-full border-[2.5px] border-emerald-deep/15 border-t-emerald-deep animate-spin"
            aria-hidden="true"
          />
          <SealMark size={44} variant="gold" />
        </div>

        <div className="space-y-1.5">
          <p className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep leading-snug">
            {message}
          </p>
          {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
        </div>

        <div className="w-36 h-1 rounded-full bg-sand overflow-hidden" aria-hidden="true">
          <div className="w-1/2 h-full rounded-full bg-gradient-to-r from-emerald-deep via-gold to-emerald-deep animate-loading-bar" />
        </div>
      </div>
    </div>
  );
}

export function ErrorRetryState({
  title = "We could not load this page",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
      <div className="w-14 h-14 rounded-2xl bg-crimson-soft text-crimson flex items-center justify-center mx-auto">
        <AlertCircle className="w-7 h-7" />
      </div>
      <h2 className="font-display text-2xl font-semibold text-ink">{title}</h2>
      <p className="text-base text-ink-muted">{message}</p>
      <button type="button" onClick={onRetry} className="btn-primary">
        <RefreshCw className="w-4 h-4" />
        Try Again
      </button>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center space-y-3">
      {icon && <div className="text-ink-muted flex justify-center">{icon}</div>}
      <div className="font-semibold text-lg text-ink">{title}</div>
      <p className="text-sm text-ink-muted max-w-md mx-auto">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
