import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Eye, EyeOff, Handshake, Loader2, X } from "lucide-react";
import { sanitizeReferralCode } from "../../shared/format";
import { getMonthShortLabel, getTimeGreeting } from "../../shared/nigeria";
import { formatNigerianPhone, normalizeNigerianPhone } from "../../shared/phone";
import type { MemberMe } from "../../shared/types";
import { NigerianPhoneInput } from "../components/NigerianPhoneInput";
import { PasswordInput } from "../components/PasswordInput";
import { BirthMonthStep, BirthYearStep } from "../components/signup/BirthDatePicker";
import { GenderPicker, type GenderOption } from "../components/signup/GenderPicker";
import { StatePicker } from "../components/signup/StatePicker";
import { SealMark } from "../components/SealMark";
import { AlertBanner } from "../components/ui/AlertBanner";
import { useAuth } from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";
import {
  createFlowHistoryLadder,
  registerCapturePopHandler,
  type FlowHistoryLadder,
} from "../lib/historyGuard";
import { triggerHaptic } from "../lib/haptics";
import { getMetaAttributionPayload } from "../lib/metaAttribution";
import {
  setMetaAdvancedMatching,
  trackMetaCompleteRegistration,
  trackMetaLead,
} from "../lib/metaPixel";
import {
  clearStoredReferralCode,
  clearStoredReferralCodeIfMatches,
  getStoredReferralCode,
  setStoredReferralCode,
} from "../lib/referral";

type SignUpStep = "gender" | "name" | "birthYear" | "birthMonth" | "state" | "phone" | "password";

const STEPS: SignUpStep[] = ["gender", "name", "birthYear", "birthMonth", "state", "phone", "password"];

const STEP_META: Record<SignUpStep, { eyebrow: string; title: string; subtitle: string }> = {
  gender: {
    eyebrow: "Step 1 · About you",
    title: "Are you a woman or a man?",
    subtitle: "So we can greet you with respect every time you visit.",
  },
  name: {
    eyebrow: "Step 2 · Your name",
    title: "What should we call you?",
    subtitle: "Type your first name or the name people know you by.",
  },
  birthYear: {
    eyebrow: "Step 3 · Year born",
    title: "What year were you born?",
    subtitle: "Type the 4 numbers of the year you were born, like 1984.",
  },
  birthMonth: {
    eyebrow: "Step 4 · Month born",
    title: "Which month were you born?",
    subtitle: "Tap the month of your birthday below.",
  },
  state: {
    eyebrow: "Step 5 · Your state",
    title: "Which state do you live in?",
    subtitle: "Find your state below and tap it.",
  },
  phone: {
    eyebrow: "Step 6 · Your phone",
    title: "What is your phone number?",
    subtitle: "You will use this number to sign in — simple and direct.",
  },
  password: {
    eyebrow: "Last step · Your password",
    title: "Create a password",
    subtitle: "Pick a simple word or number you will remember each time.",
  },
};

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setMember } = useAuth();

  const urlRef = sanitizeReferralCode(searchParams.get("ref") || searchParams.get("referral"));
  const initialRef = urlRef || getStoredReferralCode();

  const [step, setStep] = useState<SignUpStep>("gender");
  const [gender, setGender] = useState<GenderOption | null>(null);
  const [fullName, setFullName] = useState("");
  const [birthYearInput, setBirthYearInput] = useState("");
  const [birthMonth, setBirthMonth] = useState<number | null>(null);
  const birthYear = birthYearInput.length === 4 ? Number(birthYearInput) : null;
  const [stateOfResidence, setStateOfResidence] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);

  const [referralCode, setReferralCode] = useState(initialRef);
  const [userEditedRef, setUserEditedRef] = useState(false);
  const [showRefInput, setShowRefInput] = useState(Boolean(initialRef));
  const [refLookup, setRefLookup] = useState<{
    status: "idle" | "checking" | "valid" | "invalid";
    queriedCode: string;
    referrer: { referralCode: string; displayName: string; city: string } | null;
  }>({ status: "idle", queriedCode: "", referrer: null });

  const [busy, setBusy] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<"idle" | "creating" | "ready">("idle");
  const [submitStage, setSubmitStage] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const ladderRef = useRef<FlowHistoryLadder | null>(null);
  const exitingRef = useRef(false);
  const mountedRef = useRef(true);
  const leadTrackedRef = useRef(false);
  const submitPhaseRef = useRef<"idle" | "creating" | "ready">("idle");
  const stageTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const navTimerRef = useRef<number | null>(null);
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
    submitPhaseRef.current = submitPhase;
  }, [submitPhase]);
  const clearSubmitTimers = useCallback(() => {
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
  }, []);
  useEffect(() => clearSubmitTimers, [clearSubmitTimers]);
  const submittingRef = useRef(false);

  const greeting = useMemo(() => getTimeGreeting(), []);

  // Scroll the active card's primary action button into view cleanly on mobile after selection
  const scrollToActionButton = useCallback((delay = 140) => {
    window.setTimeout(() => {
      const card = cardRef.current;
      if (!card) return;
      const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>("button"));
      const cta = buttons.reverse().find((b) => {
        const txt = b.innerText.toLowerCase();
        return b.type === "submit" || txt.includes("continue") || txt.includes("finish");
      });
      if (!cta) return;
      const rect = cta.getBoundingClientRect();
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop || 0;
      const targetY = scrollTop + rect.bottom - window.innerHeight + 36;
      if (targetY > scrollTop) {
        window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
      }
    }, delay);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (step === "name") {
      const t = window.setTimeout(() => nameInputRef.current?.focus({ preventScroll: true }), 40);
      return () => window.clearTimeout(t);
    }
    if (step === "password") {
      const t = window.setTimeout(() => passwordInputRef.current?.focus({ preventScroll: true }), 40);
      return () => window.clearTimeout(t);
    }
  }, [step]);

  // Android hardware Back button steps back one step using a gesture-backed history ladder
  useEffect(() => {
    const ladder = createFlowHistoryLadder("capSignupGuard");
    ladderRef.current = ladder;

    const unregister = registerCapturePopHandler(() => {
      const idx = liveStepIdxRef.current;
      if (submitPhaseRef.current !== "idle") {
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

  const advanceToStep = useCallback((nextStep: SignUpStep) => {
    const nextIdx = STEPS.indexOf(nextStep);
    if (nextIdx > liveStepIdxRef.current) {
      ladderRef.current?.pushStep(nextStep);
    }
    liveStepIdxRef.current = nextIdx;
    setStep(nextStep);
  }, []);

  const jumpToStep = useCallback((targetStep: SignUpStep) => {
    const targetIdx = STEPS.indexOf(targetStep);
    const currentIdx = liveStepIdxRef.current;
    if (targetIdx < currentIdx) {
      void ladderRef.current?.popSilent(currentIdx - targetIdx);
    } else if (targetIdx > currentIdx) {
      ladderRef.current?.pushStep(targetStep);
    }
    liveStepIdxRef.current = targetIdx;
    setStep(targetStep);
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

  // Derive active referral code/visibility from URL unless user explicitly edited/cleared the input
  const effectiveReferralCode = userEditedRef ? referralCode : urlRef || referralCode;
  const effectiveShowRefInput = showRefInput || (!userEditedRef && Boolean(urlRef));
  const cleanReferralCode = sanitizeReferralCode(effectiveReferralCode);
  useEffect(() => {
    if (cleanReferralCode.length < 3) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setRefLookup({ status: "checking", queriedCode: cleanReferralCode, referrer: null });
      void apiFetch<{ referralCode: string; displayName: string; city: string }>(
        `/api/public/referral/${encodeURIComponent(cleanReferralCode)}`,
      )
        .then((res) => {
          if (!cancelled) {
            setStoredReferralCode(res.referralCode, { verified: true });
            setRefLookup({ status: "valid", queriedCode: cleanReferralCode, referrer: res });
          }
        })
        .catch(() => {
          if (!cancelled) {
            clearStoredReferralCodeIfMatches(cleanReferralCode);
            setRefLookup({ status: "invalid", queriedCode: cleanReferralCode, referrer: null });
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cleanReferralCode]);

  const activeReferrerPreview =
    refLookup.status === "valid" && refLookup.queriedCode === cleanReferralCode ? refLookup.referrer : null;
  const isInvalidReferral =
    refLookup.status === "invalid" && refLookup.queriedCode === cleanReferralCode && cleanReferralCode.length >= 3;
  const isCheckingReferral =
    cleanReferralCode.length >= 3 && (refLookup.queriedCode !== cleanReferralCode || refLookup.status === "checking");

  const handleClearReferral = () => {
    triggerHaptic("light");
    setUserEditedRef(true);
    setReferralCode("");
    setRefLookup({ status: "idle", queriedCode: "", referrer: null });
    clearStoredReferralCode();
    if (error) setError(null);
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

  const handleNameContinue = () => {
    if (fullName.trim().length < 2) {
      setError("Please type your first name (at least 2 letters).");
      return;
    }
    triggerHaptic("medium");
    setError(null);
    advanceToStep("birthYear");
  };

  const handlePhoneContinue = () => {
    const normalized = normalizeNigerianPhone(phone);
    if (!normalized) {
      setError("Please check your phone number and type a valid Nigerian mobile number (like 0803 123 4567).");
      return;
    }
    triggerHaptic("medium");
    setError(null);
    advanceToStep("password");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    if (password.length < 4) {
      setError("Please choose a password with at least 4 letters or numbers.");
      return;
    }

    clearSubmitTimers();
    submittingRef.current = true;
    submitPhaseRef.current = "creating";
    let pushedSubmittingCushion = false;
    if (ladderRef.current) {
      ladderRef.current.pushStep("submitting");
      pushedSubmittingCushion = true;
    }
    setBusy(true);
    setSubmitPhase("creating");
    setSubmitStage(1);
    triggerHaptic("medium");
    const startedAt = Date.now();
    stageTimerRef.current = window.setTimeout(() => {
      setSubmitStage((prev) => (prev < 2 ? 2 : prev));
    }, 360);

    try {
      const canonicalPhone = normalizeNigerianPhone(phone) ?? phone.trim();
      const res = await apiFetch<{ ok: boolean; member: MemberMe }>("/api/auth/join", {
        body: {
          phone: canonicalPhone,
          password,
          fullName: fullName.trim(),
          gender,
          birthYear,
          birthMonth,
          stateOfResidence,
          cityState: stateOfResidence || "Nigeria",
          referralCode: cleanReferralCode || undefined,
          metaAttribution: getMetaAttributionPayload(),
        },
      });
      const remainingFloor = Math.max(0, 720 - (Date.now() - startedAt));
      finishTimerRef.current = window.setTimeout(() => {
        if (stageTimerRef.current !== null) {
          window.clearTimeout(stageTimerRef.current);
          stageTimerRef.current = null;
        }
        setSubmitStage(3);
        submitPhaseRef.current = "ready";
        setSubmitPhase("ready");
        triggerHaptic("success");
        clearStoredReferralCode();
        setMetaAdvancedMatching(res.member);
        trackMetaCompleteRegistration(res.member.id, res.member);
        navTimerRef.current = window.setTimeout(() => {
          void (async () => {
            await ladderRef.current?.unwindToBase();
            if (!mountedRef.current) return;
            setMember(res.member);
            navigate("/dashboard", { replace: true });
          })();
        }, 420);
      }, remainingFloor);
    } catch (err) {
      clearSubmitTimers();
      submittingRef.current = false;
      submitPhaseRef.current = "idle";
      if (pushedSubmittingCushion && ladderRef.current && ladderRef.current.getDepth() > liveStepIdxRef.current) {
        void ladderRef.current.popSilent(1);
      }
      triggerHaptic("error");
      setError(err instanceof ApiError ? err.message : "Could not create your account. Please try again.");
      setSubmitPhase("idle");
      setSubmitStage(1);
      setBusy(false);
    }
  };

  const meta = STEP_META[step];
  const displayFirstName = fullName.trim().split(/\s+/)[0] || "";
  const formattedMonth = getMonthShortLabel(birthMonth);
  const passwordReady = password.length >= 4;

  return (
    <div className="min-h-[calc(100vh-76px)] flex flex-col items-center justify-start sm:justify-center px-4 py-5 sm:py-10 pb-14">
      <div
        ref={cardRef}
        className="w-full max-w-[440px] rounded-[26px] border border-border-warm bg-paper shadow-[0_22px_52px_-26px_rgba(14,75,58,0.22)] overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-4 sm:px-6 pt-4 pb-3.5 border-b border-border-warm bg-paper-warm space-y-3">
          {submitPhase !== "idle" ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-border-emerald bg-emerald-soft px-3 py-1.5 text-xs font-semibold text-emerald-deep min-h-[36px]">
                  {submitPhase === "ready" ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  )}
                  <span>{submitPhase === "ready" ? "Account ready" : "Setting up"}</span>
                </div>

                <span className="inline-flex items-center rounded-full border border-border-emerald bg-emerald-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-deep shrink-0">
                  {submitPhase === "ready" ? "Done" : "Almost there"}
                </span>
              </div>

              <div
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}
                role="progressbar"
                aria-valuemin={1}
                aria-valuemax={STEPS.length}
                aria-valuenow={STEPS.length}
              >
                {STEPS.map((s) => (
                  <div key={s} className="h-1.5 rounded-full bg-emerald-deep transition-colors duration-300" />
                ))}
              </div>
            </>
          ) : (
            <>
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
                  <div className="inline-flex items-center gap-2 rounded-full border border-border-warm bg-paper px-3 py-1.5 text-xs font-semibold text-emerald-deep min-h-[36px]">
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-mid opacity-60 animate-ping" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-deep" />
                    </span>
                    <span>Ready to join</span>
                  </div>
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
            </>
          )}
        </div>

        {/* Single-step body */}
        {submitPhase !== "idle" ? (
          <div
            className="px-5 sm:px-7 py-10 text-center space-y-6 animate-step-in"
            role="status"
            aria-live="polite"
            aria-busy={submitPhase === "creating"}
          >
            <div className="relative mx-auto w-[84px] h-[84px] flex items-center justify-center">
              {submitPhase === "ready" ? (
                <div className="w-[84px] h-[84px] rounded-full bg-emerald-soft border-2 border-emerald-deep/30 flex items-center justify-center text-emerald-deep animate-step-in">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
              ) : (
                <>
                  <div
                    className="absolute inset-0 rounded-full border-[2.5px] border-gold/25 border-t-emerald-deep animate-spin"
                    aria-hidden="true"
                  />
                  <SealMark size={46} variant="gold" />
                </>
              )}
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-[26px] font-semibold text-emerald-deep leading-snug break-words">
                {submitPhase === "ready"
                  ? `Welcome in${displayFirstName ? `, ${displayFirstName}` : ""}`
                  : `Setting up your account${displayFirstName ? `, ${displayFirstName}` : ""}…`}
              </h1>
              <p className="text-sm text-ink-muted">
                {submitPhase === "ready"
                  ? "Opening your dashboard now…"
                  : "Please stay on this screen for a moment."}
              </p>
            </div>

            <div className="max-w-xs mx-auto rounded-2xl border border-border-warm bg-ivory/80 p-4 space-y-3 text-left text-sm">
              {[
                { idx: 1 as const, label: "Saving your details" },
                { idx: 2 as const, label: "Creating your member ID & invite code" },
                { idx: 3 as const, label: "Preparing your dashboard" },
              ].map((row) => {
                const done = submitPhase === "ready" || submitStage > row.idx;
                const active = submitPhase === "creating" && submitStage === row.idx;
                return (
                  <div
                    key={row.idx}
                    className={`flex items-center gap-3 transition-colors duration-200 ${
                      done
                        ? "text-emerald-deep font-semibold"
                        : active
                          ? "text-ink font-medium"
                          : "text-ink-muted/70"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-deep shrink-0" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 text-emerald-deep animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border-2 border-border-strong/60 shrink-0" />
                    )}
                    <span className="leading-snug">{row.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="w-36 h-1 rounded-full bg-sand overflow-hidden mx-auto" aria-hidden="true">
              {submitPhase === "ready" ? (
                <div className="w-full h-full rounded-full bg-emerald-deep transition-all duration-300" />
              ) : (
                <div className="w-1/2 h-full rounded-full bg-gradient-to-r from-emerald-deep via-gold to-emerald-deep animate-loading-bar" />
              )}
            </div>
          </div>
        ) : (
        <div className="px-4 sm:px-6 pt-5 pb-6 space-y-5">
          {activeReferrerPreview && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-soft/70 border border-border-emerald px-3 py-2 text-xs text-emerald-deep">
              <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                <Handshake className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Invited by {activeReferrerPreview.displayName} ({activeReferrerPreview.city})
                </span>
              </span>
              <span className="font-mono font-bold shrink-0">{activeReferrerPreview.referralCode}</span>
            </div>
          )}

          {step === "password" && (
            <div className="rounded-xl bg-ivory border border-border-warm px-3.5 py-2.5 text-sm leading-snug text-ink-body">
              Almost done, <strong className="text-emerald-deep">{fullName.trim()}</strong>
              {birthYear ? (
                <>
                  {" "}— born <span className="num">{formattedMonth ? `${formattedMonth} ` : ""}{birthYear}</span>
                </>
              ) : null}
              {stateOfResidence ? <>, lives in {stateOfResidence}</> : null}
              {phone ? (
                <>
                  {" "}
                  (<span className="num">{formatNigerianPhone(phone)}</span>)
                </>
              ) : null}
              .{" "}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  jumpToStep("name");
                }}
                className="font-semibold text-emerald-deep underline underline-offset-2 cursor-pointer"
              >
                Change
              </button>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-ink">{meta.eyebrow}</p>
            <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight leading-snug text-emerald-deep">
              {meta.title}
            </h1>
            <p className="text-sm leading-relaxed text-ink-muted">{meta.subtitle}</p>
          </div>

          {error && <AlertBanner tone="error">{error}</AlertBanner>}

          {/* STEP 1: WOMAN OR MAN */}
          {step === "gender" && (
            <div key="step-gender" className="animate-step-in">
              <GenderPicker
                value={gender}
                onChange={(g) => {
                  setGender(g);
                  scrollToActionButton();
                }}
                onContinue={() => {
                  if (!leadTrackedRef.current) {
                    leadTrackedRef.current = true;
                    trackMetaLead();
                  }
                  advanceToStep("name");
                }}
              />
            </div>
          )}

          {/* STEP 2: NAME + LIVE GREETING PREVIEW */}
          {step === "name" && (
            <div key="step-name" className="animate-step-in space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-ink" htmlFor="joinFullName">
                  Your first name
                </label>
                <input
                  ref={nameInputRef}
                  id="joinFullName"
                  type="text"
                  autoComplete="given-name"
                  autoFocus
                  enterKeyHint="next"
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleNameContinue();
                    }
                  }}
                  placeholder="For example: Funke or Tunde"
                  className="input-field !text-lg !font-semibold"
                />
                <p className="text-xs text-ink-muted">You can add your full name or shop name later.</p>
              </div>

              {fullName.trim().length >= 2 && (
                <div className="rounded-2xl border border-border-gold bg-paper-warm px-4 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-ink-muted">How we will greet you</div>
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-soft border border-border-emerald px-2.5 py-0.5 text-[11px] font-bold text-emerald-deep">
                      <Check className="w-3 h-3 stroke-[3]" />
                      {gender === "female" ? "Woman" : "Man"}
                    </span>
                  </div>
                  <div className="text-base font-semibold text-ink leading-snug break-words">
                    {greeting}, <span className="font-display italic text-emerald-deep">{displayFirstName}</span>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button type="button" onClick={handleBack} className="btn-secondary shrink-0 px-5">
                  <ArrowLeft className="w-5 h-5" /> Back
                </button>
                <button
                  type="button"
                  disabled={fullName.trim().length < 2}
                  onClick={handleNameContinue}
                  className="btn-primary flex-1 btn-lg"
                >
                  Continue
                  <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: EXPLICIT BIRTH YEAR INPUT */}
          {step === "birthYear" && (
            <div key="step-birth-year" className="animate-step-in">
              <BirthYearStep
                yearInput={birthYearInput}
                onYearInputChange={(val) => {
                  setBirthYearInput(val);
                  if (val.length === 4) {
                    const n = Number(val);
                    const maxYear = new Date().getFullYear() - 18;
                    if (n >= 1920 && n <= maxYear) scrollToActionButton();
                  }
                }}
                onContinue={() => advanceToStep("birthMonth")}
                onBack={handleBack}
              />
            </div>
          )}

          {/* STEP 4: BIRTH MONTH */}
          {step === "birthMonth" && (
            <div key="step-birth-month" className="animate-step-in">
              <BirthMonthStep
                year={birthYear}
                month={birthMonth}
                onMonthChange={(m) => {
                  setBirthMonth(m);
                  scrollToActionButton();
                }}
                onContinue={() => advanceToStep("state")}
                onBack={handleBack}
              />
            </div>
          )}

          {/* STEP 5: STATE OF RESIDENCE */}
          {step === "state" && (
            <div key="step-state" className="animate-step-in">
              <StatePicker
                value={stateOfResidence}
                onChange={(st) => {
                  setStateOfResidence(st);
                  scrollToActionButton();
                }}
                onContinue={() => advanceToStep("phone")}
                onBack={handleBack}
              />
            </div>
          )}

          {/* STEP 6: PHONE NUMBER (NO EMAIL) */}
          {step === "phone" && (
            <div key="step-phone" className="animate-step-in space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-ink" htmlFor="joinPhone">
                  Your Nigerian phone number
                </label>
                <NigerianPhoneInput
                  id="joinPhone"
                  value={phone}
                  autoFocus
                  onChange={(next) => {
                    setPhone(next);
                    if (error) setError(null);
                  }}
                  onEnter={handlePhoneContinue}
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button type="button" onClick={handleBack} className="btn-secondary shrink-0 px-5">
                  <ArrowLeft className="w-5 h-5" /> Back
                </button>
                <button
                  type="button"
                  disabled={!normalizeNigerianPhone(phone)}
                  onClick={handlePhoneContinue}
                  className="btn-primary flex-1 btn-lg"
                >
                  Continue
                  <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 7: SINGLE PASSWORD INPUT (NO CONFIRM BOX) */}
          {step === "password" && (
            <form key="step-password" onSubmit={handleSubmit} className="animate-step-in space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-ink" htmlFor="joinPassword">
                    Your password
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
                  id="joinPassword"
                  value={password}
                  onChange={setPassword}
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

              {/* Optional friend invite code (always editable & clearable — never traps users!) */}
              {effectiveShowRefInput ? (
                <div className="space-y-1.5 pt-2 border-t border-sand">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-sm font-semibold text-ink" htmlFor="joinRef">
                      Friend&apos;s invite code (optional)
                    </label>
                    {effectiveReferralCode && (
                      <button
                        type="button"
                        onClick={handleClearReferral}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-crimson cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Clear code
                      </button>
                    )}
                  </div>
                  <input
                    id="joinRef"
                    type="text"
                    value={effectiveReferralCode}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text");
                      if (pasted) {
                        e.preventDefault();
                        setUserEditedRef(true);
                        setReferralCode(sanitizeReferralCode(pasted));
                        if (error) setError(null);
                      }
                    }}
                    onChange={(e) => {
                      setUserEditedRef(true);
                      // Allow in-progress hyphenated typing (e.g. ELDER-BABA) without stripping trailing "-" mid-keystroke
                      const rawNext = e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9-]/g, "")
                        .replace(/-{2,}/g, "-")
                        .replace(/^-+/, "")
                        .slice(0, 30);
                      setReferralCode(rawNext);
                      if (error) setError(null);
                    }}
                    placeholder="e.g. FUNKE or MAMAADE"
                    className="input-field font-mono uppercase !min-h-[46px]"
                  />
                  {isCheckingReferral && (
                    <p className="text-xs text-ink-muted">Checking invite code...</p>
                  )}
                  {activeReferrerPreview && (
                    <p className="text-xs font-semibold text-emerald-deep">
                      ✓ Invited by {activeReferrerPreview.displayName} ({activeReferrerPreview.city})
                    </p>
                  )}
                  {isInvalidReferral && (
                    <p className="text-xs font-semibold text-crimson leading-snug">
                      We couldn&apos;t find an active member with code &ldquo;{cleanReferralCode}&rdquo; — check the
                      spelling or tap <strong>Clear code</strong> to continue without one.
                    </p>
                  )}
                  {!isCheckingReferral && !activeReferrerPreview && !isInvalidReferral && effectiveReferralCode.length > 0 && cleanReferralCode.length < 3 && (
                    <p className="text-xs text-ink-muted">Invite codes are at least 3 letters, or tap Clear code to skip.</p>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowRefInput(true)}
                  className="text-sm font-semibold text-emerald-deep underline underline-offset-4 cursor-pointer"
                >
                  Did a friend invite you? Add their code
                </button>
              )}

              {/* Calm legal acceptance note directly on final step */}
              <p className="text-xs text-ink-muted text-center leading-relaxed">
                By creating an account, you agree to our{" "}
                <Link to="/terms" target="_blank" rel="noreferrer" className="text-emerald-deep font-semibold underline underline-offset-2">
                  Terms of Participation
                </Link>{" "}
                and{" "}
                <Link to="/privacy" target="_blank" rel="noreferrer" className="text-emerald-deep font-semibold underline underline-offset-2">
                  Privacy Policy
                </Link>
                .
              </p>

              {/* Primary CTA row — crisp single-line button, wraps safely on 320px screens */}
              <div className="flex items-center gap-2.5 pt-1">
                <button type="button" disabled={busy} onClick={handleBack} className="btn-secondary shrink-0 px-4">
                  <ArrowLeft className="w-5 h-5" /> Back
                </button>
                <button
                  type="submit"
                  disabled={busy || !passwordReady}
                  className="btn-gold flex-1 btn-lg"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                      <span>Saving…</span>
                    </>
                  ) : (
                    <>
                      <span>Create Account</span>
                      <ArrowRight className="w-5 h-5 shrink-0" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
        )}
      </div>

      {submitPhase === "idle" && (
        <div className="mt-4 space-y-2 text-center">
          <p className="text-sm text-ink-muted">
            Already have an account?{" "}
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
      )}
    </div>
  );
}
