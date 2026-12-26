import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { deriveGoneQuiet, GONE_QUIET_SNOOZE_MS, snoozeGoneQuiet } from "./goneQuiet.logic";
import type { MochaHomeThread } from "./mochaHome.logic";

const NOW = new Date(2026, 11, 14, 21, 0).getTime();
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function thread(
  id: string,
  idleDays: number,
  overrides: Partial<MochaHomeThread> = {},
): MochaHomeThread {
  const at = daysAgo(idleDays);
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    threadId: id as ThreadId,
    title: id,
    projectName: "mocha",
    projectKey: "env:mocha",
    branch: null,
    worktreePath: null,
    projectRoot: null,
    status: "ready",
    muteLevel: null,
    model: "claude-fable-5-2",
    family: "fable",
    runtimeMode: "approval-required",
    interactionMode: "default",
    waitingSince: at,
    runStartedAt: null,
    runCompletedAt: at,
    runStopped: false,
    latestMessageAt: at,
    createdAt: daysAgo(30),
    updatedAt: at,
    settledAt: null,
    snoozedUntil: null,
    readyForReview: false,
    ask: null,
    planReady: false,
    lastError: null,
    asyncQuestion: false,
    limit: null,
    subagents: 0,
    runningChildren: 0,
    askingChildren: 0,
    ...overrides,
  };
}

describe("deriveGoneQuiet", () => {
  it("lists open threads quiet for two days or more, longest quiet first", () => {
    const items = deriveGoneQuiet(
      [thread("fresh", 1.9), thread("two", 2), thread("ten", 10.5), thread("five", 5)],
      NOW,
      {},
    );
    expect(items.map((item) => [item.thread.threadId, item.idleDays])).toEqual([
      ["ten", 10],
      ["five", 5],
      ["two", 2],
    ]);
  });

  it("counts the newest message or run, so a recent one keeps a thread off", () => {
    expect(
      deriveGoneQuiet(
        [
          thread("message", 9, { latestMessageAt: daysAgo(1) }),
          thread("run", 9, { runStartedAt: daysAgo(1) }),
        ],
        NOW,
        {},
      ),
    ).toEqual([]);
  });

  it("ignores updatedAt, which an unarchive or rename also moves", () => {
    const items = deriveGoneQuiet([thread("a", 9, { updatedAt: daysAgo(0) })], NOW, {});
    expect(items.map((item) => item.idleDays)).toEqual([9]);
  });

  it("falls back to creation for a thread with no message or run", () => {
    const items = deriveGoneQuiet(
      [thread("a", 9, { latestMessageAt: null, runCompletedAt: null, createdAt: daysAgo(3) })],
      NOW,
      {},
    );
    expect(items.map((item) => item.idleDays)).toEqual([3]);
  });

  it("leaves out settled, snoozed, muted, running, asking and unread threads", () => {
    const items = deriveGoneQuiet(
      [
        thread("settled", 4, { settledAt: daysAgo(3) }),
        thread("snoozed", 4, { snoozedUntil: daysAgo(-1) }),
        thread("woke", 4, { snoozedUntil: daysAgo(3) }),
        thread("muted", 4, { muteLevel: "all" }),
        thread("running", 4, { status: "working" }),
        thread("asking", 4, { status: "approval" }),
        thread("unread", 4, { readyForReview: true }),
        thread("local", 4),
      ],
      NOW,
      { "env:local": NOW + 1 },
    );
    expect(items.map((item) => item.thread.threadId)).toEqual(["woke"]);
  });
});

describe("snoozeGoneQuiet", () => {
  it("snoozes for seven days and drops ended snoozes", () => {
    expect(snoozeGoneQuiet({ old: NOW - 1, live: NOW + 5 }, "new", NOW)).toEqual({
      live: NOW + 5,
      new: NOW + GONE_QUIET_SNOOZE_MS,
    });
  });
});
