import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ReactModule from "react";
import type * as HistoryGuardModule from "../src/client/lib/historyGuard";

interface EffectRecord {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | void;
  fn: () => (() => void) | void;
}

const mockReactState = {
  effects: [] as EffectRecord[],
  pendingEffects: [] as number[],
  refs: [] as Array<{ current: unknown }>,
  effectIdx: 0,
  refIdx: 0,
  idCounter: 0,
  currentId: ":r0:",
};

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof ReactModule>("react");
  return {
    ...actual,
    useId: () => mockReactState.currentId,
    useRef: <T,>(initial: T) => {
      const idx = mockReactState.refIdx++;
      if (!(idx in mockReactState.refs)) {
        mockReactState.refs[idx] = { current: initial };
      }
      return mockReactState.refs[idx] as { current: T };
    },
    useEffect: (fn: () => (() => void) | void, deps?: readonly unknown[]) => {
      const idx = mockReactState.effectIdx++;
      const prev = mockReactState.effects[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, i) => !Object.is(d, prev.deps?.[i]));
      if (changed) {
        mockReactState.effects[idx] = { deps, fn, cleanup: prev?.cleanup };
        mockReactState.pendingEffects.push(idx);
      }
    },
  };
});

function depsResetHookHarness(id = ":r1:") {
  mockReactState.effects = [];
  mockReactState.pendingEffects = [];
  mockReactState.refs = [];
  mockReactState.effectIdx = 0;
  mockReactState.refIdx = 0;
  mockReactState.currentId = id;
}

function renderHook<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  ...args: TArgs
) {
  mockReactState.effectIdx = 0;
  mockReactState.refIdx = 0;
  mockReactState.pendingEffects = [];
  fn(...args);
  const toRun = [...mockReactState.pendingEffects];
  for (const idx of toRun) {
    const rec = mockReactState.effects[idx];
    if (typeof rec.cleanup === "function") {
      rec.cleanup();
    }
    rec.cleanup = rec.fn();
  }
}

function unmountHook() {
  for (const rec of mockReactState.effects) {
    if (typeof rec?.cleanup === "function") {
      rec.cleanup();
      rec.cleanup = undefined;
    }
  }
}

type FakeEventHandler = ((event: Event) => void) | { handleEvent: (event: Event) => void };

interface FakeAddEventListenerOptions {
  capture?: boolean;
  passive?: boolean;
}

interface ListenerEntry {
  type: string;
  capture: boolean;
  handler: FakeEventHandler;
}

interface HistoryEntry {
  state: unknown;
  url: string;
}

class FakeEvent {
  type: string;
  state?: unknown;
  propagationStopped = false;
  immediatePropagationStopped = false;

  constructor(type: string, init?: { state?: unknown }) {
    this.type = type;
    if (init && "state" in init) {
      this.state = init.state;
    }
  }

  stopPropagation() {
    this.propagationStopped = true;
  }

  stopImmediatePropagation() {
    this.propagationStopped = true;
    this.immediatePropagationStopped = true;
  }
}

function createFakeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function createFakeBrowser(
  initialUrl = "https://cap.example.ng/dashboard",
  initialState: unknown = { idx: 2, key: "rr-k1", usr: { from: "/home" } },
) {
  const listeners: ListenerEntry[] = [];
  const stack: HistoryEntry[] = [{ state: initialState, url: initialUrl }];
  let cursor = 0;
  let userActive = false;
  let asyncPop = false;
  const goCalls: number[] = [];
  const pushCalls: Array<{ state: unknown; url: string }> = [];
  const sessionStorage = createFakeStorage();

  function parseLocation(rawUrl: string) {
    const parsed = new URL(rawUrl, "https://cap.example.ng");
    return {
      href: parsed.href,
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash,
    };
  }

  function dispatchEvent(event: FakeEvent) {
    const snapshot = [...listeners].filter((l) => l.type === event.type);
    const captureListeners = snapshot.filter((l) => l.capture);
    const bubbleListeners = snapshot.filter((l) => !l.capture);

    for (const entry of captureListeners) {
      if (!listeners.includes(entry)) continue;
      if (typeof entry.handler === "function") {
        entry.handler(event as unknown as Event);
      } else {
        entry.handler.handleEvent(event as unknown as Event);
      }
      if (event.immediatePropagationStopped) return;
    }

    if (event.propagationStopped) return;

    for (const entry of bubbleListeners) {
      if (!listeners.includes(entry)) continue;
      if (typeof entry.handler === "function") {
        entry.handler(event as unknown as Event);
      } else {
        entry.handler.handleEvent(event as unknown as Event);
      }
      if (event.immediatePropagationStopped) return;
    }
  }

  const location = parseLocation(initialUrl);

  function syncLocation(url: string) {
    const next = parseLocation(url);
    location.href = next.href;
    location.pathname = next.pathname;
    location.search = next.search;
    location.hash = next.hash;
  }

  function firePopTo(nextCursor: number) {
    cursor = Math.max(0, Math.min(stack.length - 1, nextCursor));
    const entry = stack[cursor];
    syncLocation(entry.url);
    dispatchEvent(new FakeEvent("popstate", { state: entry.state }));
  }

  const history = {
    get length() {
      return stack.length;
    },
    get state() {
      return stack[cursor]?.state ?? null;
    },
    pushState(state: unknown, _title: string, url?: string | URL | null) {
      const nextUrl = url ? new URL(String(url), location.href).href : location.href;
      stack.splice(cursor + 1);
      stack.push({ state, url: nextUrl });
      cursor = stack.length - 1;
      syncLocation(nextUrl);
      pushCalls.push({ state, url: nextUrl });
    },
    replaceState(state: unknown, _title: string, url?: string | URL | null) {
      const nextUrl = url ? new URL(String(url), location.href).href : location.href;
      stack[cursor] = { state, url: nextUrl };
      syncLocation(nextUrl);
    },
    go(delta = 0) {
      goCalls.push(delta);
      if (delta === 0) return;
      const target = cursor + delta;
      if (asyncPop) {
        queueMicrotask(() => firePopTo(target));
      } else {
        firePopTo(target);
      }
    },
    back() {
      history.go(-1);
    },
    forward() {
      history.go(1);
    },
  };

  const windowObj = {
    location,
    history,
    sessionStorage,
    addEventListener(type: string, handler: FakeEventHandler, options?: boolean | FakeAddEventListenerOptions) {
      const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
      listeners.push({ type, capture, handler });
    },
    removeEventListener(type: string, handler: FakeEventHandler, options?: boolean | FakeAddEventListenerOptions) {
      const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
      const idx = listeners.findIndex((l) => l.type === type && l.capture === capture && l.handler === handler);
      if (idx !== -1) listeners.splice(idx, 1);
    },
    dispatchEvent,
    getComputedStyle(el: { style?: { display?: string; visibility?: string } }) {
      return {
        display: el.style?.display || "block",
        visibility: el.style?.visibility || "visible",
      };
    },
  };

  const navigatorObj = {
    get userActivation() {
      return { isActive: userActive };
    },
  };

  return {
    window: windowObj,
    navigator: navigatorObj,
    sessionStorage,
    stack,
    goCalls,
    pushCalls,
    listeners,
    getCursor: () => cursor,
    setUserActive: (active: boolean) => {
      userActive = active;
    },
    setAsyncPop: (enabled: boolean) => {
      asyncPop = enabled;
    },
    pressHardwareBack: () => {
      if (cursor > 0) {
        firePopTo(cursor - 1);
      }
    },
    pressBrowserForward: () => {
      if (cursor < stack.length - 1) {
        firePopTo(cursor + 1);
      }
    },
    dispatchGesture: (
      type: "pointerdown" | "touchstart" | "touchend" | "pointerup" | "click" | "keydown" = "touchend",
      activate = true,
    ) => {
      userActive = activate;
      dispatchEvent(new FakeEvent(type));
    },
    navigateExternal: (nextUrl: string, nextState: unknown = { idx: 99, key: "rr-next", usr: null }) => {
      history.pushState(nextState, "", nextUrl);
    },
  };
}

let browser: ReturnType<typeof createFakeBrowser>;
let historyGuard: typeof HistoryGuardModule;

describe("historyGuard", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    browser = createFakeBrowser();
    vi.stubGlobal("window", browser.window);
    vi.stubGlobal("navigator", browser.navigator);
    vi.resetModules();
    historyGuard = await import("../src/client/lib/historyGuard");
    depsResetHookHarness(":r1:");
  });

  afterEach(() => {
    unmountHook();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("isUserActivationActive", () => {
    it("reflects navigator.userActivation.isActive safely", () => {
      browser.setUserActive(false);
      expect(historyGuard.isUserActivationActive()).toBe(false);
      browser.setUserActive(true);
      expect(historyGuard.isUserActivationActive()).toBe(true);
    });

    it("returns true when navigator.userActivation is unsupported (legacy iOS Safari / WebViews)", () => {
      vi.stubGlobal("navigator", {});
      expect(historyGuard.isUserActivationActive()).toBe(true);
    });

    it("returns false when navigator itself is undefined (SSR)", () => {
      vi.stubGlobal("navigator", undefined);
      expect(historyGuard.isUserActivationActive()).toBe(false);
    });
  });

  describe("mergeHistoryState", () => {
    it("preserves React Router v7 idx, key, and usr fields without mutation", () => {
      const original = { idx: 4, key: "abc123", usr: { redirectTo: "/dashboard" } };
      const merged = historyGuard.mergeHistoryState(
        { capActivationGuard: true, capGuardDepth: 2 },
        original,
      );

      expect(merged).toEqual({
        idx: 4,
        key: "abc123",
        usr: { redirectTo: "/dashboard" },
        capActivationGuard: true,
        capGuardDepth: 2,
      });
      expect(original).toEqual({ idx: 4, key: "abc123", usr: { redirectTo: "/dashboard" } });
    });

    it("reads window.history.state by default and handles null safely", () => {
      expect(historyGuard.mergeHistoryState({ capGuard: true })).toMatchObject({
        idx: 2,
        key: "rr-k1",
        usr: { from: "/home" },
        capGuard: true,
      });

      expect(historyGuard.mergeHistoryState({ capGuard: true }, null)).toEqual({
        capGuard: true,
      });
      expect(historyGuard.mergeHistoryState({ capGuard: true }, "not-an-object")).toEqual({
        capGuard: true,
      });
    });
  });

  describe("registerCapturePopHandler", () => {
    it("runs before bubble-phase React Router listener, honors priority & LIFO, and stops immediate propagation when consumed", () => {
      const calls: string[] = [];

      browser.window.addEventListener("popstate", () => calls.push("react-router-bubble"), false);

      const unregLow = historyGuard.registerCapturePopHandler(() => {
        calls.push("low-pass");
        return false;
      }, 10);

      const unregMidA = historyGuard.registerCapturePopHandler(() => {
        calls.push("mid-first");
        return false;
      }, 50);

      const unregMidB = historyGuard.registerCapturePopHandler(() => {
        calls.push("mid-second-lifo");
        return true;
      }, 50);

      const unregHigh = historyGuard.registerCapturePopHandler(() => {
        calls.push("high-pass");
        return false;
      }, 100);

      browser.window.dispatchEvent(new FakeEvent("popstate", { state: { idx: 1 } }));

      expect(calls).toEqual(["high-pass", "mid-second-lifo"]);

      calls.length = 0;
      unregMidB();
      browser.window.dispatchEvent(new FakeEvent("popstate", { state: { idx: 1 } }));
      expect(calls).toEqual(["high-pass", "mid-first", "low-pass", "react-router-bubble"]);

      unregLow();
      unregMidA();
      unregHigh();
    });

    it("suppresses both registered handlers and bubble listeners during popHistorySilent", async () => {
      browser.setUserActive(true);
      browser.setAsyncPop(true);
      browser.window.history.pushState(historyGuard.mergeHistoryState({ guard: true }), "");

      const calls: string[] = [];
      browser.window.addEventListener("popstate", () => calls.push("react-router"), false);
      const unreg = historyGuard.registerCapturePopHandler(() => {
        calls.push("capture-handler");
        return true;
      }, 100);

      await historyGuard.popHistorySilent(1);

      expect(calls).toEqual([]);
      expect(browser.getCursor()).toBe(0);
      expect(browser.window.history.state).toEqual({ idx: 2, key: "rr-k1", usr: { from: "/home" } });

      browser.window.dispatchEvent(new FakeEvent("popstate", { state: { idx: 1 } }));
      expect(calls).toEqual(["capture-handler"]);

      unreg();
    });

    it("serializes overlapping popHistorySilent calls strictly in FIFO order", async () => {
      browser.setUserActive(true);
      browser.setAsyncPop(true);
      browser.window.history.pushState(historyGuard.mergeHistoryState({ g: 1 }), "");
      browser.window.history.pushState(historyGuard.mergeHistoryState({ g: 2 }), "");

      const order: string[] = [];
      const p1 = historyGuard.popHistorySilent(1).then(() => order.push("first"));
      const p2 = historyGuard.popHistorySilent(1).then(() => order.push("second"));

      await Promise.all([p1, p2]);
      expect(order).toEqual(["first", "second"]);
      expect(browser.getCursor()).toBe(0);
      expect(browser.goCalls).toEqual([-1, -1]);
    });

    it("resolves popHistorySilent via 1100ms fallback timeout if popstate never fires", async () => {
      vi.useFakeTimers();
      browser.window.history.go = vi.fn();

      let resolved = false;
      const promise = historyGuard.popHistorySilent(1).then(() => {
        resolved = true;
      });

      await vi.advanceTimersByTimeAsync(350);
      expect(resolved).toBe(false);

      await vi.advanceTimersByTimeAsync(750);
      await promise;
      expect(resolved).toBe(true);
      expect(browser.window.history.go).toHaveBeenCalledWith(-1);

      const calls: string[] = [];
      const unreg = historyGuard.registerCapturePopHandler(() => {
        calls.push("real-back");
        return true;
      }, 10);
      browser.window.dispatchEvent(new FakeEvent("popstate", { state: { idx: 0 } }));
      expect(calls).toEqual(["real-back"]);
      unreg();
    });
  });

  describe("FlowHistoryLadder", () => {
    it("seeds gesture-backed entries preserving idx, stamps capGuardSeq/capGuardOwner, pushes steps, and unwinds silently", async () => {
      browser.setUserActive(true);
      const ladder = historyGuard.createFlowHistoryLadder("capActivationGuard");

      expect(ladder.seed(1)).toBe(1);
      expect(browser.window.history.state).toMatchObject({
        idx: 2,
        key: "rr-k1",
        usr: { from: "/home" },
        capActivationGuard: true,
        capGuardDepth: 1,
        capGuardOwner: "capActivationGuard",
        capGuardGesture: true,
      });
      expect(typeof (browser.window.history.state as { capGuardSeq?: number }).capGuardSeq).toBe("number");

      expect(ladder.pushStep("step_1")).toBe(2);
      expect(ladder.pushStep("step_2")).toBe(3);
      expect(ladder.getDepth()).toBe(3);
      expect(browser.stack).toHaveLength(4);

      const seen: string[] = [];
      browser.window.addEventListener("popstate", () => seen.push("rr"), false);
      const unreg = historyGuard.registerCapturePopHandler(() => {
        seen.push("handler");
        return true;
      }, 100);

      await ladder.unwindToBase();

      expect(seen).toEqual([]);
      expect(ladder.getDepth()).toBe(0);
      expect(browser.getCursor()).toBe(0);
      expect(browser.goCalls).toEqual([-3]);
      expect(browser.window.history.state).toEqual({ idx: 2, key: "rr-k1", usr: { from: "/home" } });

      await ladder.unwindToBase();
      expect(browser.goCalls).toEqual([-3]);

      unreg();
    });

    it("ignores pointerdown/touchstart and unactivated events, upgrades on touchend/pointerup, and pushes AT MOST 1 entry", async () => {
      browser.setUserActive(false);
      const ladder = historyGuard.createFlowHistoryLadder("capActivationGuard");

      // Even if depth 5 is requested on cold load, push 1 cushion now and at most 1 upgrade on activation.
      expect(ladder.seed(5)).toBe(1);
      expect(browser.stack).toHaveLength(2);
      expect(browser.window.history.state).toMatchObject({
        capActivationGuard: true,
        capGuardDepth: 1,
        capGuardGesture: false,
      });

      // pointerdown and touchstart are NOT valid upgrade triggers even if active
      browser.dispatchGesture("pointerdown", true);
      browser.dispatchGesture("touchstart", true);
      expect(ladder.getDepth()).toBe(1);
      expect(browser.stack).toHaveLength(2);

      // touchend without active userActivation leaves listener armed
      browser.dispatchGesture("touchend", false);
      expect(ladder.getDepth()).toBe(1);
      expect(browser.stack).toHaveLength(2);

      // Genuine touchend with userActivation pushes exactly 1 upgrade entry (no loop!)
      browser.dispatchGesture("touchend", true);
      expect(ladder.getDepth()).toBe(2);
      expect(browser.stack).toHaveLength(3);
      expect(browser.window.history.state).toMatchObject({
        idx: 2,
        capActivationGuard: true,
        capGuardDepth: 2,
        capGuardGesture: true,
        capGuardStep: "gesture_upgrade",
      });

      // Subsequent pointerup/click are no-ops (one-shot disarmed)
      browser.dispatchGesture("pointerup", true);
      browser.dispatchGesture("click", true);
      expect(ladder.getDepth()).toBe(2);
      expect(browser.stack).toHaveLength(3);

      await ladder.unwindToBase();
      expect(browser.getCursor()).toBe(0);
      expect(browser.goCalls).toEqual([-2]);
    });

    it("detects Browser Forward onto a higher-seq guard entry, swallows it, and snaps back cleanly", () => {
      browser.setUserActive(true);
      const flow = historyGuard.createFlowHistoryLadder("capSignupGuard");

      flow.seed(1);
      flow.pushStep("step_1");
      expect(browser.getCursor()).toBe(2);

      const seen: string[] = [];
      browser.window.addEventListener("popstate", () => seen.push("rr"), false);
      const unreg = historyGuard.registerCapturePopHandler(() => {
        seen.push("back-handler");
        return true;
      }, 80);

      // Hardware Back moves to step 0 (cursor 1)
      browser.pressHardwareBack();
      expect(seen).toEqual(["back-handler"]);
      expect(browser.getCursor()).toBe(1);
      expect(flow.getDepth()).toBe(1);

      // Browser Forward moves toward cursor 2 (higher capGuardSeq) — swallowed & reverted!
      seen.length = 0;
      browser.pressBrowserForward();
      expect(seen).toEqual([]);
      expect(browser.getCursor()).toBe(1);
      expect(flow.getDepth()).toBe(1);
      expect(browser.goCalls).toEqual([-1]);

      unreg();
    });

    it("prevents a lower nested ladder from popping another active modal's entry on unwindToBase", async () => {
      browser.setUserActive(true);
      const flow = historyGuard.createFlowHistoryLadder("capActivationGuard");
      const overlay = historyGuard.createFlowHistoryLadder("capOverlay_confirm");

      flow.seed(1);
      flow.pushStep("bank_verifying");
      overlay.seed(1);

      expect(browser.getCursor()).toBe(3);

      // Flow is NOT top-of-stack owner while overlay is active
      await flow.unwindToBase();
      expect(browser.getCursor()).toBe(3);
      expect(browser.goCalls).toEqual([]);

      // Overlay owns the top entry and pops only its own 1 entry
      await overlay.unwindToBase();
      expect(browser.getCursor()).toBe(2);
      expect(browser.goCalls).toEqual([-1]);
    });

    it("unwindAllActiveLadders unwinds nested ladders in LIFO (top-of-stack) order back to base", async () => {
      browser.setUserActive(true);
      browser.setAsyncPop(true);
      const flow = historyGuard.createFlowHistoryLadder("capActivationGuard");
      const overlay = historyGuard.createFlowHistoryLadder("capOverlay_confirm");

      flow.seed(1);
      flow.pushStep("step_1");
      overlay.seed(1);
      expect(browser.getCursor()).toBe(3);

      const seen: string[] = [];
      browser.window.addEventListener("popstate", () => seen.push("rr"), false);

      await historyGuard.unwindAllActiveLadders();

      expect(seen).toEqual([]);
      expect(browser.getCursor()).toBe(0);
      expect(browser.goCalls).toEqual([-1, -2]);
      expect(overlay.getDepth()).toBe(0);
      expect(flow.getDepth()).toBe(0);
    });

    it("adopts existing depth on window.history.state during StrictMode double-mount instead of pushing a duplicate", async () => {
      browser.setUserActive(true);
      const first = historyGuard.createFlowHistoryLadder("capActivationGuard");
      expect(first.seed(1)).toBe(1);
      expect(browser.stack).toHaveLength(2);

      // Simulate StrictMode remount creating a fresh ladder while state already has depth 1
      const second = historyGuard.createFlowHistoryLadder("capActivationGuard");
      expect(second.seed(1)).toBe(1);
      expect(browser.stack).toHaveLength(2);
      expect(browser.pushCalls).toHaveLength(1);

      await second.unwindToBase();
      expect(browser.getCursor()).toBe(0);
    });

    it("syncs depth independently for nested ladders and supports rearmCurrent when Back is absorbed", async () => {
      browser.setUserActive(true);
      const flow = historyGuard.createFlowHistoryLadder("capActivationGuard");
      const overlay = historyGuard.createFlowHistoryLadder("capOverlay_confirm");

      flow.seed(1);
      flow.pushStep("bank_verifying");
      overlay.seed(1);

      const unregOverlay = historyGuard.registerCapturePopHandler(() => true, 120);
      browser.pressHardwareBack();
      unregOverlay();

      expect(overlay.getDepth()).toBe(0);
      expect(flow.getDepth()).toBe(2);

      const unregFlow = historyGuard.registerCapturePopHandler(() => {
        flow.rearmCurrent("bank_verifying_hold");
        return true;
      }, 100);
      browser.pressHardwareBack();
      expect(flow.getDepth()).toBe(2);
      unregFlow();

      await flow.unwindToBase();
      expect(browser.getCursor()).toBe(0);
    });

    it("popSilent decrements depth safely and never overshoots past base", async () => {
      browser.setUserActive(true);
      const ladder = historyGuard.createFlowHistoryLadder("capSignupGuard");

      ladder.seed(1);
      ladder.pushStep("step_1");
      expect(ladder.getDepth()).toBe(2);

      await ladder.popSilent(1);
      expect(ladder.getDepth()).toBe(1);
      expect(browser.getCursor()).toBe(1);

      await ladder.popSilent(5);
      expect(ladder.getDepth()).toBe(0);
      expect(browser.getCursor()).toBe(0);
      expect(browser.goCalls).toEqual([-1, -1]);
    });

    it("destroy removes first-touch listener without touching history", () => {
      browser.setUserActive(false);
      const ladder = historyGuard.createFlowHistoryLadder("capResetGuard");
      ladder.seed(1);
      ladder.destroy();

      browser.dispatchGesture("keydown", true);
      expect(browser.stack).toHaveLength(2);
      expect(browser.goCalls).toEqual([]);
      expect(ladder.getDepth()).toBe(0);
    });
  });

  describe("useOverlayBackGuard", () => {
    it("closes on Hardware Back without double-popping when open transitions true -> false", () => {
      browser.setUserActive(true);
      const onClose = vi.fn();

      renderHook(historyGuard.useOverlayBackGuard, true, onClose, { id: "drawer" });
      expect(browser.stack).toHaveLength(2);
      expect(browser.getCursor()).toBe(1);

      const rrCalls: string[] = [];
      browser.window.addEventListener("popstate", () => rrCalls.push("rr"), false);

      browser.pressHardwareBack();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(rrCalls).toEqual([]);
      expect(browser.getCursor()).toBe(0);

      renderHook(historyGuard.useOverlayBackGuard, false, onClose, { id: "drawer" });
      expect(browser.goCalls).toEqual([]);
    });

    it("silently unwinds guard entry when closed via UI (not Back)", () => {
      browser.setUserActive(true);
      const onClose = vi.fn();

      renderHook(historyGuard.useOverlayBackGuard, true, onClose, { id: "menu" });
      expect(browser.getCursor()).toBe(1);

      const rrCalls: string[] = [];
      browser.window.addEventListener("popstate", () => rrCalls.push("rr"), false);

      renderHook(historyGuard.useOverlayBackGuard, false, onClose, { id: "menu" });
      expect(onClose).not.toHaveBeenCalled();
      expect(rrCalls).toEqual([]);
      expect(browser.goCalls).toEqual([-1]);
      expect(browser.getCursor()).toBe(0);
    });

    it("does NOT pop history on unmount if the route pathname already changed", () => {
      browser.setUserActive(true);
      const onClose = vi.fn();

      renderHook(historyGuard.useOverlayBackGuard, true, onClose, { id: "nav" });
      expect(browser.getCursor()).toBe(1);

      browser.navigateExternal("https://cap.example.ng/directory");
      expect(browser.getCursor()).toBe(2);

      unmountHook();
      expect(browser.goCalls).toEqual([]);
      expect(browser.window.location.pathname).toBe("/directory");
    });

    it("consumes Back and rearms when canClose returns false", () => {
      browser.setUserActive(true);
      const onClose = vi.fn();
      let busy = true;

      renderHook(historyGuard.useOverlayBackGuard, true, onClose, {
        id: "confirm",
        canClose: () => !busy,
      });

      browser.pressHardwareBack();
      expect(onClose).not.toHaveBeenCalled();
      expect(browser.getCursor()).toBe(1);

      busy = false;
      browser.pressHardwareBack();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(browser.getCursor()).toBe(0);
    });
  });

  describe("isKorapayOverlayOpen", () => {
    it("returns false when document is unavailable or no Korapay iframe exists", () => {
      expect(historyGuard.isKorapayOverlayOpen()).toBe(false);

      vi.stubGlobal("document", {
        querySelectorAll: () => [],
      });
      expect(historyGuard.isKorapayOverlayOpen()).toBe(false);
    });

    it("checks visibility, parent visibility, AND non-zero bounding rect", () => {
      const hiddenIframe = {
        hasAttribute: (name: string) => name === "hidden",
        style: { display: "block", visibility: "visible" },
        parentElement: null,
        getBoundingClientRect: () => ({ width: 400, height: 600 }),
      };
      vi.stubGlobal("document", { querySelectorAll: () => [hiddenIframe] });
      expect(historyGuard.isKorapayOverlayOpen()).toBe(false);

      const zeroRectIframe = {
        hasAttribute: () => false,
        style: { display: "block", visibility: "visible" },
        parentElement: {
          hasAttribute: () => false,
          style: { display: "flex", visibility: "visible" },
        },
        getBoundingClientRect: () => ({ width: 0, height: 0 }),
      };
      vi.stubGlobal("document", { querySelectorAll: () => [zeroRectIframe] });
      expect(historyGuard.isKorapayOverlayOpen()).toBe(false);

      const visibleIframe = {
        hasAttribute: () => false,
        style: { display: "block", visibility: "visible" },
        parentElement: {
          hasAttribute: () => false,
          style: { display: "flex", visibility: "visible" },
        },
        getBoundingClientRect: () => ({ width: 390, height: 640 }),
      };
      vi.stubGlobal("document", { querySelectorAll: () => [visibleIframe] });
      expect(historyGuard.isKorapayOverlayOpen()).toBe(true);

      const hiddenParentIframe = {
        hasAttribute: () => false,
        style: { display: "block", visibility: "visible" },
        parentElement: {
          hasAttribute: () => false,
          style: { display: "none", visibility: "visible" },
        },
        getBoundingClientRect: () => ({ width: 390, height: 640 }),
      };
      vi.stubGlobal("document", { querySelectorAll: () => [hiddenParentIframe] });
      expect(historyGuard.isKorapayOverlayOpen()).toBe(false);
    });
  });

  describe("pending payment ref persistence (sessionStorage)", () => {
    it("saves, reads, and scopes pending payment refs per memberId", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));

      historyGuard.savePendingPaymentRef("member-a", "CAP-REF-100", "agent");
      historyGuard.savePendingPaymentRef("member-b", "CAP-REF-200");

      expect(historyGuard.readPendingPaymentRef("member-a")).toEqual({
        reference: "CAP-REF-100",
        tier: "agent",
        savedAt: Date.now(),
      });
      expect(historyGuard.readPendingPaymentRef("member-b")).toEqual({
        reference: "CAP-REF-200",
        savedAt: Date.now(),
      });
      expect(historyGuard.readPendingPaymentRef("member-c")).toBeNull();

      historyGuard.clearPendingPaymentRef("member-a");
      expect(historyGuard.readPendingPaymentRef("member-a")).toBeNull();
      expect(historyGuard.readPendingPaymentRef("member-b")?.reference).toBe("CAP-REF-200");

      historyGuard.clearPendingPaymentRef();
      expect(historyGuard.readPendingPaymentRef("member-b")).toBeNull();
    });

    it("expires pending payment refs after 2 hours and handles corrupt JSON", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));

      historyGuard.savePendingPaymentRef("member-ttl", "CAP-TTL-1", "starter");

      vi.advanceTimersByTime(2 * 60 * 60 * 1000 - 1_000);
      expect(historyGuard.readPendingPaymentRef("member-ttl")?.reference).toBe("CAP-TTL-1");

      vi.advanceTimersByTime(2_000);
      expect(historyGuard.readPendingPaymentRef("member-ttl")).toBeNull();
      expect(browser.sessionStorage.getItem("cap:pending_payment:member-ttl")).toBeNull();

      browser.sessionStorage.setItem("cap:pending_payment:member-bad", "{not-json");
      expect(historyGuard.readPendingPaymentRef("member-bad")).toBeNull();
    });
  });
});
