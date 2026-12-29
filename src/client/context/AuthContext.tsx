import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { MemberMe } from "../../shared/types";
import { apiFetch, setUnauthorizedHandler } from "../lib/api";
import { resetTelemetrySession } from "../lib/telemetry";

interface AuthContextValue {
  member: MemberMe | null;
  loading: boolean;
  refreshMember: () => Promise<MemberMe | null>;
  setMember: React.Dispatch<React.SetStateAction<MemberMe | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [member, setMember] = useState<MemberMe | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMember = useCallback(async () => {
    try {
      const res = await apiFetch<{ member: MemberMe | null }>("/api/auth/me");
      setMember(res.member);
      return res.member;
    } catch {
      setMember(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<{ member: MemberMe | null }>("/api/auth/me")
      .then((res) => {
        if (!cancelled) setMember(res.member);
      })
      .catch(() => {
        if (!cancelled) setMember(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    setUnauthorizedHandler(() => {
      setMember(null);
    });
    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
    };
  }, []);

  // Re-verify session when returning to a backgrounded tab (catches logout-all / expired cookies)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshMember();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshMember]);

  const logout = useCallback(async () => {
    try {
      await resetTelemetrySession();
      await apiFetch("/api/auth/logout", { method: "POST" });
    } finally {
      setMember(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ member, loading, refreshMember, setMember, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
