import { describe, expect, it } from "vite-plus/test";

import {
  resolveSimModelFamily,
  resolveSimModelHue,
  resolveSimStatusForm,
  resolveSimStatusHue,
  SIM_FAILED_HUE,
  SIM_NEUTRAL_HUE,
  type SimStatusInput,
} from "./simThreadStatus.logic";

const quiet: SimStatusInput = { status: "ready", isUnread: false, isWoke: false, muteLevel: null };

describe("resolveSimModelFamily", () => {
  it.each([
    [["claude-fable-5-2", "claudeAgent"], "fable", "#fb58e2"],
    [["gemini-4-neon", "antigravity"], "neon", "#30c3f8"],
    [["some-model", "antigravity"], "neon", "#30c3f8"],
    [["claude-sonnet-5-5"], "sonnet", "#ffd200"],
    [["claude-opus-5-5", null], "opus", "#14e900"],
    [["gpt-6", "codex", undefined], "unknown", SIM_NEUTRAL_HUE],
  ] as const)("%j reads as %s", (ids, family, hue) => {
    const resolved = resolveSimModelFamily(...ids);
    expect(resolved).toBe(family);
    expect(resolveSimModelHue(resolved)).toBe(hue);
  });
});

describe("resolveSimStatusForm", () => {
  it.each(["approval", "input", "request", "limited", "failed"] as const)(
    "%s needs you",
    (status) => {
      expect(resolveSimStatusForm({ ...quiet, status })).toBe("need");
    },
  );

  it("a woken snooze needs you", () => {
    expect(resolveSimStatusForm({ ...quiet, isWoke: true })).toBe("need");
  });

  it.each(["working", "preparing"] as const)("%s is working", (status) => {
    expect(resolveSimStatusForm({ ...quiet, status })).toBe("working");
  });

  it("settled rows read as a done outline, read or unread, idle or waiting", () => {
    expect(resolveSimStatusForm({ ...quiet, isUnread: true })).toBe("done");
    expect(resolveSimStatusForm(quiet)).toBe("done");
    expect(resolveSimStatusForm({ ...quiet, status: "waiting" })).toBe("done");
    expect(resolveSimStatusForm({ ...quiet, status: "offline" })).toBe("done");
    expect(resolveSimStatusHue("done", "ready", "#30c3f8")).toBe("#30c3f8");
  });

  it("mutes grey out work and completions but not a thread that needs you", () => {
    expect(resolveSimStatusForm({ ...quiet, status: "working", muteLevel: "sound" })).toBe("muted");
    expect(resolveSimStatusForm({ ...quiet, isUnread: true, muteLevel: "until-done" })).toBe(
      "muted",
    );
    expect(resolveSimStatusForm({ ...quiet, status: "input", muteLevel: "until-needs-me" })).toBe(
      "need",
    );
    expect(resolveSimStatusForm({ ...quiet, status: "input", muteLevel: "all" })).toBe("muted");
    expect(resolveSimStatusForm({ ...quiet, muteLevel: "all" })).toBe("muted");
    expect(resolveSimStatusForm({ ...quiet, muteLevel: "until-needs-me" })).toBe("muted");
  });
});

describe("resolveSimStatusHue", () => {
  it("failed uses the destructive red, muted drains the hue", () => {
    expect(resolveSimStatusHue("need", "failed", "#fb58e2")).toBe(SIM_FAILED_HUE);
    expect(resolveSimStatusHue("need", "approval", "#fb58e2")).toBe("#fb58e2");
    expect(resolveSimStatusHue("muted", "working", "#fb58e2")).toBeNull();
  });
});
