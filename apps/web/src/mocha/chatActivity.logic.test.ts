import { describe, expect, it, vi } from "vite-plus/test";

import {
  SEND_FALLBACK_HUE,
  emitMochaComposerSend,
  isHeaderTraceVisible,
  resolveSendPulseHue,
  resolveHeaderTraceEvent,
  subscribeMochaComposerSend,
} from "./chatActivity.logic";

describe("resolveSendPulseHue", () => {
  it("maps each model family and provider instance to its hue and falls back to solid white", () => {
    expect(resolveSendPulseHue("claude-fable-5-2")).toBe("#fb58e2");
    expect(resolveSendPulseHue("gemini-4-neon")).toBe("#30c3f8");
    expect(resolveSendPulseHue("some-agy-model", "antigravity")).toBe("#30c3f8");
    expect(resolveSendPulseHue("claude-sonnet-5-5")).toBe("#ffd200");
    expect(resolveSendPulseHue("claude-opus-5-5")).toBe("#14e900");
    expect(resolveSendPulseHue("gpt-5")).toBe(SEND_FALLBACK_HUE);
    expect(resolveSendPulseHue(null)).toBe(SEND_FALLBACK_HUE);
    expect(resolveSendPulseHue()).toBe(SEND_FALLBACK_HUE);
  });
});

describe("composer send bus", () => {
  it("delivers the resolved hue and stops after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeMochaComposerSend(listener);
    emitMochaComposerSend({ model: "claude-opus-5-5" });
    expect(listener).toHaveBeenCalledWith("#14e900");
    emitMochaComposerSend({ model: "custom-model", instanceId: "antigravity" });
    expect(listener).toHaveBeenLastCalledWith("#30c3f8");
    unsubscribe();
    emitMochaComposerSend({ model: "claude-fable-5-2" });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("isHeaderTraceVisible", () => {
  it("shows only in the Mocha look while the thread runs", () => {
    expect(isHeaderTraceVisible("mocha", "working")).toBe(true);
    expect(isHeaderTraceVisible("mocha", "preparing")).toBe(true);
    expect(isHeaderTraceVisible("t3", "working")).toBe(false);
    for (const status of ["waiting", "input", "approval", "ready", "failed"] as const) {
      expect(isHeaderTraceVisible("mocha", status)).toBe(false);
    }
    expect(isHeaderTraceVisible("mocha", null)).toBe(false);
  });
});

describe("resolveHeaderTraceEvent", () => {
  it("fires start only on entering a running status and finish only on leaving to a non-null status", () => {
    for (const prev of [null, "ready", "waiting", "approval", "input", "failed"] as const) {
      expect(resolveHeaderTraceEvent(prev, "working")).toBe("start");
      expect(resolveHeaderTraceEvent(prev, "preparing")).toBe("start");
    }

    expect(resolveHeaderTraceEvent("working", "preparing")).toBeNull();
    expect(resolveHeaderTraceEvent("preparing", "working")).toBeNull();
    expect(resolveHeaderTraceEvent("working", "working")).toBeNull();

    for (const next of ["ready", "waiting", "approval", "input", "failed"] as const) {
      expect(resolveHeaderTraceEvent("working", next)).toBe("finish");
      expect(resolveHeaderTraceEvent("preparing", next)).toBe("finish");
    }

    expect(resolveHeaderTraceEvent("working", null)).toBeNull();
    expect(resolveHeaderTraceEvent("ready", "waiting")).toBeNull();
  });
});
