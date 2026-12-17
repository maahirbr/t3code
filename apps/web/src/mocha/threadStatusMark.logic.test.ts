import { describe, expect, it } from "vite-plus/test";

import {
  resolveModelFamily,
  resolveModelHue,
  resolveStatusMarkForm,
  resolveStatusMarkHue,
  FAILED_HUE,
  MODEL_NEUTRAL_HUE,
  type StatusMarkInput,
} from "./threadStatusMark.logic";

const quiet: StatusMarkInput = { status: "ready", isUnread: false, isWoke: false, muteLevel: null };

describe("resolveModelFamily", () => {
  it.each([
    [["claude-fable-5-2", "claudeAgent"], "fable", "#fb58e2"],
    [["gemini-4-neon", "antigravity"], "neon", "#30c3f8"],
    [["some-model", "antigravity"], "neon", "#30c3f8"],
    [["claude-sonnet-5-5"], "sonnet", "#ffd200"],
    [["claude-opus-5-5", null], "opus", "#14e900"],
    [["gpt-6", "codex", undefined], "unknown", MODEL_NEUTRAL_HUE],
  ] as const)("%j reads as %s", (ids, family, hue) => {
    const resolved = resolveModelFamily(...ids);
    expect(resolved).toBe(family);
    expect(resolveModelHue(resolved)).toBe(hue);
  });
});

describe("resolveStatusMarkForm", () => {
  it.each(["approval", "input", "request", "limited", "failed"] as const)(
    "%s needs you",
    (status) => {
      expect(resolveStatusMarkForm({ ...quiet, status })).toBe("need");
    },
  );

  it("a woken snooze needs you", () => {
    expect(resolveStatusMarkForm({ ...quiet, isWoke: true })).toBe("need");
  });

  it.each(["working", "preparing"] as const)("%s is working", (status) => {
    expect(resolveStatusMarkForm({ ...quiet, status })).toBe("working");
  });

  it("settled rows read as a done outline, read or unread, idle or waiting", () => {
    expect(resolveStatusMarkForm({ ...quiet, isUnread: true })).toBe("done");
    expect(resolveStatusMarkForm(quiet)).toBe("done");
    expect(resolveStatusMarkForm({ ...quiet, status: "waiting" })).toBe("done");
    expect(resolveStatusMarkForm({ ...quiet, status: "offline" })).toBe("done");
    expect(resolveStatusMarkHue("done", "ready", "#30c3f8")).toBe("#30c3f8");
  });

  it("mutes grey out work and completions but not a thread that needs you", () => {
    expect(resolveStatusMarkForm({ ...quiet, status: "working", muteLevel: "sound" })).toBe(
      "muted",
    );
    expect(resolveStatusMarkForm({ ...quiet, isUnread: true, muteLevel: "until-done" })).toBe(
      "muted",
    );
    expect(resolveStatusMarkForm({ ...quiet, status: "input", muteLevel: "until-needs-me" })).toBe(
      "need",
    );
    expect(resolveStatusMarkForm({ ...quiet, status: "input", muteLevel: "all" })).toBe("muted");
    expect(resolveStatusMarkForm({ ...quiet, muteLevel: "all" })).toBe("muted");
    expect(resolveStatusMarkForm({ ...quiet, muteLevel: "until-needs-me" })).toBe("muted");
  });
});

describe("resolveStatusMarkHue", () => {
  it("failed uses the destructive red, muted drains the hue", () => {
    expect(resolveStatusMarkHue("need", "failed", "#fb58e2")).toBe(FAILED_HUE);
    expect(resolveStatusMarkHue("need", "approval", "#fb58e2")).toBe("#fb58e2");
    expect(resolveStatusMarkHue("muted", "working", "#fb58e2")).toBeNull();
  });
});
