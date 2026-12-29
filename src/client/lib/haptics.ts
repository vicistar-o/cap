export type HapticStyle = "light" | "medium" | "selection" | "success" | "error";

const PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 10,
  selection: 12,
  medium: 20,
  success: [16, 40, 22],
  error: [28, 36, 28],
};

/** Gentle progressive-enhancement haptic feedback for supported mobile browsers */
export function triggerHaptic(style: HapticStyle = "light"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(PATTERNS[style]);
  } catch {
    // Ignore on browsers that block vibrate before gesture
  }
}
