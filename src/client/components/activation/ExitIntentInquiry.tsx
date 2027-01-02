import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Loader2, Mic } from "lucide-react";
import { ApiError, apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { trackTelemetryEvent } from "../../lib/telemetry";
import { SealMark } from "../SealMark";
import { VoiceNoteRecorder } from "./VoiceNoteRecorder";

export function ExitIntentInquiry({
  open,
  source = "activation_flow",
  registerBackHandler,
  onResume,
  onSkip,
}: {
  open: boolean;
  source?: string;
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  onResume: () => void;
  onSkip: () => void;
}) {
  if (!open || typeof document === "undefined") return null;
  return (
    <ExitIntentInquiryModal
      source={source}
      registerBackHandler={registerBackHandler}
      onResume={onResume}
      onSkip={onSkip}
    />
  );
}

function ExitIntentInquiryModal({
  source,
  registerBackHandler,
  onResume,
  onSkip,
}: {
  source: string;
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  onResume: () => void;
  onSkip: () => void;
}) {
  const [stage, setStage] = useState<"need_help" | "inquiry_sent">("need_help");
  const [selectedMode, setSelectedMode] = useState<"none" | "voice" | "type">("none");
  const [question, setQuestion] = useState("");
  const [voiceNote, setVoiceNote] = useState<{ dataUrl: string; mime: string; durationSec: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stageRef = useRef(stage);
  const selectedModeRef = useRef(selectedMode);
  const submittingRef = useRef(submitting);
  const onResumeRef = useRef(onResume);

  useEffect(() => {
    stageRef.current = stage;
    selectedModeRef.current = selectedMode;
    submittingRef.current = submitting;
    onResumeRef.current = onResume;
  }, [stage, selectedMode, submitting, onResume]);

  useEffect(() => {
    if (!registerBackHandler) return;
    const handleSubStepBack = () => {
      // #17: Absorb Hardware Back while uploading a voice note / sending message
      if (submittingRef.current) {
        return true;
      }
      // #17: Once submitted, Hardware Back resumes setup cleanly instead of bouncing back to exit_prompt
      if (stageRef.current === "inquiry_sent") {
        trackTelemetryEvent("navigated_back_from_inquiry_sent", "navigation", {
          direction: "forward",
          metadata: { source },
        });
        onResumeRef.current();
        return true;
      }
      if (
        stageRef.current === "need_help" &&
        (selectedModeRef.current === "voice" || selectedModeRef.current === "type")
      ) {
        trackTelemetryEvent("navigated_back_from_inquiry_mode", "navigation", {
          direction: "back",
          metadata: { source, from_mode: selectedModeRef.current },
        });
        setError(null);
        setSelectedMode("none");
        return true;
      }
      return false;
    };
    registerBackHandler(handleSubStepBack);
    return () => registerBackHandler(null);
  }, [registerBackHandler, source]);

  useEffect(() => {
    trackTelemetryEvent(
      stage === "inquiry_sent" ? "viewed_inquiry_confirmation" : "viewed_exit_intent_inquiry",
      "funnel_step",
      {
        metadata: { source, stage },
      },
    );
  }, [source, stage]);

  const isDetailedEnough = question.trim().length >= 3;
  const hasVoice = Boolean(voiceNote);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!hasVoice && !isDetailedEnough) {
      triggerHaptic("error");
      setError("Please record a voice note or type a short question.");
      return;
    }

    setSubmitting(true);
    triggerHaptic("medium");
    trackTelemetryEvent("inquiry_submit_started", "lead_question", {
      metadata: {
        source,
        mode: hasVoice ? "voice" : "text",
        question_length: question.trim().length,
        has_voice_note: hasVoice,
        voice_duration_sec: voiceNote?.durationSec ?? 0,
      },
    });
    try {
      await apiFetch("/api/member/activation/inquiry", {
        body: {
          question: question.trim(),
          voiceDurationSec: voiceNote?.durationSec ?? 0,
          voiceMime: voiceNote?.mime ?? null,
          voiceDataUrl: voiceNote?.dataUrl ?? null,
          source,
        },
      });
      trackTelemetryEvent("inquiry_submitted_successfully", "lead_question", {
        immediate: true,
        metadata: {
          source,
          mode: hasVoice ? "voice" : "text",
          question_length: question.trim().length,
          has_voice_note: hasVoice,
          voice_duration_sec: voiceNote?.durationSec ?? 0,
        },
      });
      triggerHaptic("success");
      setStage("inquiry_sent");
    } catch (err) {
      triggerHaptic("error");
      const msg = err instanceof ApiError ? err.message : "Could not send message. Please try again.";
      trackTelemetryEvent("inquiry_submit_failed", "error", {
        metadata: { source, error_message: msg.slice(0, 140) },
      });
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ask our team"
      className="fixed inset-0 z-[150] bg-emerald-band text-ivory overflow-y-auto overscroll-contain antialiased"
    >
      <div className="min-h-[100dvh] w-full flex flex-col justify-center px-5 pt-[max(1.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto w-full max-w-[390px]">
          <div className="mb-7 flex items-center gap-2.5 select-none">
            <SealMark size={30} variant="gold" />
            <span className="font-display text-[15px] font-semibold tracking-tight text-ivory/95">
              Community Agent Program
            </span>
          </div>

          {stage === "need_help" ? (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-[28px] sm:text-[30px] font-semibold leading-[1.15] text-white">
                  Ask our team
                </h1>
                <p className="mt-1.5 text-[14px] leading-relaxed text-white/65">
                  Record a quick voice note or type your question below.
                </p>
              </div>

              {selectedMode === "none" ? (
                <div className="space-y-6">
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        trackTelemetryEvent("selected_inquiry_mode", "form_choice", {
                          metadata: { source, mode: "voice" },
                        });
                        setSelectedMode("voice");
                      }}
                      className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border border-white/15 bg-white/[0.06] hover:border-white/30 hover:bg-white/[0.11] active:scale-[0.99] px-5 text-[14px] font-semibold text-white transition-all cursor-pointer"
                    >
                      <Mic className="h-4 w-4 text-gold-highlight shrink-0" />
                      <span>
                        {voiceNote ? `Voice note recorded (${voiceNote.durationSec}s)` : "Record a voice note"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        trackTelemetryEvent("selected_inquiry_mode", "form_choice", {
                          metadata: { source, mode: "type" },
                        });
                        setSelectedMode("type");
                      }}
                      className="flex h-[52px] w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.06] hover:border-white/30 hover:bg-white/[0.11] active:scale-[0.99] px-5 text-[14px] font-semibold text-white transition-all cursor-pointer"
                    >
                      <span>{isDetailedEnough ? "Edit your message" : "Type a short message"}</span>
                    </button>
                  </div>

                  <div className="space-y-3.5">
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-white/10" />
                      <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/40">
                        OR
                      </span>
                      <div className="h-px flex-1 bg-white/10" />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        trackTelemetryEvent("clicked_continue_from_inquiry", "navigation", {
                          direction: "forward",
                          metadata: { source, stage: "need_help", mode: selectedMode },
                        });
                        onResume();
                      }}
                      className="flex h-[52px] w-full items-center justify-center rounded-full bg-ivory hover:bg-white text-emerald-deep text-[14.5px] font-bold active:scale-[0.99] transition-all cursor-pointer"
                    >
                      Continue setting up
                    </button>
                  </div>

                  {/* Almost invisible skip button (matches tested audience design) */}
                  <div className="pt-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        trackTelemetryEvent("clicked_skip_from_inquiry", "navigation", {
                          direction: "back",
                          immediate: true,
                          metadata: { source, stage: "need_help", mode: selectedMode },
                        });
                        onSkip();
                      }}
                      className="px-3 py-1 text-[11px] font-normal text-white/[0.14] hover:text-white/35 transition-colors select-none cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {error && <p className="text-xs text-[#F6C8C8] leading-snug">{error}</p>}

                  {selectedMode === "voice" ? (
                    <VoiceNoteRecorder
                      onAudioReady={(payload) => {
                        setVoiceNote(payload);
                        setError(null);
                        trackTelemetryEvent("recorded_inquiry_voice_note", "engagement", {
                          metadata: { source, voice_duration_sec: payload.durationSec },
                        });
                      }}
                      onClear={() => setVoiceNote(null)}
                    />
                  ) : (
                    <textarea
                      rows={4}
                      autoFocus
                      value={question}
                      onChange={(e) => {
                        setQuestion(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="What would you like to ask our team?"
                      className="w-full rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3.5 text-[14px] text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none transition-colors resize-none leading-relaxed"
                    />
                  )}

                  <div className="space-y-2.5">
                    <button
                      type="submit"
                      disabled={submitting || (selectedMode === "voice" ? !hasVoice : !isDetailedEnough)}
                      className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-ivory hover:bg-white text-emerald-deep text-[14.5px] font-bold active:scale-[0.99] transition-all disabled:opacity-40 cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <span>Send to team</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        onResume();
                      }}
                      className="flex h-[48px] w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.06] hover:border-white/30 text-white/90 text-[14px] font-semibold active:scale-[0.99] transition-all cursor-pointer"
                    >
                      Continue setting up
                    </button>
                  </div>

                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        setSelectedMode(selectedMode === "voice" ? "type" : "voice");
                      }}
                      className="text-[12.5px] text-white/55 hover:text-white/85 underline underline-offset-4 transition-colors cursor-pointer"
                    >
                      {selectedMode === "voice" ? "Type a message instead" : "Record a voice note instead"}
                    </button>
                  </div>

                  <div className="pt-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        onSkip();
                      }}
                      className="px-3 py-1 text-[11px] font-normal text-white/[0.14] hover:text-white/35 transition-colors select-none cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-ivory text-emerald-deep">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <h1 className="font-display text-[28px] sm:text-[30px] font-semibold leading-[1.15] text-white">
                  Message received
                </h1>
                <p className="mt-1.5 text-[14px] leading-relaxed text-white/65">
                  Our team has your message and will reply shortly.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  trackTelemetryEvent("clicked_continue_from_inquiry", "navigation", {
                    direction: "forward",
                    metadata: { source, stage: "inquiry_sent" },
                  });
                  onResume();
                }}
                className="flex h-[52px] w-full items-center justify-center rounded-full bg-ivory hover:bg-white text-emerald-deep text-[14.5px] font-bold active:scale-[0.99] transition-all cursor-pointer"
              >
                Continue setting up
              </button>

              <div className="pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    trackTelemetryEvent("clicked_skip_from_inquiry", "navigation", {
                      direction: "back",
                      immediate: true,
                      metadata: { source, stage: "inquiry_sent" },
                    });
                    onSkip();
                  }}
                  className="px-3 py-1 text-[11px] font-normal text-white/[0.14] hover:text-white/35 transition-colors select-none cursor-pointer"
                >
                  Skip
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
