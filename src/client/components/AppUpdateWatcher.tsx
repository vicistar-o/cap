import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { RefreshCw, X } from "lucide-react";
import {
  applyPendingUpdateIfSafe,
  checkForAppUpdate,
  dismissPendingUpdate,
  forceApplyUpdate,
  subscribePendingUpdate,
  type PendingAppUpdate,
} from "../lib/appUpdater";

export function AppUpdateWatcher() {
  const location = useLocation();
  const [pendingUpdate, setPendingUpdate] = useState<PendingAppUpdate | null>(null);

  useEffect(() => {
    return subscribePendingUpdate(setPendingUpdate);
  }, []);

  useEffect(() => {
    if (applyPendingUpdateIfSafe()) {
      return;
    }
    void checkForAppUpdate();
  }, [location.pathname, location.search]);

  if (!pendingUpdate) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50"
    >
      <div className="card-raised border-emerald-deep/30 bg-paper-warm p-4 flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0 mt-0.5">
          <RefreshCw className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <div className="font-semibold text-sm text-ink">App update ready</div>
            <p className="text-xs text-ink-muted leading-snug">
              We&apos;ll load the latest version once you finish here.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={forceApplyUpdate}
              className="btn-primary btn-sm text-xs px-3 py-1.5 min-h-[36px]"
            >
              Update now
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissPendingUpdate}
          aria-label="Dismiss update notification"
          className="text-ink-muted hover:text-ink p-1 rounded-lg cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
