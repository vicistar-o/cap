import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { formatNigerianPhone, normalizeNigerianPhone } from "../../shared/phone";
import { NigerianPhoneInput } from "../components/NigerianPhoneInput";
import { PasswordInput } from "../components/PasswordInput";
import { BirthMonthStep, BirthYearStep } from "../components/signup/BirthDatePicker";
import { AlertBanner } from "../components/ui/AlertBanner";
import { useAuth } from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";
import {
  createFlowHistoryLadder,
  registerCapturePopHandler,
  type FlowHistoryLadder,
} from "../lib/historyGuard";
import { triggerHaptic } from "../lib/haptics";

type ResetStep = "phone" | "birthYear" | "birthMonth" | "password";

const STEPS: ResetStep[] = ["phone", "birthYear", "birthMonth", "password"];

const STEP_META: Record<ResetStep, { eyebrow: string; title: string; subtitle: string }> = {
  phone: {
    eyebrow: "Step 1 · Your phone",
    title: "Reset your password",
    subtitle: "Enter the phone number you used when creating your account.",
  },
  birthYear: {
    eyebrow: "Step 2 · Year born",
    title: "What year were you born?",
    subtitle: "Enter the 4-digit birth year you used when you signed up.",
  },
  birthMonth: {
    eyebrow: "Step 3 · Month born",
    title: "Which month were you born?",
    subtitle: "Tap the month of your birthday that you saved before.",
  },
  password: {
    eyebrow: "Last step · New password",
    title: "Choose a new password",
    subtitle: "Pick a simple word or number you will remember each time.",
  },
};

export function ForgotPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setMember } = useAuth();

  const [step, setStep] = useState<ResetStep>("phone");
  const [phone, setPhone] = useState(searchParams.get("phone") || "");
  const [birthYearInput, setBirthYearInput] = useState("");
  const [birthMonth, setBirthMonth] = useState<number | null>(null);
  const birthYear = birthYearInput.length === 4 ? Number(birthYearInput) : null;

  const [resetToken, setResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const ladderRef = useRef<FlowHistoryLadder | null>(null);
  const exitingRef = useRef(false);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const busyRef = useRef(false);
  const stepIndex = STEPS.indexOf(step);
  const liveStepIdxRef = useRef(stepIndex);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    liveStepIdxRef.current = stepIndex;
  }, [stepIndex]);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  // Android hardware Back button steps back one step cleanly without wiping form state or resetToken
  useEffect(() => {
    const ladder = createFlowHistoryLadder("capResetGuard");
    ladderRef.current = ladder;

    const unregister = registerCapturePopHandler(() => {
      const idx = liveStepIdxRef.current;
      if (submittingRef.current || busyRef.current) {
        ladder.rearmCurrent(STEPS[idx]);
        return true;
      }
      if (idx > 0) {
        const prevIdx = idx - 1;
        liveStepIdxRef.current = prevIdx;
        triggerHaptic("light");
        setError(null);
        setStep(STEPS[prevIdx]);
        return true;
      }
      return false;
    }, 80);

    return () => {
      unregister();
      ladder.destroy();
      if (ladderRef.current === ladder) {
        ladderRef.current = null;
      }
    };
  }, []);

  const advanceToStep = useCallback((nextStep: ResetStep) => {
    const nextIdx = STEPS.indexOf(nextStep);
    if (nextIdx > liveStepIdxRef.current) {
      ladderRef.current?.pushStep(nextStep);
    }
    liveStepIdxRef.current = nextIdx;
    setStep(nextStep);
  }, []);

  const jumpToPhoneStep = useCallback(() => {
    const currentIdx = liveStepIdxRef.current;
    if (currentIdx > 0) {
      void ladderRef.current?.popSilent(currentIdx);
    }
    liveStepIdxRef.current = 0;
    setStep("phone");
  }, []);

  const handleExitNavigate = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      e.preventDefault();
      if (exitingRef.current) return;
      exitingRef.current = true;
      void (async () => {
        try {
          await ladderRef.current?.unwindToBase();
          if (mountedRef.current) {
            navigate(to);
          }
        } finally {
          exitingRef.current = false;
        }
      })();
    },
    [navigate],
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (step === "password") {
      const t = window.setTimeout(() => passwordInputRef.current?.focus({ preventScroll: true }), 40);
      return () => window.clearTimeout(t);
    }
  }, [step]);

  const handlePhoneContinue = () => {
    if (!normalizeNigerianPhone(phone)) {
      setError("Please enter a valid Nigerian phone number (like 0803 123 4567).");
      return;
    }
    triggerHaptic("medium");
    setError(null);
    // Advance locally without checking the server so we never reveal whether a phone number exists
    advanceToStep("birthYear");
  };

  const handleVerifyDob = async () => {
    const canonicalPhone = normalizeNigerianPhone(phone);
    if (!canonicalPhone) {
      jumpToPhoneStep();
      setError("Please enter a valid Nigerian phone number.");
      return;
    }
    if (!birthYear || !birthMonth) {
      setError("Please enter your birth year and birth month.");
      return;
    }

    setError(null);
    busyRef.current = true;
    setBusy(true);
    let pushedPasswordCushion = false;
    if (ladderRef.current) {
      // Push synchronously inside the click gesture before the async call expires user activation
      ladderRef.current.pushStep("password");
      pushedPasswordCushion = true;
    }
    try {
      const res = await apiFetch<{ ok: boolean; resetToken: string }>("/api/auth/forgot-password/verify", {
        body: {
          phone: canonicalPhone,
          birthYear,
          birthMonth,
        },
      });
      if (!mountedRef.current) return;
      triggerHaptic("success");
      setResetToken(res.resetToken);
      liveStepIdxRef.current = STEPS.indexOf("password");
      setStep("password");
    } catch (err) {
      if (!mountedRef.current) return;
      if (pushedPasswordCushion && ladderRef.current && ladderRef.current.getDepth() > 2) {
        void ladderRef.current.popSilent(1);
      }
      triggerHaptic("error");
      setError(
        err instanceof ApiError
          ? err.message
          : "Those details do not match our records. Please check your phone number, birth year, and birth month.",
      );
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    if (!resetToken) {
      jumpToPhoneStep();
      setError("Please verify your details again to set a new password.");
      return;
    }
    if (newPassword.length < 4) {
      setError("Please choose a password with at least 4 letters or numbers.");
      return;
    }

    setError(null);
    submittingRef.current = true;
    busyRef.current = true;
    let pushedSubmittingCushion = false;
    if (ladderRef.current) {
      ladderRef.current.pushStep("submitting");
      pushedSubmittingCushion = true;
    }
    setBusy(true);
    triggerHaptic("medium");

    try {
      const res = await apiFetch<{ ok: boolean; member: Parameters<typeof setMember>[0] }>(
        "/api/auth/forgot-password/reset",
        {
          body: { resetToken, newPassword },
        },
      );
      triggerHaptic("success");
      await ladderRef.current?.unwindToBase();
      if (!mountedRef.current) return;
      setMember(res.member);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      submittingRef.current = false;
      busyRef.current = false;
      if (!mountedRef.current) return;
      triggerHaptic("error");
      const msg = err instanceof ApiError ? err.message : "Could not update your password. Please try again.";
      setError(msg);
      if (err instanceof ApiError && err.status === 400 && msg.toLowerCase().includes("expired")) {
        setResetToken(null);
        if (ladderRef.current && ladderRef.current.getDepth() > 0) {
          void ladderRef.current.popSilent(ladderRef.current.getDepth());
        }
        liveStepIdxRef.current = 0;
        setStep("phone");
      } else if (pushedSubmittingCushion && ladderRef.current && ladderRef.current.getDepth() > liveStepIdxRef.current) {
        void ladderRef.current.popSilent(1);
      }
      setBusy(false);
    }
  };

  const handleBack = () => {
    triggerHaptic("light");
    setError(null);
    const prevIdx = liveStepIdxRef.current - 1;
    if (prevIdx >= 0) {
      liveStepIdxRef.current = prevIdx;
      setStep(STEPS[prevIdx]);
      void ladderRef.current?.popSilent(1);
    }
  };

  const meta = STEP_META[step];
  const passwordReady = newPassword.length >= 4;

  return (
    <div className="min-h-[calc(100vh-76px)] flex flex-col items-center justify-start sm:justify-center px-4 py-5 sm:py-10 pb-14">
      <div className="w-full max-w-[440px] rounded-[26px] border border-border-warm bg-paper shadow-[0_22px_52px_-26px_rgba(14,75,58,0.22)] overflow-hidden">
        {/* Top bar */}
        <div className="px-4 sm:px-6 pt-4 pb-3.5 border-b border-border-warm bg-paper-warm space-y-3">
          <div className="flex items-center justify-between gap-2">
            {stepIndex > 0 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-warm bg-paper px-3 py-1.5 text-xs font-semibold text-ink hover:border-emerald-deep/40 active:scale-95 transition-all min-h-[36px] shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                Back
              </button>
            ) : (
              <Link
                to="/login"
                onClick={(e) => handleExitNavigate(e, "/login")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-warm bg-paper px-3 py-1.5 text-xs font-semibold text-ink hover:border-emerald-deep/40 min-h-[36px] shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                Sign in
              </Link>
            )}

            <span className="inline-flex items-center rounded-full border border-border-gold bg-gold-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-gold-ink num shrink-0">
              Step {stepIndex + 1} of {STEPS.length}
            </span>
          </div>

          <div
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={stepIndex + 1}
          >
            {STEPS.map((s, idx) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-colors duration-300 ${
                  idx <= stepIndex
                    ? idx === stepIndex
                      ? "bg-gold"
                      : "bg-emerald-deep"
                    : "bg-sand"
                }`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="px-4 sm:px-6 pt-5 pb-6 space-y-5">
          {step === "password" && phone && (
            <div className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2.5 text-sm leading-snug text-ink-body break-words">
              Verified for <strong className="text-emerald-deep num">{formatNigerianPhone(phone)}</strong>. Now pick a
              new password below.
            </div>
          )}

          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-ink">{meta.eyebrow}</p>
            <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight leading-snug text-emerald-deep">
              {meta.title}
            </h1>
            <p className="text-sm leading-relaxed text-ink-muted">{meta.subtitle}</p>
          </div>

          {error && (
            <div className="space-y-2">
              <AlertBanner tone="error">{error}</AlertBanner>
              {step === "birthMonth" && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    jumpToPhoneStep();
                  }}
                  className="text-xs font-semibold text-emerald-deep underline underline-offset-4 cursor-pointer"
                >
                  Change phone number or birth year
                </button>
              )}
            </div>
          )}

          {step === "phone" && (
            <div key="reset-phone" className="animate-step-in space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-ink" htmlFor="resetPhone">
                  Your Nigerian phone number
                </label>
                <NigerianPhoneInput
                  id="resetPhone"
                  value={phone}
                  autoFocus
                  onChange={(next) => {
                    setPhone(next);
                    if (error) setError(null);
                  }}
                  onEnter={handlePhoneContinue}
                  helperText=""
                />
              </div>

              <button
                type="button"
                disabled={!normalizeNigerianPhone(phone)}
                onClick={handlePhoneContinue}
                className="btn-primary w-full btn-lg"
              >
                Continue
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          )}

          {step === "birthYear" && (
            <div key="reset-birth-year" className="animate-step-in">
              <BirthYearStep
                yearInput={birthYearInput}
                onYearInputChange={(val) => {
                  setBirthYearInput(val);
                  if (error) setError(null);
                }}
                onContinue={() => {
                  setError(null);
                  advanceToStep("birthMonth");
                }}
                onBack={handleBack}
              />
            </div>
          )}

          {step === "birthMonth" && (
            <div key="reset-birth-month" className="animate-step-in">
              <BirthMonthStep
                year={birthYear}
                month={birthMonth}
                onMonthChange={(m) => {
                  setBirthMonth(m);
                  if (error) setError(null);
                }}
                onContinue={() => void handleVerifyDob()}
                onBack={handleBack}
                continueLabel="Continue"
                busy={busy}
              />
            </div>
          )}

          {step === "password" && (
            <form key="reset-password" onSubmit={handleResetSubmit} className="animate-step-in space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-ink" htmlFor="resetNewPassword">
                    New password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-full border border-border-warm bg-paper px-3 py-1 text-xs font-semibold text-emerald-deep hover:border-emerald-deep/50 cursor-pointer shrink-0"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <PasswordInput
                  inputRef={passwordInputRef}
                  id="resetNewPassword"
                  value={newPassword}
                  onChange={(next) => {
                    setNewPassword(next);
                    if (error) setError(null);
                  }}
                  showAll={showPassword}
                  autoFocus
                  autoComplete="new-password"
                  enterKeyHint="done"
                  placeholder="At least 4 letters or numbers"
                />
                {passwordReady ? (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-deep">
                    <Check className="w-3.5 h-3.5 stroke-[3]" /> Password ready
                  </p>
                ) : (
                  <p className="text-xs text-ink-muted">Use at least 4 letters or numbers.</p>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBack}
                  className="btn-secondary shrink-0 px-4 whitespace-nowrap"
                >
                  <ArrowLeft className="w-5 h-5" /> Back
                </button>
                <button
                  type="submit"
                  disabled={busy || !passwordReady}
                  className="btn-gold flex-1 btn-lg whitespace-nowrap"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                      <span>Saving new password…</span>
                    </>
                  ) : (
                    <>
                      <span>Save New Password</span>
                      <ArrowRight className="w-5 h-5 shrink-0" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-2 text-center">
        <p className="text-sm text-ink-muted">
          Remembered your password?{" "}
          <Link
            to="/login"
            onClick={(e) => handleExitNavigate(e, "/login")}
            className="font-semibold text-emerald-deep underline underline-offset-4"
          >
            Sign in
          </Link>
        </p>
        <p className="text-xs text-ink-muted">
          <Link
            to="/privacy"
            onClick={(e) => handleExitNavigate(e, "/privacy")}
            className="hover:text-emerald-deep underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          {" · "}
          <Link
            to="/terms"
            onClick={(e) => handleExitNavigate(e, "/terms")}
            className="hover:text-emerald-deep underline underline-offset-2"
          >
            Terms of Participation
          </Link>
        </p>
      </div>
    </div>
  );
}
