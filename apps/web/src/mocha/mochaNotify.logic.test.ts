import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  liveInterrupts,
  queueInterrupt,
  resolveMochaNotifyTier,
  resolveStackMode,
  type MochaInterrupt,
  type MochaInterruptThread,
} from "./mochaNotify.logic";
import type { ThreadMuteLevel } from "./threadMute";

const item = (id: string, leaving = false): MochaInterrupt => ({
  key: `env:${id}`,
  ref: { environmentId: "env" as EnvironmentId, threadId: id as ThreadId },
  leaving,
});

const threads = (
  entries: ReadonlyArray<[string, ThreadListStatus, ThreadMuteLevel | null]>,
): ReadonlyMap<string, MochaInterruptThread> =>
  new Map(entries.map(([id, status, muteLevel]) => [`env:${id}`, { status, muteLevel }]));

describe("resolveMochaNotifyTier", () => {
  it("interrupts for approvals, questions and guest requests", () => {
    expect(resolveMochaNotifyTier("input", "approval")).toBe("interrupt");
    expect(resolveMochaNotifyTier("input", "input")).toBe("interrupt");
    expect(resolveMochaNotifyTier("input", "request")).toBe("interrupt");
  });

  it("keeps finished runs, failures and limits ambient", () => {
    expect(resolveMochaNotifyTier("completion", "ready")).toBe("ambient");
    expect(resolveMochaNotifyTier("completion", "approval")).toBe("ambient");
    expect(resolveMochaNotifyTier("input", "failed")).toBe("ambient");
    expect(resolveMochaNotifyTier("input", "limited")).toBe("ambient");
  });
});

describe("queueInterrupt", () => {
  it("puts the newest ask first and keeps one toast per thread", () => {
    const queue = queueInterrupt(
      queueInterrupt(queueInterrupt([], item("a")), item("b")),
      item("a"),
    );
    expect(queue.map((queued) => queued.key)).toEqual(["env:a", "env:b"]);
  });
});

describe("liveInterrupts", () => {
  it("drops threads that stopped asking, are fully muted, are open or are gone", () => {
    const queue = [
      item("ask"),
      item("done"),
      item("muted"),
      item("open"),
      item("sound"),
      item("gone"),
    ];
    const live = liveInterrupts(
      queue,
      threads([
        ["ask", "approval", null],
        ["done", "ready", null],
        ["muted", "input", "all"],
        ["open", "input", null],
        ["sound", "request", "sound"],
      ]),
      "env:open",
    );
    expect(live.map(({ item }) => item.key)).toEqual(["env:ask", "env:sound"]);
  });

  it("keeps a leaving toast until its exit ends", () => {
    const live = liveInterrupts([item("muted", true)], threads([["muted", "input", "all"]]), null);
    expect(live).toHaveLength(1);
  });
});

describe("resolveStackMode", () => {
  it("shows one toast alone and folds two or more into a stack", () => {
    expect(resolveStackMode(0, false)).toBeNull();
    expect(resolveStackMode(1, true)).toBe("single");
    expect(resolveStackMode(2, false)).toBe("collapsed");
    expect(resolveStackMode(3, true)).toBe("expanded");
  });
});
