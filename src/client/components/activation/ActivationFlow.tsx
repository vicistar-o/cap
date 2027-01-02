import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  FileText,
  HelpCircle,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Smartphone,
  Volume2,
  Wallet,
  X,
} from "lucide-react";
import { NIGERIAN_BANKS_FALLBACK, sortNigerianBanks, type NigerianBank } from "../../../shared/banks";
import { formatNigerianPhoneInternational, normalizeNigerianPhone } from "../../../shared/phone";
import { formatNgn } from "../../../shared/tiers";
import type { MemberMe, SystemConfigBundle } from "../../../shared/types";
import { ApiError, apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import {
  createFlowHistoryLadder,
  isKorapayOverlayOpen,
  readPendingPaymentRef,
  registerCapturePopHandler,
  savePendingPaymentRef,
  type FlowHistoryLadder,
} from "../../lib/historyGuard";
import { openKorapayInlineCheckout, preloadKorapayScript } from "../../lib/korapayInline";
import { getMetaAttributionPayload } from "../../lib/metaAttribution";
import { trackMetaInitiateCheckout, trackMetaViewContent } from "../../lib/metaPixel";
import {
  endTelemetryAttempt,
  flushTelemetry,
  maskAccountLast4,
  maskContactPreview,
  startTelemetryAttempt,
  trackTelemetryEvent,
} from "../../lib/telemetry";
import type { CheckoutPanelData } from "../CheckoutPanel";
import { NigerianPhoneInput } from "../NigerianPhoneInput";
import { SealMark } from "../SealMark";
import { AlertBanner } from "../ui/AlertBanner";
import { ExitIntentInquiry } from "./ExitIntentInquiry";

type ActivationStep =
  | "payout_method"
  | "bank_entry"
  | "bank_verifying"
  | "bank_confirm"
  | "notif_select"
  | "notif_input"
  | "notif_confirm"
  | "commitment_info"
  | "final_commitment";

type ExitView = "none" | "exit_prompt" | "inquiry";

const LEGACY_DRAFT_KEY_PREFIX = "cap_activation_draft_";
const LEGACY_SESSION_KEY_PREFIX = "cap_activation_session_";

function clearLegacyActivationStorage(memberId: string) {
  try {
    window.localStorage.removeItem(`${LEGACY_DRAFT_KEY_PREFIX}${memberId}`);
    window.sessionStorage.removeItem(`${LEGACY_SESSION_KEY_PREFIX}${memberId}`);
  } catch {
    // Ignore storage issues
  }
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatAccountHolderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-'])[a-z]/g, (ch) => ch.toUpperCase());
}

export function ActivationFlow({
  open,
  initialStep = "payout_method",
  member,
  config,
  elderSlotsRemaining,
  consumePrimedLadder,
  onClose,
  onMemberUpdated,
}: {
  open: boolean;
  initialStep?: ActivationStep;
  member: MemberMe;
  config: SystemConfigBundle;
  elderSlotsRemaining: number;
  consumePrimedLadder?: () => FlowHistoryLadder | null;
  onClose: () => void;
  onMemberUpdated: () => Promise<void>;
}) {
  const { textEnabled, compactTextEnabled, audioEnabled, audioUrl } = config.activationFlow;
  const navigate = useNavigate();

  const [step, setStep] = useState<ActivationStep>(initialStep);
  const [navDir, setNavDir] = useState<"forward" | "back">("forward");
  const [exitView, setExitView] = useState<ExitView>("none");

  const [payoutMethod, setPayoutMethod] = useState<"bank" | "wallet" | null>(null);
  const [banks, setBanks] = useState<NigerianBank[]>(NIGERIAN_BANKS_FALLBACK);
  const [banksLiveLoaded, setBanksLiveLoaded] = useState(false);
  const [banksLoading, setBanksLoading] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [bankPickerOpen, setBankPickerOpen] = useState(false);

  // In-memory only for the current live session — never prefilled across refresh or new sessions
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [selectedBankName, setSelectedBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [bankError, setBankError] = useState<string | null>(null);
  const [verifyStage, setVerifyStage] = useState(0);
  const [bankFieldsRevealed, setBankFieldsRevealed] = useState(false);

  const [notifMethod, setNotifMethod] = useState<"whatsapp" | "sms" | "email">("whatsapp");
  const [notifContact, setNotifContact] = useState("");
  const [notifError, setNotifError] = useState<string | null>(null);

  // Reading gates (preserved intentional psychology)
  const [compactUnlocked, setCompactUnlocked] = useState(false);
  const [showExplainerReader, setShowExplainerReader] = useState(false);
  const [readerFiveSecPassed, setReaderFiveSecPassed] = useState(false);
  const [readerUnlocked, setReaderUnlocked] = useState(false);
  const [readerEarlyShake, setReaderEarlyShake] = useState(false);
  const [readerEarlyHint, setReaderEarlyHint] = useState(false);

  // Audio player gate (98% listen requirement when Admin enables audio)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(47);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [audioQualified, setAudioQualified] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [finalRevealedOnce, setFinalRevealedOnce] = useState(initialStep === "final_commitment");

  // Single-price entry checkout (Starter tier with optional discount anchor — direct Korapay launch)
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [lastPaymentRef, setLastPaymentRef] = useState<string | null>(null);

  const verifyBtnRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const stepRef = useRef<ActivationStep>(step);
  const exitViewRef = useRef<ExitView>(exitView);
  const showReaderRef = useRef(showExplainerReader);
  const bankPickerOpenRef = useRef(bankPickerOpen);
  const checkoutBusyRef = useRef(checkoutBusy);
  const inquiryBackHandlerRef = useRef<(() => boolean) | null>(null);
  const ladderRef = useRef<FlowHistoryLadder | null>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const consumePrimedLadderRef = useRef(consumePrimedLadder);
  const finalCommitmentBackInterceptedRef = useRef(false);
  const verifyTimersRef = useRef<number[]>([]);
  const compactTimerRef = useRef<number | null>(null);
  const readerTimerRef = useRef<number | null>(null);
  const readerFiveSecTimerRef = useRef<number | null>(null);
  const prevTrackedStepRef = useRef<ActivationStep | null>(null);
  const readerScrollMilestonesRef = useRef<Set<number>>(new Set());
  const bank10DigitLoggedRef = useRef<string>("");
  const lastBankSearchLoggedRef = useRef<string>("");

  const isForward = navDir === "forward";

  // Helper that attaches safe, masked live state to every ActivationFlow telemetry event
  const flowSnapshotRef = useRef({
    step,
    payoutMethod,
    selectedBankCode,
    selectedBankName,
    accountNumber,
    accountName,
    notifMethod,
    notifContact,
  });

  // Keep refs synchronized outside render (satisfies react-hooks/refs)
  useEffect(() => {
    stepRef.current = step;
    exitViewRef.current = exitView;
    showReaderRef.current = showExplainerReader;
    bankPickerOpenRef.current = bankPickerOpen;
    checkoutBusyRef.current = checkoutBusy;
    onCloseRef.current = onClose;
    consumePrimedLadderRef.current = consumePrimedLadder;
    flowSnapshotRef.current = {
      step,
      payoutMethod,
      selectedBankCode,
      selectedBankName,
      accountNumber,
      accountName,
      notifMethod,
      notifContact,
    };
  }, [
    step,
    exitView,
    showExplainerReader,
    bankPickerOpen,
    checkoutBusy,
    onClose,
    consumePrimedLadder,
    payoutMethod,
    selectedBankCode,
    selectedBankName,
    accountNumber,
    accountName,
    notifMethod,
    notifContact,
  ]);

  // Adjust transient UI state cleanly when `open` transitions (preserves in-memory session inputs!)
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setIsPlaying(false);
      setExitView("none");
      setShowExplainerReader(false);
      setBankPickerOpen(false);
    } else {
      const startStep = initialStep ?? "payout_method";
      setStep(startStep);
      setNavDir("forward");
      setBankPickerOpen(false);
      setBankError(null);
      setNotifError(null);
      setCheckoutError(null);
      setLastPaymentRef(readPendingPaymentRef(member.id)?.reference ?? null);
      setAudioQualified(startStep === "final_commitment");
      setFinalRevealedOnce(startStep === "final_commitment");
      setAudioError(false);
      setBankFieldsRevealed(false);
      setCompactUnlocked(false);
    }
  }

  const trackFlow = useCallback(
    (
      eventName: string,
      category: Parameters<typeof trackTelemetryEvent>[1],
      opts?: {
        direction?: "forward" | "back" | "neutral";
        stepName?: string;
        fromStep?: string;
        toStep?: string;
        immediate?: boolean;
        extra?: Record<string, unknown>;
      },
    ) => {
      const s = flowSnapshotRef.current;
      trackTelemetryEvent(eventName, category, {
        direction: opts?.direction ?? "neutral",
        stepName: opts?.stepName ?? s.step,
        fromStep: opts?.fromStep,
        toStep: opts?.toStep,
        immediate: opts?.immediate,
        metadata: {
          payout_method: s.payoutMethod,
          bank_name: s.selectedBankName || null,
          bank_code: s.selectedBankCode || null,
          account_number_last4: maskAccountLast4(s.accountNumber),
          has_verified_account: Boolean(s.accountName),
          verified_account_name: s.accountName || null,
          notif_channel: s.notifMethod,
          contact_preview: maskContactPreview(s.notifContact, s.notifMethod),
          elder_slots_remaining: elderSlotsRemaining,
          text_enabled: textEnabled,
          compact_text_enabled: compactTextEnabled,
          audio_enabled: audioEnabled,
          ...opts?.extra,
        },
      });
    },
    [elderSlotsRemaining, textEnabled, compactTextEnabled, audioEnabled],
  );

  const trackFlowRef = useRef(trackFlow);
  useEffect(() => {
    trackFlowRef.current = trackFlow;
  }, [trackFlow]);

  const registerInquiryBackHandler = useCallback((handler: (() => boolean) | null) => {
    inquiryBackHandlerRef.current = handler;
  }, []);

  const clearTimers = useCallback(() => {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    if (compactTimerRef.current !== null) {
      window.clearTimeout(compactTimerRef.current);
      compactTimerRef.current = null;
    }
    if (readerTimerRef.current !== null) {
      window.clearTimeout(readerTimerRef.current);
      readerTimerRef.current = null;
    }
    if (readerFiveSecTimerRef.current !== null) {
      window.clearTimeout(readerFiveSecTimerRef.current);
      readerFiveSecTimerRef.current = null;
    }
  }, []);

  const pauseAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // Ignore
      }
    }
    if (mountedRef.current) {
      setIsPlaying(false);
    }
  }, []);

  const closeLongReader = useCallback((opts?: { popCushion?: boolean }) => {
    if (readerTimerRef.current !== null) {
      window.clearTimeout(readerTimerRef.current);
      readerTimerRef.current = null;
    }
    if (readerFiveSecTimerRef.current !== null) {
      window.clearTimeout(readerFiveSecTimerRef.current);
      readerFiveSecTimerRef.current = null;
    }
    showReaderRef.current = false;
    setShowExplainerReader(false);
    if (opts?.popCushion && ladderRef.current && ladderRef.current.getDepth() > 1) {
      void ladderRef.current.popSilent(1);
    }
  }, []);

  // Track mount status, pause audio on pagehide/unmount, reset checkoutBusy on bfcache restore,
  // and clean up timers & ladder on unmount
  useEffect(() => {
    mountedRef.current = true;
    const handlePageHide = () => {
      pauseAudio();
    };
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted && !isKorapayOverlayOpen()) {
        checkoutBusyRef.current = false;
        setCheckoutBusy(false);
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      pauseAudio();
      clearTimers();
      if (ladderRef.current) {
        ladderRef.current.destroy();
        ladderRef.current = null;
      }
    };
  }, [clearTimers, pauseAudio]);

  // Upgrade bank list to full live 290-bank Korapay directory silently in background
  const loadLiveBanks = useCallback(async () => {
    setBanksLoading(true);
    try {
      const res = await apiFetch<{ banks: NigerianBank[] }>("/api/public/banks");
      if (Array.isArray(res.banks) && res.banks.length > 0) {
        setBanks(sortNigerianBanks(res.banks));
        setBanksLiveLoaded(true);
      }
    } catch {
      // Keep verified Nigerian banks fallback usable without showing a frightening error
    } finally {
      setBanksLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || banksLiveLoaded) return;
    let cancelled = false;
    void apiFetch<{ banks: NigerianBank[] }>("/api/public/banks")
      .then((res) => {
        if (!cancelled && Array.isArray(res.banks) && res.banks.length > 0) {
          setBanks(sortNigerianBanks(res.banks));
          setBanksLiveLoaded(true);
        }
      })
      .catch(() => {
        // Keep verified Nigerian banks fallback usable without showing a frightening error
      });
    return () => {
      cancelled = true;
    };
  }, [open, banksLiveLoaded]);

  // Track Meta ViewContent when member reaches the final commitment / entry offer screen
  useEffect(() => {
    if (!open || step !== "final_commitment") return;
    trackMetaViewContent({
      contentName: config.tiers.starter.name,
      contentCategory: "membership",
    });
  }, [open, step, config.tiers.starter.name]);

  // Clear any legacy localStorage/sessionStorage drafts on mount so refreshes always start clean
  useEffect(() => {
    clearLegacyActivationStorage(member.id);
  }, [member.id]);

  // On open: external side effects only (scroll lock, history guard ladder, audio cleanup, telemetry)
  // Uses trackFlowRef so updating elderSlotsRemaining mid-flow NEVER re-runs this effect!
  useEffect(() => {
    if (!open) {
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {
          // Ignore
        }
      }
      clearTimers();
      if (ladderRef.current) {
        const leftover = ladderRef.current;
        ladderRef.current = null;
        if (closingRef.current) {
          leftover.destroy();
        } else {
          void leftover.unwindToBase();
        }
      }
      closingRef.current = false;
      prevTrackedStepRef.current = null;
      endTelemetryAttempt();
      return;
    }

    const origOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closingRef.current = false;

    if (!ladderRef.current) {
      const primed = consumePrimedLadderRef.current?.() ?? null;
      // #12: Only adopt primed ladder if user did not back out during async config load
      if (primed && primed.getDepth() > 0) {
        ladderRef.current = primed;
      } else {
        primed?.destroy();
        const ladder = createFlowHistoryLadder("capActivationGuard");
        ladder.seed(2);
        ladderRef.current = ladder;
      }
    }

    startTelemetryAttempt();
    prevTrackedStepRef.current = null;
    finalCommitmentBackInterceptedRef.current = false;
    bank10DigitLoggedRef.current = "";
    lastBankSearchLoggedRef.current = "";
    readerScrollMilestonesRef.current.clear();

    const startStep = initialStep ?? "payout_method";
    if (startStep === "final_commitment") {
      preloadKorapayScript();
    }

    trackFlowRef.current("activation_flow_opened", "funnel_step", {
      stepName: startStep,
      direction: "forward",
    });

    return () => {
      document.body.style.overflow = origOverflow;
    };
  }, [open, initialStep, member.id, clearTimers]);

  // Automatically track every step view (including forward, back, and retries)
  useEffect(() => {
    if (!open || exitView !== "none") return;
    if (prevTrackedStepRef.current === step) return;
    const fromStep = prevTrackedStepRef.current ?? undefined;
    prevTrackedStepRef.current = step;

    const stepEventMap: Record<ActivationStep, string> = {
      payout_method: "viewed_step_1_payout_preference",
      bank_entry: "viewed_step_2_bank_entry",
      bank_verifying: "viewed_step_2_bank_verifying",
      bank_confirm: "viewed_step_2_bank_confirmation",
      notif_select: "viewed_step_3_notif_channel_select",
      notif_input: "viewed_step_3_notif_contact_input",
      notif_confirm: "viewed_step_3_notif_confirmation",
      commitment_info: "viewed_step_4a_commitment_info",
      final_commitment: "viewed_step_4b_final_commitment_audio",
    };

    if (step === "commitment_info" || step === "final_commitment") {
      preloadKorapayScript();
    }

    trackFlow(stepEventMap[step], "funnel_step", {
      stepName: step,
      fromStep,
      toStep: step,
      direction: navDir,
    });
  }, [open, step, exitView, navDir, trackFlow]);

  // Track exit prompt view
  useEffect(() => {
    if (!open || exitView !== "exit_prompt") return;
    trackFlow("viewed_exit_intent_prompt", "funnel_step", {
      extra: { from_step: stepRef.current },
    });
  }, [open, exitView, trackFlow]);

  // Hold Step 2 CTA until staggered heading + bank input fields have revealed (~3.8s)
  useEffect(() => {
    if (!open || step !== "bank_entry" || !isForward) return;
    const t = window.setTimeout(() => {
      setBankFieldsRevealed(true);
    }, 3800);
    return () => window.clearTimeout(t);
  }, [open, step, isForward]);

  // High-latency top-to-bottom staggered reveal + gentle haptics on first forward arrival at final_commitment
  useEffect(() => {
    if (!open || step !== "final_commitment" || !isForward || finalRevealedOnce || initialStep === "final_commitment" || exitView !== "none") {
      return;
    }
    const timers: number[] = [];
    if (audioEnabled) {
      timers.push(window.setTimeout(() => triggerHaptic("light"), 2400));
      timers.push(window.setTimeout(() => triggerHaptic("selection"), 5800));
      timers.push(window.setTimeout(() => triggerHaptic("light"), 8800));
      timers.push(window.setTimeout(() => setFinalRevealedOnce(true), 9700));
    } else {
      timers.push(window.setTimeout(() => triggerHaptic("selection"), 2400));
      timers.push(window.setTimeout(() => triggerHaptic("light"), 6800));
      timers.push(window.setTimeout(() => setFinalRevealedOnce(true), 7700));
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [open, step, audioEnabled, isForward, finalRevealedOnce, initialStep, exitView]);

  // Step 4A compact inline 9-second reading gate
  useEffect(() => {
    if (!open || step !== "commitment_info" || !compactTextEnabled) return;
    if (compactTimerRef.current !== null) window.clearTimeout(compactTimerRef.current);
    compactTimerRef.current = window.setTimeout(() => {
      setCompactUnlocked(true);
      triggerHaptic("success");
      trackFlow("compact_reading_gate_unlocked", "engagement", {
        stepName: "commitment_info",
      });
    }, 9000);
    return () => {
      if (compactTimerRef.current !== null) {
        window.clearTimeout(compactTimerRef.current);
        compactTimerRef.current = null;
      }
    };
  }, [open, step, compactTextEnabled, trackFlow]);

  // Gentle rhythmic haptics for staggered reveals
  useEffect(() => {
    if (!open || !isForward || exitView !== "none") return;
    const timers: number[] = [];
    if (step === "payout_method") {
      timers.push(window.setTimeout(() => triggerHaptic("light"), 1400));
      timers.push(window.setTimeout(() => triggerHaptic("selection"), 3100));
    } else if (step === "notif_select") {
      timers.push(window.setTimeout(() => triggerHaptic("light"), 1400));
      timers.push(window.setTimeout(() => triggerHaptic("selection"), 3100));
    } else if (step === "notif_confirm") {
      timers.push(window.setTimeout(() => triggerHaptic("selection"), 3000));
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [open, step, isForward, exitView]);

  const getPreviousStep = useCallback(
    (cur: ActivationStep): ActivationStep | "exit" => {
      switch (cur) {
        case "final_commitment":
          if (initialStep === "final_commitment") return "exit";
          return textEnabled ? "commitment_info" : "notif_confirm";
        case "commitment_info":
          return "notif_confirm";
        case "notif_confirm":
          return "notif_input";
        case "notif_input":
          return "notif_select";
        case "notif_select":
          return accountName || accountNumber.length === 10 ? "bank_confirm" : "bank_entry";
        case "bank_confirm":
        case "bank_verifying":
          return "bank_entry";
        case "bank_entry":
          return "payout_method";
        case "payout_method":
        default:
          return "exit";
      }
    },
    [initialStep, textEnabled, accountName, accountNumber],
  );

  const forceExitToDashboard = useCallback(
    async (reason = "skip_or_confirm") => {
      if (closingRef.current) return;
      closingRef.current = true;
      pauseAudio();
      clearTimers();
      trackFlowRef.current("closed_activation_flow", "navigation", {
        direction: "back",
        immediate: true,
        extra: {
          reason,
          closed_at_step: stepRef.current,
          closed_at_exit_view: exitViewRef.current,
        },
      });
      exitViewRef.current = "none";
      showReaderRef.current = false;
      bankPickerOpenRef.current = false;
      setExitView("none");
      setShowExplainerReader(false);
      setBankPickerOpen(false);
      const ladder = ladderRef.current;
      ladderRef.current = null;
      if (ladder) {
        await ladder.unwindToBase();
      }
      if (mountedRef.current) {
        onCloseRef.current();
      }
    },
    [clearTimers, pauseAudio],
  );

  // #10: Unwind guard ladder cleanly and PUSH to /payment/verify so Back returns to /dashboard
  const exitAndNavigate = useCallback(
    async (url: string) => {
      if (closingRef.current) return;
      closingRef.current = true;
      pauseAudio();
      clearTimers();
      exitViewRef.current = "none";
      showReaderRef.current = false;
      bankPickerOpenRef.current = false;
      setExitView("none");
      setShowExplainerReader(false);
      setBankPickerOpen(false);
      const ladder = ladderRef.current;
      ladderRef.current = null;
      if (ladder) {
        await ladder.unwindToBase();
      }
      if (mountedRef.current) {
        onCloseRef.current();
      }
      navigate(url);
    },
    [clearTimers, navigate, pauseAudio],
  );

  const goBackOneStep = useCallback(
    (source: "ui" | "hardware" = "ui") => {
      if (stepRef.current === "bank_verifying") return;
      if (checkoutBusyRef.current || isKorapayOverlayOpen()) return;
      pauseAudio();
      triggerHaptic("light");

      // M1: Close bank picker FIRST instead of jumping back to Step 1
      if (bankPickerOpenRef.current) {
        bankPickerOpenRef.current = false;
        setBankPickerOpen(false);
        if (source === "ui" && ladderRef.current && ladderRef.current.getDepth() > 1) {
          void ladderRef.current.popSilent(1);
        }
        trackFlowRef.current("closed_bank_picker", "navigation", {
          direction: "back",
          extra: { source },
        });
        return;
      }

      if (showReaderRef.current) {
        trackFlowRef.current("closed_long_explainer_reader", "engagement", {
          direction: "back",
          extra: { source, scroll_milestones_count: readerScrollMilestonesRef.current.size },
        });
        closeLongReader({ popCushion: source === "ui" });
        return;
      }

      // M1: Let ExitIntentInquiry step back from voice/type -> none before closing back to exit_prompt
      if (exitViewRef.current === "inquiry") {
        if (inquiryBackHandlerRef.current?.()) {
          return;
        }
        trackFlowRef.current("navigated_back_from_inquiry", "navigation", {
          direction: "back",
          extra: { source },
        });
        exitViewRef.current = "exit_prompt";
        setExitView("exit_prompt");
        return;
      }

      if (exitViewRef.current === "exit_prompt") {
        void forceExitToDashboard(
          source === "hardware" ? "hardware_back_from_exit_prompt" : "ui_back_from_exit_prompt",
        );
        return;
      }

      // Catch hesitation right at the money screen once before stepping back
      if (stepRef.current === "final_commitment" && !finalCommitmentBackInterceptedRef.current) {
        finalCommitmentBackInterceptedRef.current = true;
        trackFlowRef.current("exit_prompt_intercepted_final_step", "navigation", {
          direction: "back",
          extra: { source, from_step: "final_commitment" },
        });
        exitViewRef.current = "exit_prompt";
        setExitView("exit_prompt");
        return;
      }

      const prev = getPreviousStep(stepRef.current);
      if (prev === "exit") {
        trackFlowRef.current(
          source === "hardware" ? "exit_prompt_intercepted_hardware" : "exit_prompt_intercepted_ui",
          "navigation",
          { direction: "back", extra: { from_step: stepRef.current } },
        );
        exitViewRef.current = "exit_prompt";
        setExitView("exit_prompt");
        return;
      }

      trackFlowRef.current(
        source === "hardware" ? "navigated_back_hardware" : "navigated_back_ui",
        "navigation",
        {
          direction: "back",
          fromStep: stepRef.current,
          toStep: prev,
        },
      );

      if (source === "ui" && ladderRef.current && ladderRef.current.getDepth() > 1) {
        void ladderRef.current.popSilent(1);
      }

      bankPickerOpenRef.current = false;
      setBankPickerOpen(false);
      if (prev === "bank_entry") setBankFieldsRevealed(true);
      if (prev === "commitment_info") setCompactUnlocked(false);
      stepRef.current = prev;
      setNavDir("back");
      setStep(prev);
    },
    [closeLongReader, forceExitToDashboard, getPreviousStep, pauseAudio],
  );

  // Capture-phase Hardware Back handler (runs BEFORE React Router v7)
  useEffect(() => {
    if (!open) return;
    const unregister = registerCapturePopHandler(() => {
      // #8: Swallow rapid stray Back presses while exiting so /dashboard is not popped
      if (closingRef.current) return true;
      const ladder = ladderRef.current;

      // C4: Never let hardware Back pop behind or orphan Korapay inline iframe
      if (checkoutBusyRef.current || isKorapayOverlayOpen()) {
        trackFlowRef.current("hardware_back_blocked_korapay", "navigation", {
          direction: "back",
          stepName: stepRef.current,
        });
        ladder?.rearmCurrent("korapay_active");
        return true;
      }

      if (stepRef.current === "bank_verifying") {
        trackFlowRef.current("hardware_back_blocked_verifying", "navigation", {
          direction: "back",
          stepName: "bank_verifying",
        });
        ladder?.rearmCurrent("bank_verifying");
        return true;
      }

      if (exitViewRef.current === "exit_prompt") {
        void forceExitToDashboard("hardware_back_from_exit_prompt");
        return true;
      }

      goBackOneStep("hardware");

      // Re-arm cushion only if the ladder reached base (depth 0) while flow remains open
      if (ladder && !closingRef.current && ladder.getDepth() <= 0) {
        ladder.rearmCurrent(stepRef.current);
      }
      return true;
    }, 100);
    return unregister;
  }, [open, forceExitToDashboard, goBackOneStep]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks;
    const prefixMatches: NigerianBank[] = [];
    const containsMatches: NigerianBank[] = [];
    for (const b of banks) {
      const lower = b.name.toLowerCase();
      if (lower.startsWith(q)) {
        prefixMatches.push(b);
      } else if (lower.includes(q)) {
        containsMatches.push(b);
      }
    }
    return [...prefixMatches, ...containsMatches];
  }, [banks, bankSearch]);

  const goForward = (next: ActivationStep, opts?: { skipPush?: boolean }) => {
    bankPickerOpenRef.current = false;
    setBankPickerOpen(false);
    if (next === "bank_entry") setBankFieldsRevealed(false);
    if (next === "commitment_info") setCompactUnlocked(false);
    if (!opts?.skipPush) {
      ladderRef.current?.pushStep(next);
    }
    stepRef.current = next;
    setNavDir("forward");
    setStep(next);
  };

  // Step 1 choice
  const handleSelectPayout = (method: "bank" | "wallet") => {
    triggerHaptic("selection");
    setPayoutMethod(method);
    trackFlow("selected_payout_method", "form_choice", {
      stepName: "payout_method",
      direction: "forward",
      extra: { payout_method: method },
    });
    void apiFetch("/api/member/activation/preferences", { body: { payoutPreference: method } }).catch(() => {});
    goForward("bank_entry");
  };

  // Step 2: Live Korapay NIBSS verification with 5-second anticipation cadence
  const handleVerifyBank = async () => {
    if (!selectedBankCode || accountNumber.length !== 10) return;
    triggerHaptic("medium");
    setBankError(null);
    setVerifyStage(1);
    trackFlow("started_bank_verification_lookup", "verification", {
      stepName: "bank_entry",
      direction: "forward",
      extra: {
        bank_name: selectedBankName,
        bank_code: selectedBankCode,
        account_number_last4: maskAccountLast4(accountNumber),
      },
    });
    // #2: Push "bank_confirm" synchronously inside click handler BEFORE the 5s NIBSS wait
    // so Android Chrome's transient user activation has not expired when verification resolves.
    ladderRef.current?.pushStep("bank_confirm");
    stepRef.current = "bank_verifying";
    setStep("bank_verifying");

    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [
      window.setTimeout(() => {
        setVerifyStage(2);
        triggerHaptic("light");
      }, 1700),
      window.setTimeout(() => {
        setVerifyStage(3);
        triggerHaptic("light");
      }, 3400),
    ];

    const minWait = new Promise<void>((resolve) => window.setTimeout(resolve, 5000));
    const callResolve = async (): Promise<{ ok: true; accountName: string } | { ok: false; error: string }> => {
      const attemptOnce = () =>
        apiFetch<{ ok: boolean; accountName: string }>("/api/member/bank/resolve", {
          body: { bankCode: selectedBankCode, accountNumber },
        });
      try {
        const res = await attemptOnce();
        return { ok: true as const, accountName: res.accountName };
      } catch (err) {
        // Retry once silently on transient mobile network drops or 5xx (never retry 400/403/409)
        const retryable = !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
        if (retryable) {
          await new Promise<void>((r) => window.setTimeout(r, 800));
          try {
            const res = await attemptOnce();
            return { ok: true as const, accountName: res.accountName };
          } catch (retryErr) {
            return {
              ok: false as const,
              error:
                retryErr instanceof ApiError
                  ? retryErr.message
                  : "Could not confirm this bank account. Please check your connection and tap Verify again.",
            };
          }
        }
        return {
          ok: false as const,
          error: err instanceof ApiError ? err.message : "Could not confirm this bank account. Please check your details.",
        };
      }
    };
    const resolveReq = callResolve();

    const [result] = await Promise.all([resolveReq, minWait]);
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    if (!mountedRef.current) return;

    if (result.ok) {
      setAccountName(result.accountName);
      triggerHaptic("success");
      trackFlowRef.current("bank_verification_succeeded", "verification", {
        stepName: "bank_verifying",
        direction: "forward",
        extra: {
          bank_name: selectedBankName,
          bank_code: selectedBankCode,
          account_number_last4: maskAccountLast4(accountNumber),
          has_verified_account: true,
          verified_account_name: result.accountName,
        },
      });
      await onMemberUpdated().catch(() => {});
      if (!mountedRef.current) return;
      goForward("bank_confirm", { skipPush: true });
    } else {
      triggerHaptic("error");
      trackFlowRef.current("bank_verification_failed", "verification", {
        stepName: "bank_verifying",
        direction: "back",
        extra: {
          bank_name: selectedBankName,
          bank_code: selectedBankCode,
          account_number_last4: maskAccountLast4(accountNumber),
          error_message: result.error.slice(0, 140),
        },
      });
      if (ladderRef.current && ladderRef.current.getDepth() > 1) {
        void ladderRef.current.popSilent(1);
      }
      stepRef.current = "bank_entry";
      setBankError(result.error);
      setBankFieldsRevealed(true);
      setNavDir("back");
      setStep("bank_entry");
    }
  };

  // Step 3: Contact validation & confirm (same silent edge-case normalization as signup)
  const handleNotifContinue = () => {
    if (notifMethod === "email") {
      const trimmed = notifContact.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        triggerHaptic("error");
        trackFlow("alert_contact_validation_failed", "error", {
          stepName: "notif_input",
          extra: { notif_channel: "email" },
        });
        setNotifError("Please check your email address and type a valid one.");
        return;
      }
      setNotifContact(trimmed);
      trackFlow("entered_alert_contact", "form_input", {
        stepName: "notif_input",
        direction: "forward",
        extra: { notif_channel: "email", contact_preview: maskContactPreview(trimmed, "email") },
      });
    } else {
      const normalized = normalizeNigerianPhone(notifContact);
      if (!normalized) {
        triggerHaptic("error");
        trackFlow("alert_contact_validation_failed", "error", {
          stepName: "notif_input",
          extra: { notif_channel: notifMethod },
        });
        setNotifError(
          "Please check your phone number and type a valid Nigerian mobile number (like 0803 123 4567).",
        );
        return;
      }
      trackFlow("entered_alert_contact", "form_input", {
        stepName: "notif_input",
        direction: "forward",
        extra: {
          notif_channel: notifMethod,
          contact_preview: maskContactPreview(normalized, notifMethod),
        },
      });
    }
    triggerHaptic("medium");
    setNotifError(null);
    goForward("notif_confirm");
  };

  const handleConfirmContact = () => {
    triggerHaptic("medium");
    const formattedContact =
      notifMethod === "email"
        ? notifContact.trim()
        : (normalizeNigerianPhone(notifContact) ?? notifContact.trim());
    trackFlow("confirmed_alert_contact", "form_confirm", {
      stepName: "notif_confirm",
      direction: "forward",
      extra: {
        notif_channel: notifMethod,
        contact_preview: maskContactPreview(formattedContact, notifMethod),
      },
    });
    void apiFetch("/api/member/activation/preferences", {
      body: { alertChannel: notifMethod, alertContact: formattedContact },
    }).catch(() => {});
    trackFlow(
      textEnabled ? "routing_to_commitment_info_text_gate" : "skipped_commitment_info_text_disabled",
      "funnel_decision",
      { stepName: "notif_confirm", direction: "forward" },
    );
    goForward(textEnabled ? "commitment_info" : "final_commitment");
  };

  // Step 4A long reader modal
  const openLongReader = () => {
    triggerHaptic("light");
    pauseAudio();
    setReaderUnlocked(false);
    setReaderFiveSecPassed(false);
    setReaderEarlyShake(false);
    setReaderEarlyHint(false);
    readerScrollMilestonesRef.current.clear();
    if (readerTimerRef.current !== null) window.clearTimeout(readerTimerRef.current);
    if (readerFiveSecTimerRef.current !== null) window.clearTimeout(readerFiveSecTimerRef.current);
    readerFiveSecTimerRef.current = window.setTimeout(() => setReaderFiveSecPassed(true), 5000);
    readerTimerRef.current = window.setTimeout(() => {
      setReaderUnlocked(true);
      triggerHaptic("success");
      trackFlow("long_explainer_gate_unlocked", "engagement", { stepName: "commitment_info" });
    }, 20000);
    trackFlow("opened_long_explainer_reader", "engagement", { stepName: "commitment_info" });
    // #5: Push gesture-backed cushion synchronously before opening long reader
    ladderRef.current?.pushStep("long_reader");
    showReaderRef.current = true;
    setShowExplainerReader(true);
  };

  const handleToggleAudio = async () => {
    if (!audioRef.current) return;
    triggerHaptic("light");
    if (isPlaying) {
      const pos = Math.round(audioRef.current.currentTime || 0);
      pauseAudio();
      trackFlow("paused_explainer_audio", "engagement", {
        stepName: "final_commitment",
        extra: { position_seconds: pos },
      });
      return;
    }
    setAudioError(false);
    try {
      await audioRef.current.play();
      setIsPlaying(true);
      trackFlow("played_explainer_audio", "engagement", {
        stepName: "final_commitment",
        extra: { position_seconds: Math.round(audioRef.current.currentTime || 0) },
      });
    } catch {
      setIsPlaying(false);
      setAudioError(true);
      trackFlow("audio_playback_error", "error", {
        stepName: "final_commitment",
        extra: { reason: "play_rejected" },
      });
    }
  };

  const handleStartEntryPayment = async () => {
    const entryTierId = "starter" as const;
    const entryTier = config.tiers.starter;
    const entryPriceNgn = entryTier.stakeNgn;
    const anchorPriceNgn = config.activationFlow.anchorPriceNgn ?? 0;
    const hasAnchorDiscount = anchorPriceNgn > entryPriceNgn;

    setCheckoutError(null);
    // #5: Push gesture-backed cushion synchronously on click before async checkout init / Korapay inline
    ladderRef.current?.pushStep("korapay_inline");
    checkoutBusyRef.current = true;
    setCheckoutBusy(true);
    triggerHaptic("medium");
    try {
      const res = await apiFetch<CheckoutPanelData>("/api/payments/initialize-stake", {
        body: { tier: entryTierId, metaAttribution: getMetaAttributionPayload() },
      });
      savePendingPaymentRef(member.id, res.reference, res.targetTier);
      setLastPaymentRef(res.reference);
      trackMetaInitiateCheckout({
        reference: res.reference,
        value: res.amountNgn,
        tierId: res.targetTier,
        tierName: config.tiers[res.targetTier].name,
        member,
      });
      trackFlow("stake_checkout_initialized", "payment", {
        stepName: "final_commitment",
        direction: "forward",
        immediate: true,
        extra: {
          selected_tier: entryTierId,
          target_tier: res.targetTier,
          amount_ngn: res.amountNgn,
          anchor_price_ngn: anchorPriceNgn,
          has_anchor_discount: hasAnchorDiscount,
          reference: res.reference,
          has_inline: Boolean(res.inlineCheckout),
          has_hosted: Boolean(res.checkoutUrl),
        },
      });

      if (res.inlineCheckout) {
        trackFlow("clicked_pay_korapay_inline", "payment", {
          stepName: "final_commitment",
          immediate: true,
          extra: {
            reference: res.reference,
            target_tier: res.targetTier,
            amount_ngn: res.amountNgn,
            anchor_price_ngn: anchorPriceNgn,
            has_anchor_discount: hasAnchorDiscount,
          },
        });
        await openKorapayInlineCheckout(res.inlineCheckout, {
          onSuccess: (ref) => {
            trackFlow("korapay_inline_completed", "conversion", {
              stepName: "final_commitment",
              direction: "forward",
              immediate: true,
              extra: {
                reference: ref,
                target_tier: res.targetTier,
                amount_ngn: res.amountNgn,
                anchor_price_ngn: anchorPriceNgn,
                has_anchor_discount: hasAnchorDiscount,
                payment_status: "inline_success",
              },
            });
            void flushTelemetry(true);
            checkoutBusyRef.current = false;
            setCheckoutBusy(false);
            void exitAndNavigate(`/payment/verify?reference=${encodeURIComponent(ref)}`);
          },
          onFailed: (msg) => {
            trackFlow("korapay_inline_failed", "payment", {
              stepName: "final_commitment",
              immediate: true,
              extra: {
                reference: res.reference,
                target_tier: res.targetTier,
                amount_ngn: res.amountNgn,
                payment_status: "failed",
                error_message: (msg || "").slice(0, 140),
              },
            });
            checkoutBusyRef.current = false;
            setCheckoutBusy(false);
            if (ladderRef.current && ladderRef.current.getDepth() > 1) {
              void ladderRef.current.popSilent(1);
            }
            setCheckoutError(msg || "Payment was not completed. Please try again.");
          },
          onClose: () => {
            trackFlow("korapay_inline_closed", "payment", {
              stepName: "final_commitment",
              extra: {
                reference: res.reference,
                target_tier: res.targetTier,
                amount_ngn: res.amountNgn,
              },
            });
            checkoutBusyRef.current = false;
            setCheckoutBusy(false);
            if (ladderRef.current && ladderRef.current.getDepth() > 1) {
              void ladderRef.current.popSilent(1);
            }
          },
        });
        return;
      }

      if (res.checkoutUrl) {
        trackFlow("clicked_pay_korapay_hosted", "payment", {
          stepName: "final_commitment",
          immediate: true,
          extra: {
            reference: res.reference,
            target_tier: res.targetTier,
            amount_ngn: res.amountNgn,
            anchor_price_ngn: anchorPriceNgn,
            has_anchor_discount: hasAnchorDiscount,
          },
        });
        void flushTelemetry(true);
        // #4: Unwind guard ladder and reset busy BEFORE leaving for hosted checkout (bfcache safe)
        const ladder = ladderRef.current;
        ladderRef.current = null;
        if (ladder) {
          await ladder.unwindToBase();
        }
        checkoutBusyRef.current = false;
        setCheckoutBusy(false);
        window.location.assign(res.checkoutUrl);
        return;
      }

      setCheckoutError(res.warning || "Could not open payment checkout right now. Please try again.");
      checkoutBusyRef.current = false;
      setCheckoutBusy(false);
      if (ladderRef.current && ladderRef.current.getDepth() > 1) {
        void ladderRef.current.popSilent(1);
      }
    } catch (err) {
      triggerHaptic("error");
      const msg = err instanceof ApiError ? err.message : "Could not start checkout.";
      trackFlow("stake_checkout_init_failed", "error", {
        stepName: "final_commitment",
        extra: { selected_tier: entryTierId, amount_ngn: entryPriceNgn, error_message: msg.slice(0, 140) },
      });
      setCheckoutError(msg);
      checkoutBusyRef.current = false;
      setCheckoutBusy(false);
      if (ladderRef.current && ladderRef.current.getDepth() > 1) {
        void ladderRef.current.popSilent(1);
      }
    }
  };

  if (!open || typeof document === "undefined") return null;

  const canVerifyBank = Boolean(selectedBankCode) && accountNumber.length === 10;
  const normalizedNotifPhone = notifMethod === "email" ? null : normalizeNigerianPhone(notifContact);
  const canProceedNotif =
    notifMethod === "email"
      ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifContact.trim())
      : Boolean(normalizedNotifPhone);
  const entryPriceNgn = config.tiers.starter.stakeNgn;
  const anchorPriceNgn = config.activationFlow.anchorPriceNgn ?? 0;
  const hasAnchorDiscount = anchorPriceNgn > entryPriceNgn;
  const savingsNgn = hasAnchorDiscount ? anchorPriceNgn - entryPriceNgn : 0;
  const firstName = member.full_name.trim().split(/\s+/)[0] || "Friend";
  const displayBankName = selectedBankName || member.bank_name || "";
  const displayBankLast4 = (accountNumber || member.account_number || "").slice(-4);
  const audioRemainingSec = Math.max(0, Math.ceil((audioDuration || 47) - audioCurrentTime));
  const shouldStaggerFinal =
    isForward && !finalRevealedOnce && initialStep !== "final_commitment" && exitView === "none";

  return (
    <>
      <style>{`
        @keyframes cap-slide-left {
          0% { opacity: 0; transform: translate3d(-18px, 0, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes cap-slide-up {
          0% { opacity: 0; transform: translate3d(0, 14px, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes cap-badge-in {
          0% { opacity: 0; transform: translate3d(-12px, 0, 0) scale(0.94); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes cap-btn-emerge-9s {
          0% { opacity: 0; transform: translate3d(0, 10px, 0); pointer-events: none; }
          100% { opacity: 1; transform: translate3d(0, 0, 0); pointer-events: auto; }
        }
        @keyframes cap-cta-fade-30s {
          0% { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes cap-shake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-6px); }
          40% { transform: translateX(6px); }
          60% { transform: translateX(-4px); }
          80% { transform: translateX(4px); }
        }
        @keyframes cap-final-reveal {
          0% { opacity: 0; transform: translate3d(0, 14px, 0); pointer-events: none; }
          100% { opacity: 1; transform: translate3d(0, 0, 0); pointer-events: auto; }
        }
        .cap-anim-badge { animation: cap-badge-in 1.2s cubic-bezier(0.16, 1, 0.3, 1) both; }
        .cap-anim-q { animation: cap-slide-left 1.3s cubic-bezier(0.16, 1, 0.3, 1) 1.4s both; }
        .cap-anim-opt-1 { animation: cap-slide-left 0.45s cubic-bezier(0.16, 1, 0.3, 1) 3.1s both; }
        .cap-anim-opt-2 { animation: cap-slide-left 0.45s cubic-bezier(0.16, 1, 0.3, 1) 3.5s both; }
        .cap-anim-opt-3 { animation: cap-slide-left 0.45s cubic-bezier(0.16, 1, 0.3, 1) 3.8s both; }
        .cap-anim-confirm-3s { animation: cap-slide-up 0.6s cubic-bezier(0.16, 1, 0.3, 1) 3s both; }
        .cap-anim-delayed-9s { opacity: 0; pointer-events: none; animation: cap-btn-emerge-9s 0.8s cubic-bezier(0.16, 1, 0.3, 1) 9s forwards; }
        .cap-anim-fade-30s { opacity: 0; animation: cap-cta-fade-30s 30s ease-out 5s forwards; }
        .cap-anim-shake { animation: cap-shake 0.55s ease-in-out; }
        .cap-final-beat-1 { animation: cap-final-reveal 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0s both; }
        .cap-final-beat-2-audio { opacity: 0; pointer-events: none; animation: cap-final-reveal 0.9s cubic-bezier(0.16, 1, 0.3, 1) 2.4s forwards; }
        .cap-final-beat-3-audio { opacity: 0; pointer-events: none; animation: cap-final-reveal 1.0s cubic-bezier(0.16, 1, 0.3, 1) 5.8s forwards; }
        .cap-final-beat-4-audio { opacity: 0; pointer-events: none; animation: cap-final-reveal 0.9s cubic-bezier(0.16, 1, 0.3, 1) 8.8s forwards; }
        .cap-final-beat-2-noaudio { opacity: 0; pointer-events: none; animation: cap-final-reveal 1.0s cubic-bezier(0.16, 1, 0.3, 1) 2.4s forwards; }
        .cap-final-beat-3-noaudio { opacity: 0; pointer-events: none; animation: cap-final-reveal 0.9s cubic-bezier(0.16, 1, 0.3, 1) 6.8s forwards; }
      `}</style>

      {/* Audio element for Step 4B explainer note (ultra-compressed 71KB Opus primary + 134KB AAC fallback) */}
      {audioEnabled && (
        <audio
          key={audioUrl}
          ref={audioRef}
          preload="auto"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onLoadedMetadata={() => {
            if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
              setAudioDuration(audioRef.current.duration);
              setAudioError(false);
            }
          }}
          onTimeUpdate={() => {
            if (audioRef.current && !isScrubbing) {
              const t = audioRef.current.currentTime;
              setAudioCurrentTime(t);
              const dur = audioRef.current.duration || audioDuration || 48;
              if (!audioQualified && dur > 0 && t / dur >= 0.98) {
                setAudioQualified(true);
                triggerHaptic("success");
                trackFlow("audio_qualified_98pct", "engagement", {
                  stepName: "final_commitment",
                  extra: { position_seconds: Math.round(t), duration_seconds: Math.round(dur) },
                });
              }
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setAudioCurrentTime(0);
            setAudioQualified(true);
            triggerHaptic("success");
            trackFlow("completed_explainer_audio", "engagement", {
              stepName: "final_commitment",
              extra: { duration_seconds: Math.round(audioDuration) },
            });
          }}
        >
          {audioUrl === "/audio/final-cta.ogg" || audioUrl === "/audio/final-cta.mp3" ? (
            <>
              <source src="/audio/final-cta.ogg?v=2" type="audio/ogg; codecs=opus" />
              <source
                src="/audio/final-cta.m4a?v=2"
                type="audio/mp4"
                onError={() => {
                  setIsPlaying(false);
                  setAudioError(true);
                  trackFlow("audio_playback_error", "error", {
                    stepName: "final_commitment",
                    extra: { reason: "media_error" },
                  });
                }}
              />
            </>
          ) : (
            <source
              src={audioUrl}
              onError={() => {
                setIsPlaying(false);
                setAudioError(true);
                trackFlow("audio_playback_error", "error", {
                  stepName: "final_commitment",
                  extra: { reason: "media_error" },
                });
              }}
            />
          )}
        </audio>
      )}

      {createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Member setup"
          className={`fixed inset-0 z-[100] bg-ivory text-ink flex flex-col w-full h-[100dvh] overflow-y-auto px-4 sm:px-6 antialiased ${
            step === "final_commitment" && exitView === "none"
              ? "pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.65rem,env(safe-area-inset-bottom))]"
              : "pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          }`}
        >
          {/* Top Bar */}
          <div
            className={`w-full max-w-4xl mx-auto flex items-center justify-between border-b border-border-warm shrink-0 ${
              step === "final_commitment" && exitView === "none" ? "pb-2" : "pb-3.5"
            }`}
          >
            {exitView === "exit_prompt" || step === "bank_verifying" ? (
              <div className="w-16" aria-hidden="true" />
            ) : (
              <button
                type="button"
                onClick={() => goBackOneStep("ui")}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-paper border border-border-warm text-ink text-xs font-semibold hover:border-emerald-deep/40 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}

            <div className="flex items-center gap-2 text-emerald-deep">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                {exitView === "exit_prompt" ? "Member Help" : "Protected Member Setup"}
              </span>
            </div>
          </div>

          {/* Body */}
          <div
            className={`flex-1 flex flex-col mx-auto w-full ${
              step === "final_commitment" && exitView === "none"
                ? "justify-center max-w-md py-[clamp(0.45rem,1.4dvh,1.1rem)]"
                : "justify-start max-w-md py-6"
            }`}
          >
            {/* EXIT PROMPT */}
            {exitView === "exit_prompt" && (
              <div className="space-y-5 text-center py-6 animate-step-in">
                <div className="w-16 h-16 rounded-full bg-gold-soft border-2 border-border-gold text-gold-ink flex items-center justify-center mx-auto">
                  <HelpCircle className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-3xl font-semibold text-emerald-deep">Having a question?</h2>
                  <p className="text-sm text-ink-muted">Our team can answer by voice note or message.</p>
                </div>
                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("medium");
                      trackFlow("clicked_exit_prompt_help", "engagement", {
                        extra: { from_step: stepRef.current },
                      });
                      exitViewRef.current = "inquiry";
                      setExitView("inquiry");
                    }}
                    className="btn-gold btn-lg w-full"
                  >
                    <HelpCircle className="w-5 h-5" />
                    Ask a Question
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      trackFlow("clicked_exit_prompt_continue", "navigation", {
                        direction: "forward",
                        extra: { resuming_step: stepRef.current },
                      });
                      exitViewRef.current = "none";
                      setExitView("none");
                    }}
                    className="btn-secondary w-full"
                  >
                    Continue Setup
                  </button>
                  {/* Almost invisible skip button (intentional tested psychology) */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        trackFlow("clicked_exit_prompt_skip", "navigation", {
                          direction: "back",
                          immediate: true,
                          extra: { from_step: stepRef.current },
                        });
                        forceExitToDashboard("exit_prompt_skip");
                      }}
                      className="px-3 py-1 text-[11px] font-normal text-ink-muted/[0.22] hover:text-ink-muted/50 transition-colors select-none cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* NORMAL STEPS */}
            {exitView === "none" && (
              <>
                {/* STEP 1: PAYOUT PREFERENCE */}
                {step === "payout_method" && (
                  <div className="space-y-5">
                    <div>
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-soft text-emerald-deep border border-border-emerald ${
                          isForward ? "cap-anim-badge" : ""
                        }`}
                      >
                        Step 1 of 4 · Payout Preference
                      </span>
                    </div>

                    <h1
                      className={`font-display text-2xl sm:text-3xl font-semibold text-emerald-deep leading-snug ${
                        isForward ? "cap-anim-q" : ""
                      }`}
                    >
                      How would you like to receive your Wednesday collections?
                    </h1>

                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSelectPayout("bank")}
                        className={`w-full p-5 text-left rounded-2xl bg-paper border border-border-emerald hover:border-emerald-deep active:scale-[0.99] transition-all space-y-2.5 shadow-sm cursor-pointer ${
                          isForward ? "cap-anim-opt-1" : ""
                        }`}
                      >
                        <span className="inline-flex text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-soft text-emerald-deep border border-border-emerald">
                          Recommended
                        </span>
                        <div className="flex items-center gap-3.5">
                          <div className="w-12 h-12 rounded-xl bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0">
                            <Building2 className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="font-bold text-base text-ink">Send directly to my Bank</div>
                            <div className="text-xs text-ink-muted mt-0.5">
                              Straight into your personal Nigerian bank account
                            </div>
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPayout("wallet")}
                        className={`w-full p-5 text-left rounded-2xl bg-paper border border-border-warm hover:border-emerald-deep/50 active:scale-[0.99] transition-all flex items-center gap-3.5 shadow-sm cursor-pointer ${
                          isForward ? "cap-anim-opt-2" : ""
                        }`}
                      >
                        <div className="w-12 h-12 rounded-xl bg-gold-soft text-gold-ink flex items-center justify-center shrink-0">
                          <Wallet className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="font-bold text-base text-ink">Keep inside my CAP balance</div>
                          <div className="text-xs text-ink-muted mt-0.5">
                            Collect inside your balance and withdraw when ready
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 2A: BANK ENTRY */}
                {step === "bank_entry" && (
                  <div className="space-y-5">
                    <div>
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-soft text-emerald-deep border border-border-emerald ${
                          isForward ? "cap-anim-badge" : ""
                        }`}
                      >
                        Step 2 of 4 · Your Bank Account
                      </span>
                    </div>

                    <div className={`space-y-1.5 ${isForward ? "cap-anim-q" : ""}`}>
                      <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep leading-snug">
                        Where should your collections go?
                      </h1>
                      <p className="text-sm text-ink-muted">
                        Choose your Nigerian bank account for smooth Wednesday payouts.
                      </p>
                    </div>

                    {bankError && <AlertBanner tone="error">{bankError}</AlertBanner>}

                    <div className="space-y-4 pt-1">
                      <div className={isForward ? "cap-anim-opt-1" : ""}>
                        <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                          Choose Your Bank
                        </label>
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => {
                              const nextOpen = !bankPickerOpenRef.current;
                              bankPickerOpenRef.current = nextOpen;
                              setBankPickerOpen(nextOpen);
                              if (nextOpen) {
                                // #5: Push gesture-backed cushion synchronously before opening bank picker
                                ladderRef.current?.pushStep("bank_picker");
                                trackFlow("opened_bank_picker", "button_click", {
                                  stepName: "bank_entry",
                                });
                              } else if (ladderRef.current && ladderRef.current.getDepth() > 1) {
                                void ladderRef.current.popSilent(1);
                              }
                            }}
                            className="input-field flex items-center justify-between text-left font-semibold cursor-pointer"
                          >
                            <span className={selectedBankName ? "text-ink" : "text-ink-muted font-normal"}>
                              {selectedBankName || "Tap to select your bank"}
                            </span>
                            {banksLoading && !selectedBankName ? (
                              <Loader2 className="w-4 h-4 text-ink-muted animate-spin shrink-0" />
                            ) : (
                              <Search className="w-4 h-4 text-ink-muted shrink-0" />
                            )}
                          </button>

                          {bankPickerOpen && (
                            <div className="rounded-2xl border border-border-warm bg-paper shadow-lg p-3 space-y-2">
                              <input
                                type="text"
                                autoFocus
                                value={bankSearch}
                                onChange={(e) => {
                                  const q = e.target.value;
                                  setBankSearch(q);
                                  const clean = q.trim().toLowerCase();
                                  if (clean.length >= 2 && clean !== lastBankSearchLoggedRef.current) {
                                    lastBankSearchLoggedRef.current = clean;
                                    trackFlow("searched_bank_list", "form_input", {
                                      stepName: "bank_entry",
                                      extra: { query_length: clean.length },
                                    });
                                  }
                                }}
                                placeholder="Search bank name..."
                                className="input-field !min-h-[44px] text-sm"
                              />
                              <div className="max-h-52 overflow-y-auto divide-y divide-sand">
                                {filteredBanks.length === 0 ? (
                                  <div className="py-5 text-center space-y-2">
                                    <p className="text-sm text-ink-muted">No matching bank found.</p>
                                    {!banksLiveLoaded && (
                                      <button
                                        type="button"
                                        disabled={banksLoading}
                                        onClick={() => void loadLiveBanks()}
                                        className="text-xs font-semibold text-emerald-deep underline underline-offset-4 cursor-pointer"
                                      >
                                        {banksLoading ? "Refreshing bank list..." : "Refresh full bank list"}
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  filteredBanks.map((b) => (
                                    <button
                                      key={`${b.code}-${b.name}`}
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic("selection");
                                        setSelectedBankCode(b.code);
                                        setSelectedBankName(b.name);
                                        setAccountName("");
                                        setBankError(null);
                                        bankPickerOpenRef.current = false;
                                        setBankPickerOpen(false);
                                        if (ladderRef.current && ladderRef.current.getDepth() > 1) {
                                          void ladderRef.current.popSilent(1);
                                        }
                                        setBankSearch("");
                                        trackFlow("selected_destination_bank", "form_choice", {
                                          stepName: "bank_entry",
                                          extra: { bank_name: b.name, bank_code: b.code },
                                        });
                                      }}
                                      className={`w-full text-left px-3 py-2.5 text-sm font-semibold rounded-lg hover:bg-emerald-soft/60 cursor-pointer ${
                                        selectedBankCode === b.code ? "text-emerald-deep bg-emerald-soft/50" : "text-ink"
                                      }`}
                                    >
                                      {b.name}
                                    </button>
                                  ))
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className={isForward ? "cap-anim-opt-2" : ""}>
                        <label
                          className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5"
                          htmlFor="actNuban"
                        >
                          10-Digit Account Number
                        </label>
                        <input
                          id="actNuban"
                          type="tel"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          autoComplete="off"
                          maxLength={10}
                          value={accountNumber}
                          placeholder="0123456789"
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                            setAccountNumber(val);
                            setAccountName("");
                            setBankError(null);
                            if (val.length === 10) {
                              e.currentTarget.blur();
                              triggerHaptic("success");
                              if (bank10DigitLoggedRef.current !== val.slice(-4)) {
                                bank10DigitLoggedRef.current = val.slice(-4);
                                trackFlow("completed_10_digit_account_entry", "form_input", {
                                  stepName: "bank_entry",
                                  extra: { account_number_last4: val.slice(-4) },
                                });
                              }
                              window.setTimeout(() => {
                                verifyBtnRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                              }, 200);
                            }
                          }}
                          className="input-field !text-2xl !font-bold tracking-[0.14em] font-mono num !min-h-[58px]"
                        />
                      </div>

                      {canVerifyBank && (!isForward || bankFieldsRevealed) && (
                        <div className="pt-2 animate-step-in">
                          <button
                            ref={verifyBtnRef}
                            type="button"
                            onClick={() => void handleVerifyBank()}
                            className="btn-primary btn-lg w-full"
                          >
                            Verify Account Details
                            <ArrowRight className="w-5 h-5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 2B: 5-SECOND ANTICIPATION SPINNER (real live Korapay NIBSS call in parallel!) */}
                {step === "bank_verifying" && (
                  <div className="text-center py-10 space-y-6 animate-step-in">
                    <div className="mx-auto w-20 h-20 rounded-full bg-emerald-soft border-2 border-emerald-deep/25 flex items-center justify-center animate-pulse">
                      <Building2 className="w-9 h-9 text-emerald-deep" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">
                        Verifying Account Details…
                      </h2>
                      <p className="text-sm text-ink-muted">Confirming with NIBSS banking network</p>
                    </div>
                    <div className="max-w-xs mx-auto space-y-3 text-left pt-2 text-sm">
                      <div className="flex items-center gap-3 text-ink-body">
                        <Loader2 className="w-4 h-4 text-emerald-deep animate-spin shrink-0" />
                        <span>Connecting to Nigerian banking switch…</span>
                      </div>
                      {verifyStage >= 2 && (
                        <div className="flex items-center gap-3 text-emerald-deep font-medium animate-step-in">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Bank routing confirmed ({selectedBankName})</span>
                        </div>
                      )}
                      {verifyStage >= 3 && (
                        <div className="flex items-center gap-3 text-emerald-deep font-medium animate-step-in">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Checking account holder name…</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 2C: VERIFIED PAYOUT ACCOUNT CERTIFICATE CARD */}
                {step === "bank_confirm" && (
                  <div className="space-y-6 animate-step-in pt-1">
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-[0.08em] bg-emerald-soft text-emerald-deep border border-border-emerald/70">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Verified by NIBSS
                      </span>
                      <h1 className="font-display text-[28px] sm:text-3xl font-semibold text-emerald-deep leading-tight">
                        Is this your account?
                      </h1>
                      <p className="text-sm text-ink-muted leading-relaxed">
                        Check the name below before we link it for Wednesdays.
                      </p>
                    </div>

                    <div className="overflow-hidden rounded-[22px] bg-paper border border-border-emerald/70 shadow-[0_16px_38px_-24px_rgba(14,75,58,0.3)]">
                      <div className="h-[3px] w-full bg-gold" />

                      <div className="px-5 pt-5 pb-4 space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                              Account Holder
                            </div>
                            <div className="font-display text-[22px] sm:text-[24px] font-semibold text-emerald-deep leading-snug tracking-[-0.01em] break-words">
                              {formatAccountHolderName(accountName)}
                            </div>
                          </div>
                          <SealMark size={34} variant="gold" className="shrink-0 mt-0.5" />
                        </div>

                        <div className="grid grid-cols-[1fr_auto] items-end gap-4 pt-4 border-t border-sand">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-muted">
                              Bank
                            </div>
                            <div className="text-[15px] font-semibold text-ink leading-snug break-words">
                              {selectedBankName}
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-muted">
                              Account No
                            </div>
                            <div className="text-[15px] font-semibold num tracking-[0.06em] whitespace-nowrap">
                              <span className="text-ink-muted/70 mr-1">••••</span>
                              <span className="text-ink">{accountNumber.slice(-4)}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="bg-emerald-soft/65 border-t border-border-emerald/55 px-5 py-3 flex items-center gap-2 text-xs font-medium text-emerald-deep">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Linked exclusively to your Wednesday collections</span>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic("medium");
                          trackFlow("confirmed_bank_payout_account", "form_confirm", {
                            stepName: "bank_confirm",
                            direction: "forward",
                          });
                          goForward("notif_select");
                        }}
                        className="btn-primary btn-lg w-full"
                      >
                        Yes, this is my account
                        <ArrowRight className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          trackFlow("clicked_change_bank_account", "button_click", {
                            stepName: "bank_confirm",
                            direction: "back",
                            fromStep: "bank_confirm",
                            toStep: "bank_entry",
                          });
                          // #14: Pop 1 ladder entry when stepping back via "Use a different account"
                          if (ladderRef.current && ladderRef.current.getDepth() > 1) {
                            void ladderRef.current.popSilent(1);
                          }
                          stepRef.current = "bank_entry";
                          setBankFieldsRevealed(true);
                          setNavDir("back");
                          setStep("bank_entry");
                        }}
                        className="w-full py-2.5 text-center text-sm font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
                      >
                        Use a different account
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3A: ALERT CHANNEL */}
                {step === "notif_select" && (
                  <div className="space-y-5">
                    <div>
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-soft text-emerald-deep border border-border-emerald ${
                          isForward ? "cap-anim-badge" : ""
                        }`}
                      >
                        Step 3 of 4 · Collection Updates
                      </span>
                    </div>
                    <h1
                      className={`font-display text-2xl sm:text-3xl font-semibold text-emerald-deep leading-snug ${
                        isForward ? "cap-anim-q" : ""
                      }`}
                    >
                      Where should we send your Wednesday collection updates?
                    </h1>
                    <div className="space-y-3 pt-1">
                      {[
                        { id: "whatsapp" as const, label: "WhatsApp Message", icon: MessageSquare },
                        { id: "sms" as const, label: "Standard SMS Text", icon: Smartphone },
                        { id: "email" as const, label: "Email Address", icon: Mail },
                      ].map((opt, idx) => {
                        const Icon = opt.icon;
                        const animCls =
                          isForward ? (idx === 0 ? "cap-anim-opt-1" : idx === 1 ? "cap-anim-opt-2" : "cap-anim-opt-3") : "";
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              triggerHaptic("selection");
                              setNotifMethod(opt.id);
                              setNotifContact("");
                              setNotifError(null);
                              trackFlow("chose_alert_channel", "form_choice", {
                                stepName: "notif_select",
                                direction: "forward",
                                extra: { notif_channel: opt.id },
                              });
                              goForward("notif_input");
                            }}
                            className={`w-full p-4 rounded-2xl bg-paper border border-border-warm hover:border-emerald-deep active:scale-[0.99] transition-all flex items-center gap-4 text-left shadow-sm cursor-pointer ${animCls}`}
                          >
                            <div className="w-11 h-11 rounded-xl bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0">
                              <Icon className="w-5 h-5" />
                            </div>
                            <span className="font-bold text-base text-ink">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* STEP 3B: CONTACT LINE */}
                {step === "notif_input" && (
                  <div className="space-y-5 animate-step-in">
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-soft text-emerald-deep border border-border-emerald">
                      Step 3 of 4 · Contact Line
                    </span>
                    <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">
                      Enter your {notifMethod === "email" ? "email address" : `${notifMethod.toUpperCase()} number`}
                    </h1>
                    {notifError && <AlertBanner tone="error">{notifError}</AlertBanner>}
                    <div className="space-y-4 pt-1">
                      {notifMethod === "email" ? (
                        <input
                          type="email"
                          autoFocus
                          autoComplete="off"
                          enterKeyHint="next"
                          value={notifContact}
                          onChange={(e) => {
                            setNotifContact(e.target.value);
                            if (notifError) setNotifError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleNotifContinue();
                            }
                          }}
                          placeholder="yourname@example.com"
                          className="input-field"
                        />
                      ) : (
                        <NigerianPhoneInput
                          id="actNotifPhone"
                          value={notifContact}
                          autoFocus
                          autoComplete="off"
                          enterKeyHint="next"
                          onChange={(next) => {
                            setNotifContact(next);
                            if (notifError) setNotifError(null);
                          }}
                          onEnter={handleNotifContinue}
                          helperText={
                            notifMethod === "whatsapp"
                              ? "We will send your Wednesday updates to this WhatsApp number."
                              : "We will send your Wednesday updates by SMS to this number."
                          }
                        />
                      )}
                      <button
                        type="button"
                        disabled={!canProceedNotif}
                        onClick={handleNotifContinue}
                        className="btn-primary btn-lg w-full"
                      >
                        Continue
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3C: 3-SECOND DELAYED CONFIRM */}
                {step === "notif_confirm" && (
                  <div className="space-y-5 animate-step-in">
                    <div className="w-12 h-12 rounded-2xl bg-gold-soft text-gold-ink flex items-center justify-center">
                      <AlertCircle className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-gold-ink">
                        Quick Check
                      </span>
                      <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">
                        Is this contact line correct?
                      </h1>
                    </div>
                    <div className="card-surface p-5 space-y-1">
                      <div className="text-[11px] font-bold uppercase text-ink-muted">
                        {notifMethod === "email" ? "Alert Email" : `${notifMethod.toUpperCase()} Line`}
                      </div>
                      <div className="font-mono text-xl font-bold text-ink break-all">
                        {notifMethod === "email"
                          ? notifContact.trim()
                          : normalizedNotifPhone
                            ? formatNigerianPhoneInternational(normalizedNotifPhone)
                            : notifContact}
                      </div>
                    </div>
                    <div className={`space-y-2.5 pt-1 ${isForward ? "cap-anim-confirm-3s" : ""}`}>
                      <button type="button" onClick={handleConfirmContact} className="btn-primary btn-lg w-full">
                        Yes, Confirm &amp; Continue
                        <ArrowRight className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          trackFlow("clicked_edit_alert_contact", "button_click", {
                            stepName: "notif_confirm",
                            direction: "back",
                            fromStep: "notif_confirm",
                            toStep: "notif_input",
                          });
                          // #14: Pop 1 ladder entry when stepping back via "Change Contact Line"
                          if (ladderRef.current && ladderRef.current.getDepth() > 1) {
                            void ladderRef.current.popSilent(1);
                          }
                          stepRef.current = "notif_input";
                          setNavDir("back");
                          setStep("notif_input");
                        }}
                        className="w-full py-2.5 text-center text-sm font-semibold text-ink-muted hover:text-ink cursor-pointer"
                      >
                        Change Contact Line
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 4A: HOW OUR CIRCLE WORKS (9s compact OR 30s fade-in -> 20s long reader) */}
                {step === "commitment_info" && (
                  <div className="space-y-4 animate-step-in">
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-soft text-emerald-deep border border-border-emerald">
                      Step 4 of 4 · How Our Circle Works
                    </span>
                    <h1 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep leading-snug">
                      How our Wednesday collections work
                    </h1>

                    {compactTextEnabled ? (
                      <>
                        <div className="card-surface p-5 space-y-4 text-sm text-ink-body leading-relaxed">
                          <div className="flex items-start gap-3">
                            <span className="w-6 h-6 rounded-full bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                              1
                            </span>
                            <p>
                              <strong className="text-ink">Guide family and friends you trust.</strong> Every verified
                              person who joins through your code brings real same-day cash straight to your balance.
                            </p>
                          </div>
                          <div className="flex items-start gap-3">
                            <span className="w-6 h-6 rounded-full bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                              2
                            </span>
                            <p>
                              <strong className="text-ink">Keep up with simple daily missions.</strong> Short everyday
                              actions — sharing community flyers and checking in — grow your credits and keep your
                              circle active.
                            </p>
                          </div>
                          <div className="flex items-start gap-3">
                            <span className="w-6 h-6 rounded-full bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                              3
                            </span>
                            <p>
                              <strong className="text-ink">Collect on Wednesdays with open rules.</strong>{" "}
                              Withdrawals run every Wednesday straight to your verified bank account.
                            </p>
                          </div>
                        </div>

                        <div className="pt-2 space-y-2.5">
                          <p className="text-xs font-bold text-gold-ink text-center uppercase tracking-wider">
                            Please take a moment to read above
                          </p>
                          <div className={compactUnlocked ? "animate-step-in" : "cap-anim-delayed-9s"}>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("medium");
                                setCompactUnlocked(true);
                                trackFlow("clicked_continue_from_compact_info", "funnel_decision", {
                                  stepName: "commitment_info",
                                  direction: "forward",
                                });
                                goForward("final_commitment");
                              }}
                              className="btn-primary btn-lg w-full"
                            >
                              I Understand &amp; Continue
                              <ArrowRight className="w-5 h-5" />
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-4">
                        <div className="card-surface p-5 text-sm text-ink-body leading-relaxed">
                          We keep every rule open in plain daylight. Please read the full note before moving to the
                          final step.
                        </div>
                        <div className={isForward ? "cap-anim-fade-30s space-y-2" : "space-y-2"}>
                          <p className="text-xs font-bold text-gold-ink text-center uppercase tracking-wider">
                            Must Read Before Proceeding
                          </p>
                          <button type="button" onClick={openLongReader} className="btn-primary btn-lg w-full">
                            <BookOpen className="w-5 h-5" />
                            Tap to Read How It Works
                            <ArrowRight className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 4B: FINAL COMMITMENT — Zero-scroll fluid mobile layout + staggered top-to-bottom reveal */}
                {step === "final_commitment" && (
                  <div className="space-y-[clamp(0.5rem,1.4dvh,0.9rem)]">
                    {/* Beat 1: Header + Verified Bank */}
                    <div className={`space-y-1 ${shouldStaggerFinal ? "cap-final-beat-1" : "animate-step-in"}`}>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-gold-soft text-gold-ink border border-border-gold">
                        Final Step
                      </span>
                      <h1 className="font-display text-[clamp(1.38rem,5.4vw,1.85rem)] font-semibold text-emerald-deep leading-tight">
                        Take your seat, {firstName}
                      </h1>
                      {displayBankName && displayBankLast4 && (
                        <div className="flex items-start gap-1.5 text-xs font-semibold text-emerald-deep leading-snug">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            {displayBankName} (•••• {displayBankLast4}) · Ready for Wednesdays
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Beat 2 (audio ON): Audio explainer (98% listen lock, zero text truncation) */}
                    {audioEnabled && (
                      <div
                        className={`card-surface p-[clamp(0.75rem,1.6dvh,1rem)] flex items-center gap-3 transition-colors ${
                          shouldStaggerFinal ? "cap-final-beat-2-audio" : ""
                        } ${
                          audioQualified
                            ? "border-emerald-deep/40 bg-emerald-soft/25"
                            : !isPlaying
                              ? "border-emerald-deep/30"
                              : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleAudio()}
                          aria-label={isPlaying ? "Pause note" : "Play note"}
                          className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-emerald-deep hover:bg-emerald-mid text-white flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all ${
                            !isPlaying && !audioQualified ? "ring-4 ring-emerald-deep/20 animate-pulse" : ""
                          }`}
                        >
                          {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                        </button>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div
                            className={`flex items-start gap-1.5 text-xs font-bold leading-snug ${
                              audioQualified ? "text-emerald-deep" : "text-ink"
                            }`}
                          >
                            {audioQualified ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-deep shrink-0 mt-0.5" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 text-emerald-deep shrink-0 mt-0.5" />
                            )}
                            <span>
                              {audioQualified
                                ? "Note complete — ready to join"
                                : isPlaying
                                  ? "Listening to your note…"
                                  : "Listen to this short note"}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={audioDuration || 47}
                            step={0.1}
                            value={Math.min(audioCurrentTime, audioDuration || 47)}
                            onPointerDown={() => setIsScrubbing(true)}
                            onPointerCancel={() => setIsScrubbing(false)}
                            onTouchEnd={() => setIsScrubbing(false)}
                            onPointerUp={(e) => {
                              setIsScrubbing(false);
                              const seekVal = parseFloat(e.currentTarget.value) || 0;
                              const dur = audioDuration || 47;
                              if (!audioQualified && dur > 0 && seekVal / dur >= 0.98) {
                                setAudioQualified(true);
                                triggerHaptic("success");
                                trackFlow("audio_qualified_98pct", "engagement", {
                                  stepName: "final_commitment",
                                  extra: {
                                    position_seconds: Math.round(seekVal),
                                    duration_seconds: Math.round(dur),
                                  },
                                });
                              }
                              trackFlow("scrubbed_explainer_audio", "engagement", {
                                stepName: "final_commitment",
                                extra: { seek_position_seconds: Math.round(seekVal) },
                              });
                            }}
                            onChange={(e) => {
                              const next = parseFloat(e.target.value);
                              setAudioCurrentTime(next);
                              if (audioRef.current && audioRef.current.readyState >= 1) {
                                audioRef.current.currentTime = next;
                              }
                            }}
                            className="w-full h-1.5 bg-sand rounded-lg appearance-none cursor-pointer accent-emerald-deep block"
                          />
                          <div className="flex justify-between text-[11px] font-mono text-ink-muted tabular-nums">
                            <span>{formatAudioTime(audioCurrentTime)}</span>
                            <span>{formatAudioTime(audioDuration)}</span>
                          </div>
                          {audioError && (
                            <p className="text-xs text-crimson">
                              Audio note is still being prepared. Check back shortly.
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Beat 3 (audio ON) / Beat 2 (audio OFF): Two-column Money Card (big crossed-out anchor, smaller calm entry) */}
                    <div
                      className={
                        shouldStaggerFinal
                          ? audioEnabled
                            ? "cap-final-beat-3-audio"
                            : "cap-final-beat-2-noaudio"
                          : ""
                      }
                    >
                      {hasAnchorDiscount ? (
                        <div className="rounded-2xl bg-paper border-2 border-emerald-deep/75 p-[clamp(0.75rem,1.6dvh,1rem)] space-y-2.5 shadow-sm">
                          <div className="flex items-end justify-between gap-3 border-b border-sand pb-2.5">
                            <div className="space-y-1 min-w-0">
                              <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-muted">
                                Standard entry
                              </span>
                              <span className="block font-display text-[clamp(1.75rem,6.4vw,2.2rem)] font-bold line-through text-ink-muted decoration-ink-muted/75 decoration-2 tracking-tight leading-none num">
                                {formatNgn(anchorPriceNgn)}
                              </span>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-gold-soft text-gold-ink border border-border-gold num">
                                Save {formatNgn(savingsNgn)}
                              </span>
                              <div className="font-display text-[clamp(1.25rem,4.6vw,1.55rem)] font-bold text-emerald-deep tracking-tight leading-none num">
                                {formatNgn(entryPriceNgn)}
                              </div>
                              <span className="block text-[11px] font-semibold text-ink-muted">One-time only</span>
                            </div>
                          </div>

                          <p className="text-[13.5px] font-semibold text-ink leading-snug break-words">
                            You qualified for a surprise reduction — your one-time seat today is only{" "}
                            <strong className="text-emerald-deep num">{formatNgn(entryPriceNgn)}</strong>.
                          </p>

                          <p className="rounded-xl bg-parchment/80 border border-border-warm px-3 py-2 text-xs text-ink-body leading-snug break-words">
                            <strong className="text-ink">Waiting for you right now:</strong> Stay on this page and
                            complete your seat today at{" "}
                            <strong className="text-emerald-deep num">{formatNgn(entryPriceNgn)}</strong>, while the
                            normal <span className="num font-semibold">{formatNgn(anchorPriceNgn)}</span> is still
                            reduced for you.
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-paper border border-border-warm p-[clamp(0.75rem,1.6dvh,1rem)] flex items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <span className="block text-sm font-semibold text-ink">One-Time Entry</span>
                            <span className="block text-xs text-ink-muted">Paid once · Yours permanently</span>
                          </div>
                          <span className="font-display text-[clamp(1.85rem,6.5vw,2.35rem)] font-bold text-emerald-deep num shrink-0">
                            {formatNgn(entryPriceNgn)}
                          </span>
                        </div>
                      )}
                    </div>

                    {checkoutError && <AlertBanner tone="error">{checkoutError}</AlertBanner>}

                    {/* Beat 4 (audio ON) / Beat 3 (audio OFF): Direct payment CTA gate */}
                    <div
                      className={`space-y-2 ${
                        shouldStaggerFinal
                          ? audioEnabled
                            ? "cap-final-beat-4-audio"
                            : "cap-final-beat-3-noaudio"
                          : ""
                      }`}
                    >
                      {audioEnabled && !audioQualified ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isPlaying) {
                              trackFlow("tapped_locked_audio_cta_to_play", "engagement", {
                                stepName: "final_commitment",
                              });
                              void handleToggleAudio();
                            }
                          }}
                          className={`w-full min-h-[50px] rounded-2xl border px-4 py-2.5 text-[13.5px] font-semibold flex items-center justify-center gap-2 text-center whitespace-normal leading-snug transition-colors ${
                            isPlaying
                              ? "bg-emerald-soft/45 border-border-emerald text-emerald-deep cursor-default"
                              : "bg-parchment border-border-warm text-ink-body hover:border-emerald-deep/40 cursor-pointer"
                          }`}
                        >
                          <Volume2 className="w-4 h-4 shrink-0 text-emerald-deep" />
                          <span>
                            {isPlaying
                              ? `Listening to your note… (${audioRemainingSec}s left)`
                              : "Tap Play above to listen first"}
                          </span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={checkoutBusy}
                            onClick={() => {
                              pauseAudio();
                              triggerHaptic("medium");
                              trackFlow(
                                audioEnabled
                                  ? "clicked_join_pay_after_audio"
                                  : "clicked_join_pay_audio_disabled",
                                "conversion",
                                {
                                  stepName: "final_commitment",
                                  direction: "forward",
                                  immediate: true,
                                  extra: {
                                    audio_qualified: audioQualified,
                                    amount_ngn: entryPriceNgn,
                                    anchor_price_ngn: anchorPriceNgn,
                                    has_anchor_discount: hasAnchorDiscount,
                                  },
                                },
                              );
                              void handleStartEntryPayment();
                            }}
                            className="btn-primary btn-lg w-full whitespace-normal leading-snug text-center"
                          >
                            {checkoutBusy ? (
                              <>
                                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                                <span>Opening secure payment...</span>
                              </>
                            ) : (
                              <>
                                <span className="whitespace-normal leading-snug text-center">
                                  Take My Seat Now · {formatNgn(entryPriceNgn)}
                                </span>
                                <ArrowRight className="w-5 h-5 shrink-0" />
                              </>
                            )}
                          </button>

                          {lastPaymentRef && !checkoutBusy && (
                            <button
                              type="button"
                              onClick={() => {
                                trackFlow("clicked_i_have_paid_verify", "payment", {
                                  stepName: "final_commitment",
                                  direction: "forward",
                                  immediate: true,
                                  extra: { reference: lastPaymentRef },
                                });
                                void flushTelemetry(true);
                                void exitAndNavigate(
                                  `/payment/verify?reference=${encodeURIComponent(lastPaymentRef)}`,
                                );
                              }}
                              className="w-full py-1 text-center text-xs font-semibold text-emerald-deep underline underline-offset-2 cursor-pointer"
                            >
                              Already completed your transfer? Verify my payment
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div
            className={`border-t border-border-warm flex items-center justify-center gap-2 text-ink-muted text-xs shrink-0 ${
              step === "final_commitment" && exitView === "none" ? "pt-2" : "pt-3"
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Protected bank verification · Powered by Korapay</span>
          </div>

          {/* FULL LONG EXPLAINER READER OVERLAY (when compactTextEnabled = false) */}
          {showExplainerReader && (
            <div className="fixed inset-0 z-[120] bg-ivory flex flex-col overflow-hidden animate-step-in">
              <div className="flex items-center justify-between px-5 py-4 border-b border-border-warm shrink-0 bg-paper">
                <div className="flex items-center gap-2 text-emerald-deep">
                  <FileText className="w-5 h-5" />
                  <span className="font-bold text-sm">How Our Circle Works</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    trackFlow("closed_long_explainer_reader", "engagement", {
                      direction: "back",
                      extra: {
                        source: "close_button",
                        scroll_milestones_count: readerScrollMilestonesRef.current.size,
                      },
                    });
                    closeLongReader({ popCushion: true });
                  }}
                  aria-label="Close reader"
                  className="w-9 h-9 rounded-full bg-parchment flex items-center justify-center text-ink cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div
                onScroll={(e) => {
                  const target = e.currentTarget;
                  const maxScroll = target.scrollHeight - target.clientHeight;
                  if (maxScroll <= 0) return;
                  const pct = Math.round((target.scrollTop / maxScroll) * 100);
                  for (const m of [25, 50, 75, 100]) {
                    if (pct >= m && !readerScrollMilestonesRef.current.has(m)) {
                      readerScrollMilestonesRef.current.add(m);
                      trackFlow("scrolled_long_explainer", "engagement", {
                        stepName: "commitment_info",
                        extra: { scroll_percent: m },
                      });
                    }
                  }
                }}
                className="flex-1 overflow-y-auto px-5 py-6 space-y-5 text-sm leading-relaxed max-w-md mx-auto w-full text-ink-body"
              >
                <div className="space-y-2">
                  <h3 className="font-display text-xl font-semibold text-emerald-deep">
                    1. Your Circle &amp; Trusted Word
                  </h3>
                  <p>
                    The family, relations, and friends who already trust you are our strength here. Each verified
                    member you guide in brings real same-day cash straight to your balance.
                  </p>
                </div>

                {readerFiveSecPassed && (
                  <>
                    <div className="space-y-2 pt-3 border-t border-border-warm animate-step-in">
                      <h3 className="font-display text-xl font-semibold text-emerald-deep">
                        2. Gentle Daily Missions
                      </h3>
                      <p>
                        Simple daily actions — sharing community flyers, checking in, and encouraging your circle —
                        earn credits that boost your shop listing and daily standing.
                      </p>
                    </div>
                    <div className="space-y-2 pt-3 border-t border-border-warm animate-step-in">
                      <h3 className="font-display text-xl font-semibold text-emerald-deep">
                        3. Reliable Wednesday Collections
                      </h3>
                      <p>
                        Withdrawals follow our regular Wednesday schedule, sent straight to your verified Nigerian bank
                        account.
                      </p>
                    </div>
                  </>
                )}

                <div className="pt-4 pb-8 space-y-3">
                  {readerEarlyHint && (
                    <AlertBanner tone="warning">
                      Please take a moment to read all three points above before continuing.
                    </AlertBanner>
                  )}
                  {readerUnlocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("success");
                        trackFlow("clicked_continue_from_long_explainer", "conversion", {
                          stepName: "commitment_info",
                          direction: "forward",
                          extra: { scroll_milestones_count: readerScrollMilestonesRef.current.size },
                        });
                        closeLongReader();
                        goForward("final_commitment", { skipPush: true });
                      }}
                      className="btn-primary btn-lg w-full"
                    >
                      I Have Read &amp; Understand
                      <ArrowRight className="w-5 h-5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("error");
                        trackFlow("tapped_locked_explainer_button_early", "engagement", {
                          stepName: "commitment_info",
                        });
                        setReaderEarlyShake(true);
                        setReaderEarlyHint(true);
                        window.setTimeout(() => setReaderEarlyShake(false), 600);
                      }}
                      className={`w-full min-h-[54px] rounded-2xl bg-parchment border border-border-warm text-ink-muted text-sm font-semibold flex items-center justify-center gap-2 px-4 cursor-pointer ${
                        readerEarlyShake ? "cap-anim-shake" : ""
                      }`}
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>Please read the notes above — it is important</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>,
        document.body,
      )}

      {/* EXIT-INTENT VOICE/TEXT INQUIRY SHEET */}
      <ExitIntentInquiry
        open={exitView === "inquiry"}
        source="activation_flow"
        registerBackHandler={registerInquiryBackHandler}
        onResume={() => {
          exitViewRef.current = "none";
          setExitView("none");
        }}
        onSkip={() => void forceExitToDashboard("inquiry_skip")}
      />
    </>
  );
}
