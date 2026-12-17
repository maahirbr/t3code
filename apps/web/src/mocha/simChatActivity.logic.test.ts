import { describe, expect, it, vi } from "vite-plus/test";

import {
  SIM_SEND_FALLBACK_HUE,
  emitMochaComposerSend,
  isSimHeaderTraceVisible,
  resolveSendPulseHue,
  resolveSimHeaderTraceEvent,
  subscribeMochaComposerSend,
} from "./simChatActivity.logic";

describe("resolveSendPulseHue", () => {
  it("maps each model family and provider instance to its hue and falls back to solid white", () => {
    expect(resolveSendPulseHue("claude-fable-5-2")).toBe("#fb58e2");
    expect(resolveSendPulseHue("gemini-4-neon")).toBe("#30c3f8");
    expect(resolveSendPulseHue("some-agy-model", "antigravity")).toBe("#30c3f8");
    expect(resolveSendPulseHue("claude-sonnet-5-5")).toBe("#ffd200");
    expect(resolveSendPulseHue("claude-opus-5-5")).toBe("#14e900");
    expect(resolveSendPulseHue("gpt-5")).toBe(SIM_SEND_FALLBACK_HUE);
    expect(resolveSendPulseHue(null)).toBe(SIM_SEND_FALLBACK_HUE);
    expect(resolveSendPulseHue()).toBe(SIM_SEND_FALLBACK_HUE);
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

describe("isSimHeaderTraceVisible", () => {
  it("shows only in the sim look while the thread runs", () => {
    expect(isSimHeaderTraceVisible("sim", "working")).toBe(true);
    expect(isSimHeaderTraceVisible("sim", "preparing")).toBe(true);
    expect(isSimHeaderTraceVisible("t3", "working")).toBe(false);
    for (const status of ["waiting", "input", "approval", "ready", "failed"] as const) {
      expect(isSimHeaderTraceVisible("sim", status)).toBe(false);
    }
    expect(isSimHeaderTraceVisible("sim", null)).toBe(false);
  });
});

describe("resolveSimHeaderTraceEvent", () => {
  it("fires start only on entering a running status and finish only on leaving to a non-null status", () => {
    for (const prev of [null, "ready", "waiting", "approval", "input", "failed"] as const) {
      expect(resolveSimHeaderTraceEvent(prev, "working")).toBe("start");
      expect(resolveSimHeaderTraceEvent(prev, "preparing")).toBe("start");
    }

    expect(resolveSimHeaderTraceEvent("working", "preparing")).toBeNull();
    expect(resolveSimHeaderTraceEvent("preparing", "working")).toBeNull();
    expect(resolveSimHeaderTraceEvent("working", "working")).toBeNull();

    for (const next of ["ready", "waiting", "approval", "input", "failed"] as const) {
      expect(resolveSimHeaderTraceEvent("working", next)).toBe("finish");
      expect(resolveSimHeaderTraceEvent("preparing", next)).toBe("finish");
    }

    expect(resolveSimHeaderTraceEvent("working", null)).toBeNull();
    expect(resolveSimHeaderTraceEvent("ready", "waiting")).toBeNull();
  });
});
