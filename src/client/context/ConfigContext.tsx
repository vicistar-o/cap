import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { MetaTrackingPublicConfig } from "../../shared/meta";
import type { SystemConfigBundle } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { syncMetaPixelConfig } from "../lib/metaPixel";
import { useAuth } from "./AuthContext";

interface ConfigContextValue {
  config: SystemConfigBundle | null;
  loading: boolean;
  error: boolean;
  refreshConfig: () => Promise<SystemConfigBundle | null>;
}

const ConfigContext = createContext<ConfigContextValue>({
  config: null,
  loading: true,
  error: false,
  refreshConfig: async () => null,
});

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const { member, loading: authLoading } = useAuth();
  const [config, setConfig] = useState<SystemConfigBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refreshConfig = useCallback(async () => {
    if (!member) {
      setConfig(null);
      // Cold public visitors already receive Meta bootstrap via window.__CAP_META__.
      // Only call /api/public/config if that inline bootstrap is absent.
      if (typeof window !== "undefined" && !window.__CAP_META__) {
        try {
          const pub = await apiFetch<{ metaTracking: MetaTrackingPublicConfig }>("/api/public/config");
          syncMetaPixelConfig(pub.metaTracking);
        } catch {
          // Non-fatal on cold public pages
        }
      }
      setLoading(false);
      return null;
    }

    setLoading(true);
    try {
      const res = await apiFetch<SystemConfigBundle>("/api/member/config");
      setConfig(res);
      syncMetaPixelConfig(res.metaTracking);
      setError(false);
      return res;
    } catch {
      setError(true);
      return null;
    } finally {
      setLoading(false);
    }
  }, [member]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    async function loadInitialConfig() {
      if (!member) {
        if (!cancelled) setConfig(null);
        if (typeof window !== "undefined" && !window.__CAP_META__) {
          try {
            const pub = await apiFetch<{ metaTracking: MetaTrackingPublicConfig }>("/api/public/config");
            if (!cancelled) {
              syncMetaPixelConfig(pub.metaTracking);
            }
          } catch {
            // Non-fatal on cold public pages
          }
        }
        if (!cancelled) setLoading(false);
        return;
      }

      try {
        const res = await apiFetch<SystemConfigBundle>("/api/member/config");
        if (!cancelled) {
          setConfig(res);
          syncMetaPixelConfig(res.metaTracking);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialConfig();
    return () => {
      cancelled = true;
    };
  }, [authLoading, member]);

  return (
    <ConfigContext.Provider value={{ config, loading, error, refreshConfig }}>
      {children}
    </ConfigContext.Provider>
  );
}

export function useSystemConfig(): ConfigContextValue {
  return useContext(ConfigContext);
}
