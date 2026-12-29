import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, SlidersHorizontal, Users } from "lucide-react";
import { sanitizeUserErrorMessage } from "../../../shared/errors";
import type { TelemetryInsightsResponse } from "../../../shared/telemetry";
import { AdminLayout } from "../../layouts/AdminLayout";
import { FunnelInsightsPanel } from "../../components/admin/FunnelInsightsPanel";
import { ToastBanner } from "../../components/ui/AlertBanner";
import { ErrorRetryState, PageLoadingSkeleton } from "../../components/ui/AsyncState";
import { apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";

export function TelemetryPage() {
  const [windowDays, setWindowDays] = useState<number | null>(30);
  const [data, setData] = useState<TelemetryInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const fetchInsights = useCallback(
    async (days: number | null, mode: "initial" | "refresh" = "refresh") => {
      if (mode === "initial") setLoading(true);
      else setRefreshing(true);
      setLoadError(null);
      try {
        const query = days !== null ? `?days=${encodeURIComponent(String(days))}` : "";
        const res = await apiFetch<TelemetryInsightsResponse>(`/api/operator/telemetry/insights${query}`);
        setData(res);
      } catch (err) {
        const safe = sanitizeUserErrorMessage(
          err instanceof Error ? err.message : "",
          "We could not load funnel insights right now. Please try again in a moment.",
        );
        if (mode === "initial" || !data) {
          setLoadError(safe);
        } else {
          setToast({ tone: "error", text: safe });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [data],
  );

  useEffect(() => {
    let cancelled = false;
    const query = windowDays !== null ? `?days=${encodeURIComponent(String(windowDays))}` : "";
    void apiFetch<TelemetryInsightsResponse>(`/api/operator/telemetry/insights${query}`)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const safe = sanitizeUserErrorMessage(
            err instanceof Error ? err.message : "",
            "We could not load funnel insights right now. Please try again in a moment.",
          );
          setLoadError(safe);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [windowDays]);

  const handleWindowChange = (days: number | null) => {
    triggerHaptic("light");
    if (days !== windowDays) {
      setRefreshing(true);
      setLoadError(null);
    }
    setWindowDays(days);
  };

  const handleRefresh = () => {
    triggerHaptic("light");
    void fetchInsights(windowDays, data ? "refresh" : "initial");
  };

  return (
    <AdminLayout
      activeRoute="telemetry"
      pageTitle="Funnel Insights"
      headerRight={
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || loading}
          aria-label="Refresh funnel insights"
          className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep hover:bg-emerald-soft disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      }
    >
      <ToastBanner
        tone={toast?.tone ?? "success"}
        message={toast?.text ?? null}
        onDismiss={() => setToast(null)}
      />

      {loading && !data ? (
        <PageLoadingSkeleton message="Loading funnel insights..." subtitle="Aggregating activation steps and dwell times…" />
      ) : loadError && !data ? (
        <ErrorRetryState
          title="Could not load funnel insights"
          message={loadError}
          onRetry={() => void fetchInsights(windowDays, "initial")}
        />
      ) : data ? (
        <div className="space-y-6 animate-step-in">
          {/* Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1 max-w-[65ch]">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-ink">
                Activation Telemetry
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep leading-tight">
                Funnel &amp; Activation Insights
              </h1>
              <p className="text-sm sm:text-base text-ink-muted">
                See where members move quickly, where they pause, and which steps need attention.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link to="/operator/users" className="btn-secondary btn-sm">
                <Users className="w-4 h-4" />
                Browse Members
              </Link>
              <Link to="/operator/config" className="btn-secondary btn-sm">
                <SlidersHorizontal className="w-4 h-4" />
                Flow Settings
              </Link>
            </div>
          </div>

          {loadError && (
            <div className="rounded-xl border border-crimson-border bg-crimson-soft px-4 py-3 text-sm font-medium text-crimson">
              {loadError}
            </div>
          )}

          {/* Main Funnel Insights Visualization */}
          <FunnelInsightsPanel
            data={data}
            windowDays={windowDays}
            onWindowChange={handleWindowChange}
            onRefresh={handleRefresh}
            refreshing={refreshing}
          />
        </div>
      ) : null}
    </AdminLayout>
  );
}
