import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";

const MAX_RECORDING_SECONDS = 60;

export function VoiceNoteRecorder({
  onAudioReady,
  onClear,
}: {
  onAudioReady: (payload: { dataUrl: string; mime: string; durationSec: number }) => void;
  onClear: () => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const previewUrlRef = useRef<string | null>(null);

  const releaseTracksAndTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors if already stopping/inactive
      }
    }
    if (mountedRef.current) {
      setRecording(false);
    }
    releaseTracksAndTimer();
  }, [releaseTracksAndTimer]);

  const discardAndReleaseAll = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      recorderRef.current = null;
    }
    chunksRef.current = [];
    releaseTracksAndTimer();
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, [releaseTracksAndTimer]);

  useEffect(() => {
    mountedRef.current = true;
    const handlePageHide = () => {
      stopRecording();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopRecording();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      discardAndReleaseAll();
    };
  }, [discardAndReleaseAll, stopRecording]);

  const startRecording = async () => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is available on newer mobile browsers. You can type a short message instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (!mountedRef.current) return;
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        if (!mountedRef.current) return;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
        if (blob.size > 1_050_000) {
          setError("Voice note was too long. Please keep it shorter (under 45 seconds) or type a message.");
          return;
        }
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        setPreviewUrl(url);
        const reader = new FileReader();
        reader.onloadend = () => {
          if (!mountedRef.current) return;
          if (typeof reader.result === "string") {
            onAudioReady({ dataUrl: reader.result, mime, durationSec });
          }
        };
        reader.readAsDataURL(blob);
      };

      startTimeRef.current = Date.now();
      setSeconds(0);
      recorder.start();
      setRecording(true);
      triggerHaptic("medium");

      timerRef.current = window.setInterval(() => {
        if (!mountedRef.current) return;
        const elapsed = Math.floor((Date.now() - startTimeRef.current) / 1000);
        setSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch {
      releaseTracksAndTimer();
      if (mountedRef.current) {
        setError("Microphone access was denied. You can type a short message instead.");
      }
    }
  };

  const handleClear = () => {
    triggerHaptic("light");
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setSeconds(0);
    setError(null);
    onClear();
  };

  const formatTimer = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-4 space-y-3">
      {error && <p className="text-xs text-[#F6C8C8] leading-snug">{error}</p>}

      {previewUrl ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-white/85">
            <span>Voice note ready ({formatTimer(seconds)})</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 text-[#F6C8C8] hover:underline cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove
            </button>
          </div>
          <audio controls src={previewUrl} className="w-full h-10" />
        </div>
      ) : recording ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="h-3 w-3 rounded-full bg-gold-highlight animate-pulse" />
            <span className="text-sm font-semibold text-white num">Recording… {formatTimer(seconds)}</span>
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-1.5 rounded-full bg-ivory px-4 py-2 text-xs font-bold text-emerald-deep cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-current" /> Stop
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void startRecording()}
          className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border border-white/20 bg-white/[0.08] hover:bg-white/[0.14] text-sm font-semibold text-white transition-colors cursor-pointer"
        >
          <Mic className="w-4 h-4 text-gold-highlight" />
          Tap to start recording
        </button>
      )}
    </div>
  );
}
