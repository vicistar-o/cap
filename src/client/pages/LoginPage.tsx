import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { normalizeNigerianPhone } from "../../shared/phone";
import { NigerianPhoneInput } from "../components/NigerianPhoneInput";
import { PasswordInput } from "../components/PasswordInput";
import { SealMark } from "../components/SealMark";
import { AlertBanner } from "../components/ui/AlertBanner";
import { useAuth } from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";
import { getJoinHref, useStoredReferralCode } from "../lib/referral";
import { triggerHaptic } from "../lib/haptics";
import { getSafeRedirectPath } from "../lib/navigation";

export function LoginPage() {
  const { setMember } = useAuth();
  const storedRef = useStoredReferralCode();
  const [searchParams] = useSearchParams();
  const safeNext = getSafeRedirectPath(searchParams.get("next"), "/dashboard");

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    triggerHaptic("medium");
    try {
      const canonicalPhone = normalizeNigerianPhone(phone) ?? phone.trim();
      const res = await apiFetch<{ ok: boolean; member: Parameters<typeof setMember>[0] }>("/api/auth/login", {
        body: { phone: canonicalPhone, password },
      });
      triggerHaptic("success");
      setMember(res.member);
      navigate(safeNext, { replace: true });
    } catch (err) {
      triggerHaptic("error");
      setError(err instanceof ApiError ? err.message : "Could not sign in. Please check your phone number and password.");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-76px)] flex flex-col items-center justify-start sm:justify-center px-4 py-8 sm:py-12 pb-14">
      <div className="w-full max-w-[420px] rounded-[26px] border border-border-warm bg-paper shadow-[0_22px_52px_-26px_rgba(14,75,58,0.22)] p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="flex justify-center">
            <SealMark size={46} />
          </div>
          <h1 className="font-display text-3xl font-semibold text-emerald-deep tracking-tight">Welcome Back</h1>
          <p className="text-sm text-ink-muted">Enter your phone number and password to open your account.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-ink" htmlFor="loginPhone">
              Your phone number
            </label>
            <NigerianPhoneInput
              id="loginPhone"
              value={phone}
              onChange={(next) => {
                setPhone(next);
                if (error) setError(null);
              }}
              helperText=""
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-ink" htmlFor="loginPassword">
                Your password
              </label>
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="inline-flex items-center gap-1 rounded-full border border-border-warm bg-paper px-3 py-1 text-xs font-semibold text-emerald-deep hover:border-emerald-deep/50 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <PasswordInput
              id="loginPassword"
              value={password}
              onChange={(next) => {
                setPassword(next);
                if (error) setError(null);
              }}
              showAll={showPassword}
              autoComplete="current-password"
              enterKeyHint="done"
              required
              placeholder="Type your password"
            />
          </div>

          <div className="flex justify-end">
            <Link
              to={phone.trim() ? `/forgot-password?phone=${encodeURIComponent(phone.trim())}` : "/forgot-password"}
              className="text-sm font-semibold text-emerald-deep underline underline-offset-4"
            >
              Forgot your password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={busy || !normalizeNigerianPhone(phone) || password.length < 4}
            className="btn-primary w-full btn-lg"
          >
            {busy ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                <span>Signing you in…</span>
              </>
            ) : (
              <>
                <span>Sign In to My Account</span>
                <ArrowRight className="w-5 h-5 shrink-0" />
              </>
            )}
          </button>

          <div className="text-center text-sm text-ink-muted pt-3 border-t border-sand space-y-2">
            <p>
              New here?{" "}
              <Link to={getJoinHref(storedRef, false)} className="text-emerald-deep font-semibold underline underline-offset-4">
                Create your account
              </Link>
            </p>
            <p className="text-xs">
              <Link to="/privacy" className="hover:text-emerald-deep underline underline-offset-2">
                Privacy Policy
              </Link>
              {" · "}
              <Link to="/terms" className="hover:text-emerald-deep underline underline-offset-2">
                Terms of Participation
              </Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
