import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SystemConfigBundle } from "../../shared/types";
import { apiFetch } from "../lib/api";
import { syncMetaPixelConfig } from "../lib/metaPixel";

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
  const [config, setConfig] = useState<SystemConfigBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refreshConfig = useCallback(async () => {
    try {
      const res = await apiFetch<SystemConfigBundle>("/api/public/config");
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
  }, []);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  return (
    <ConfigContext.Provider value={{ config, loading, error, refreshConfig }}>
      {children}
    </ConfigContext.Provider>
  );
}

export function useSystemConfig(): ConfigContextValue {
  return useContext(ConfigContext);
}
