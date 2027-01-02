import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { MemberMe } from "../../shared/types";
import { ApiError, apiFetch, setUnauthorizedHandler } from "../lib/api";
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
  const memberRef = useRef<MemberMe | null>(null);

  useEffect(() => {
    memberRef.current = member;
  }, [member]);

  const refreshMember = useCallback(async () => {
    try {
      const res = await apiFetch<{ member: MemberMe | null }>("/api/auth/me");
      memberRef.current = res.member;
      setMember(res.member);
      return res.member;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        memberRef.current = null;
        setMember(null);
        return null;
      }
      // Preserve existing member state on transient network (status 0) or 5xx errors
      return memberRef.current;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<{ member: MemberMe | null }>("/api/auth/me")
      .then((res) => {
        if (!cancelled) {
          memberRef.current = res.member;
          setMember(res.member);
        }
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiError && err.status === 401) {
          memberRef.current = null;
          setMember(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    setUnauthorizedHandler(() => {
      memberRef.current = null;
      setMember(null);
    });
    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
    };
  }, []);

  // Re-verify session when returning to a backgrounded tab (catches logout-all / expired cookies)
  // or restoring from bfcache (iOS Safari / WebKit)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshMember();
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        void refreshMember();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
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
