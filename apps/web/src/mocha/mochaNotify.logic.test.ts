import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  canApproveFromPreview,
  collapseInterrupts,
  liveInterrupts,
  queueInterrupt,
  resolveMochaNotifyTier,
  resolveStackMode,
  type MochaInterrupt,
  type MochaInterruptThread,
} from "./mochaNotify.logic";
import { approvalPreview } from "./mochaHome.logic";
import type { ThreadMuteLevel } from "./threadMute";

const item = (id: string, leaving = false): MochaInterrupt => ({
  key: `env:${id}`,
  ref: { environmentId: "env" as EnvironmentId, threadId: id as ThreadId },
  leaving,
});

const NOW = Date.parse("2026-12-18T00:00:00Z");

const threads = (
  entries: ReadonlyArray<
    [string, ThreadListStatus, ThreadMuteLevel | null, Partial<MochaInterruptThread>?]
  >,
): ReadonlyMap<string, MochaInterruptThread> =>
  new Map(
    entries.map(([id, status, muteLevel, extra]) => [
      `env:${id}`,
      { status, muteLevel, settledAt: null, snoozedUntil: null, ...extra },
    ]),
  );

describe("resolveMochaNotifyTier", () => {
  it("interrupts for approvals, questions and guest requests", () => {
    expect(resolveMochaNotifyTier("input", "approval")).toBe("interrupt");
    expect(resolveMochaNotifyTier("input", "input")).toBe("interrupt");
    expect(resolveMochaNotifyTier("input", "request")).toBe("interrupt");
    expect(resolveMochaNotifyTier("input", "failed")).toBe("interrupt");
  });

  it("keeps finished runs and limits ambient", () => {
    expect(resolveMochaNotifyTier("completion", "ready")).toBe("ambient");
    expect(resolveMochaNotifyTier("completion", "approval")).toBe("ambient");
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

  it("drops a dismissed toast when a new ask folds the stack, so it never sticks", () => {
    // A dismissed single toast is leaving; a second ask arrives before its exit ends.
    const queue = queueInterrupt([item("a", true)], item("b"));
    const live = liveInterrupts(
      queue,
      threads([
        ["a", "approval", null],
        ["b", "input", null],
      ]),
      null,
      NOW,
    );
    expect(live.map(({ item }) => item.key)).toEqual(["env:b"]);
    expect(resolveStackMode(live.length, false)).toBe("single");
  });
});

describe("collapseInterrupts", () => {
  it("drops leaving toasts when the stack folds, so the count stays true", () => {
    const queue = collapseInterrupts([item("a"), item("b", true), item("c")]);
    expect(queue.map((queued) => queued.key)).toEqual(["env:a", "env:c"]);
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
      NOW,
    );
    expect(live.map(({ item }) => item.key)).toEqual(["env:ask", "env:sound"]);
  });

  it("drops settled threads and threads snoozed into the future", () => {
    const live = liveInterrupts(
      [item("settled"), item("snoozed"), item("woke")],
      threads([
        ["settled", "approval", null, { settledAt: "2026-12-17T00:00:00Z" }],
        ["snoozed", "input", null, { snoozedUntil: "2026-12-18T01:00:00Z" }],
        ["woke", "input", null, { snoozedUntil: "2026-12-17T23:00:00Z" }],
      ]),
      null,
      NOW,
    );
    expect(live.map(({ item }) => item.key)).toEqual(["env:woke"]);
  });

  it("keeps a leaving toast until its exit ends", () => {
    const live = liveInterrupts(
      [item("muted", true)],
      threads([["muted", "input", "all"]]),
      null,
      NOW,
    );
    expect(live).toHaveLength(1);
  });
});

describe("canApproveFromPreview", () => {
  const ask = (extra: Partial<ThreadPendingApproval>) => {
    const approval = {
      requestId: "request",
      requestKind: "command",
      createdAt: "2026-12-18T00:00:00Z",
      responseCapability: "live",
      ...extra,
    } as ThreadPendingApproval;
    return canApproveFromPreview(
      approval,
      approvalPreview(approval.detail || approval.requestKind),
    );
  };

  it("allows approve only when one line shows the whole request", () => {
    expect(ask({ detail: "  rm  -rf dist " })).toBe(true);
    expect(ask({ detail: "git push\ngit push --force" })).toBe(false);
    expect(ask({ detail: `echo ${"x".repeat(200)}` })).toBe(false);
    expect(ask({})).toBe(false);
    expect(ask({ detail: "" })).toBe(false);
  });

  it("refuses a line that hides a character or leaves out a note", () => {
    expect(ask({ detail: "rm -rf dist\u202e txt" })).toBe(false);
    expect(ask({ detail: "ls", reason: "Needs the network" })).toBe(false);
    expect(ask({ detail: "ls", appName: "Mail" })).toBe(false);
    expect(ask({ detail: "src/a.ts", requestKind: "file-change" })).toBe(false);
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
