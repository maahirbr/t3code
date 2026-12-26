import type {
  PendingThreadRequests,
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  approvalPreview,
  countNeedsYou,
  deriveMomentum,
  deriveNeedsYou,
  deriveReadyToReview,
  deriveResetReadouts,
  deriveRunning,
  digitOf,
  formatWaiting,
  isPlanReady,
  isQueued,
  isStaleScratchTitle,
  isVisitOver,
  moveSelection,
  resolveSelection,
  questionOptionValue,
  quotaBadge,
  quotaState,
  quotaStatesKey,
  rankProjectsByActivity,
  resolveNeedsYouAction,
  runningLane,
  stepQueue,
  tallyChild,
  toHomeVisit,
  type ChildTally,
  type MochaHomeThread,
} from "./mochaHome.logic";
import type { QuotaLane } from "./quotaMeter.logic";
import { ASK_HUE, FAILED_HUE, MODEL_HUES } from "./threadStatusMark.logic";

const NOW = new Date(2026, 11, 14, 21, 0).getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function thread(id: string, overrides: Partial<MochaHomeThread> = {}): MochaHomeThread {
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
    waitingSince: minutesAgo(1),
    runStartedAt: null,
    runCompletedAt: null,
    runStopped: false,
    latestMessageAt: null,
    createdAt: minutesAgo(60 * 48),
    updatedAt: minutesAgo(1),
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

describe("deriveNeedsYou", () => {
  it("lists the five waiting kinds, asks before failures", () => {
    const items = deriveNeedsYou(
      [
        thread("a", { status: "approval", waitingSince: minutesAgo(3) }),
        thread("b", { status: "input", waitingSince: minutesAgo(14) }),
        thread("c", { status: "working" }),
        thread("d", { status: "failed", waitingSince: minutesAgo(30) }),
        thread("e", { status: "ready" }),
        thread("f", { status: "request", waitingSince: minutesAgo(1) }),
        thread("g", { status: "limited", waitingSince: minutesAgo(2) }),
      ],
      NOW,
    );
    expect(items.map((item) => [item.thread.threadId, item.kind, item.waitingMinutes])).toEqual([
      ["b", "input", 14],
      ["a", "approval", 3],
      ["f", "request", 1],
      ["d", "failed", 30],
      ["g", "limited", 2],
    ]);
  });

  it("lists a ready plan as a plan and keeps it out of Done", () => {
    const threads = [
      thread("p", { planReady: true, readyForReview: true, interactionMode: "plan" }),
      thread("busy", { status: "working", planReady: true }),
      thread("done", { readyForReview: true, runCompletedAt: minutesAgo(2) }),
    ];
    expect(deriveNeedsYou(threads, NOW).map((item) => [item.thread.threadId, item.kind])).toEqual([
      ["p", "plan"],
    ]);
    expect(deriveReadyToReview(threads, NOW).map((item) => item.thread.threadId)).toEqual(["done"]);
  });

  it("sorts by wait alone for newest and oldest", () => {
    const threads = [
      thread("a", { status: "approval", waitingSince: minutesAgo(3) }),
      thread("d", { status: "failed", waitingSince: minutesAgo(1) }),
      thread("b", { status: "input", waitingSince: minutesAgo(14) }),
    ];
    const ids = (sort: "newest" | "oldest") =>
      deriveNeedsYou(threads, NOW, sort).map((item) => item.thread.threadId);
    expect(ids("newest")).toEqual(["d", "a", "b"]);
    expect(ids("oldest")).toEqual(["b", "a", "d"]);
  });

  it("leaves out settled and snoozed threads until the snooze ends", () => {
    const threads = [
      thread("settled", { status: "approval", settledAt: minutesAgo(2) }),
      thread("snoozed", { status: "input", snoozedUntil: new Date(NOW + 60_000).toISOString() }),
      thread("woke", { status: "failed", snoozedUntil: minutesAgo(1) }),
    ];
    expect(deriveNeedsYou(threads, NOW).map((item) => item.thread.threadId)).toEqual(["woke"]);
    expect(countNeedsYou(threads, NOW)).toBe(1);
  });

  it("drops only fully muted threads", () => {
    const threads = [
      thread("a", { status: "approval", muteLevel: "all" }),
      thread("b", { status: "approval", muteLevel: "until-needs-me" }),
      thread("c", { status: "input", muteLevel: "sound" }),
    ];
    expect(deriveNeedsYou(threads, NOW).map((item) => item.thread.threadId)).toEqual(["b", "c"]);
    expect(countNeedsYou(threads)).toBe(2);
  });

  it("paints failures red and every ask in the ask level's hue", () => {
    const [input, failed] = deriveNeedsYou(
      [
        thread("a", { status: "failed", waitingSince: minutesAgo(5) }),
        thread("b", { status: "input", family: "neon" }),
      ],
      NOW,
    );
    expect(failed?.hue).toBe(FAILED_HUE);
    expect(input?.hue).toBe(ASK_HUE);
  });
});

describe("a finished thread that ends on a question", () => {
  const ask = { question: "Should I push it?", count: 1 };
  const done = { readyForReview: true, runCompletedAt: minutesAgo(5), waitingSince: minutesAgo(5) };

  it("needs you instead of waiting for a review, above failures", () => {
    const threads = [
      thread("failed", { status: "failed" }),
      thread("done", done),
      thread("asks", { ...done, ask }),
    ];
    expect(deriveNeedsYou(threads, NOW).map((item) => [item.thread.threadId, item.kind])).toEqual([
      ["asks", "ask"],
      ["failed", "failed"],
    ]);
    expect(countNeedsYou(threads, NOW)).toBe(2);
    expect(deriveReadyToReview(threads, NOW).map((item) => item.thread.threadId)).toEqual(["done"]);
  });

  it("stays quiet while it runs again, is settled or is fully muted", () => {
    const threads = [
      thread("runs", { ...done, ask, status: "working" }),
      thread("settled", { ...done, ask, settledAt: minutesAgo(1) }),
      thread("muted", { ...done, ask, muteLevel: "all" }),
    ];
    expect(deriveNeedsYou(threads, NOW)).toEqual([]);
    expect(deriveReadyToReview(threads, NOW)).toEqual([]);
  });
});

describe("deriveReadyToReview", () => {
  it("lists unread finished threads newest first, without parked or muted ones", () => {
    const items = deriveReadyToReview(
      [
        thread("old", { readyForReview: true, runCompletedAt: minutesAgo(50) }),
        thread("new", { readyForReview: true, runCompletedAt: minutesAgo(5), family: "neon" }),
        thread("read", { runCompletedAt: minutesAgo(2) }),
        thread("settled", {
          readyForReview: true,
          runCompletedAt: minutesAgo(1),
          settledAt: minutesAgo(1),
        }),
        thread("snoozed", {
          readyForReview: true,
          runCompletedAt: minutesAgo(1),
          snoozedUntil: new Date(NOW + 60_000).toISOString(),
        }),
        thread("muted", { readyForReview: true, runCompletedAt: minutesAgo(1), muteLevel: "all" }),
        thread("asks", { readyForReview: true, status: "input", runCompletedAt: minutesAgo(1) }),
      ],
      NOW,
    );
    expect(items.map((item) => [item.thread.threadId, item.finishedMinutes])).toEqual([
      ["new", 5],
      ["old", 50],
    ]);
    expect(items[0]?.hue).toBe(MODEL_HUES.neon);
  });
});

describe("deriveRunning", () => {
  it("lists working, preparing and waiting threads, longest first", () => {
    const items = deriveRunning(
      [
        thread("a", { status: "working", runStartedAt: minutesAgo(5) }),
        thread("b", { status: "preparing", runStartedAt: minutesAgo(40) }),
        thread("c", { status: "approval" }),
        thread("d", { status: "waiting", runStartedAt: minutesAgo(12), family: "opus" }),
      ],
      NOW,
    );
    expect(items.map((item) => [item.thread.threadId, item.elapsedMinutes])).toEqual([
      ["b", 40],
      ["d", 12],
      ["a", 5],
    ]);
    expect(items[1]?.hue).toBe(MODEL_HUES.opus);
  });

  it("keeps a lane inside the track and stable for the same thread", () => {
    for (const minutes of [0, 5, 60, 600]) {
      const lane = runningLane("env:thread-x", minutes);
      expect(lane).toEqual(runningLane("env:thread-x", minutes));
      expect(lane.laneOffset).toBeGreaterThanOrEqual(0);
      expect(lane.laneOffset + lane.laneWidth).toBeLessThanOrEqual(100);
    }
    expect(runningLane("k", 0).laneWidth).toBe(14);
    expect(runningLane("k", 600).laneWidth).toBe(64);
  });
});

describe("deriveMomentum", () => {
  it("counts runs closed today and threads still open", () => {
    const momentum = deriveMomentum(
      [
        thread("done-today", { runCompletedAt: minutesAgo(30), family: "opus" }),
        thread("done-yesterday", { runCompletedAt: minutesAgo(60 * 30) }),
        thread("running", { status: "working" }),
        thread("asks", { status: "input", runCompletedAt: minutesAgo(10) }),
        thread("asks-old", { status: "input", runCompletedAt: minutesAgo(60 * 30) }),
        thread("muted", { status: "working", muteLevel: "all" }),
      ],
      NOW,
    );
    expect(momentum.closed).toBe(1);
    expect(momentum.open).toBe(2);
    expect(momentum.squares.map((square) => [square.key, square.form])).toEqual([
      ["env:done-today", "done"],
      ["env:running", "running"],
      ["env:asks", "need"],
    ]);
  });
});

describe("deriveResetReadouts", () => {
  const lane = (model: QuotaLane["model"], overrides: Partial<QuotaLane> = {}): QuotaLane => ({
    key: model,
    model,
    sublabel: null,
    color: "",
    usedPercent: 40,
    exhausted: false,
    resetsAt: null,
    resetLabel: "14:00",
    ...overrides,
  });

  it("reads Neon and the Claude lane as Fable", () => {
    expect(
      deriveResetReadouts([
        lane("neon"),
        lane("claude", { exhausted: true, resetLabel: "17 Dec 11:30" }),
      ]),
    ).toEqual([
      {
        name: "Neon",
        hue: MODEL_HUES.neon,
        exhausted: false,
        usedPercent: 40,
        resetLabel: "14:00",
      },
      {
        name: "Fable",
        hue: MODEL_HUES.fable,
        exhausted: true,
        usedPercent: 40,
        resetLabel: "17 Dec 11:30",
      },
    ]);
    expect(deriveResetReadouts([])).toEqual([]);
  });
});

describe("a visit from Home", () => {
  const over = (opened: MochaHomeThread, later: MochaHomeThread | undefined) =>
    isVisitOver(toHomeVisit(opened), later, NOW);

  it("starts only from a thread that waits or has finished unread", () => {
    expect(isQueued(thread("a", { status: "approval" }), NOW)).toBe(true);
    expect(isQueued(thread("a", { readyForReview: true }), NOW)).toBe(true);
    expect(isQueued(thread("a", { status: "working" }), NOW)).toBe(false);
    expect(isQueued(thread("a"), NOW)).toBe(false);
  });

  it("ends an approval when it is answered, and waits for the next one", () => {
    const opened = thread("a", { status: "approval" });
    expect(over(opened, opened)).toBe(false);
    expect(over(opened, thread("a", { status: "working" }))).toBe(true);
    expect(over(opened, thread("a", { status: "input" }))).toBe(false);
  });

  it("is over at once for a finished thread", () => {
    expect(over(thread("a", { readyForReview: true }), thread("a"))).toBe(true);
  });

  it("holds a closing question until a new turn, though opening it marks it read", () => {
    const runCompletedAt = minutesAgo(5);
    const opened = thread("a", {
      readyForReview: true,
      runCompletedAt,
      ask: { question: "Push?" } as unknown as MochaHomeThread["ask"],
    });
    expect(over(opened, thread("a", { runCompletedAt }))).toBe(false);
    expect(over(opened, thread("a", { runCompletedAt, status: "working" }))).toBe(true);
    expect(over(opened, thread("a", { runCompletedAt, status: "offline" }))).toBe(false);
    expect(over(opened, thread("a", { runCompletedAt: minutesAgo(1) }))).toBe(true);
    expect(over(opened, thread("a", { runCompletedAt, settledAt: minutesAgo(1) }))).toBe(true);
    expect(over(opened, undefined)).toBe(true);
  });
});

describe("helpers", () => {
  it("steps from no selection to either end of the queue", () => {
    expect(stepQueue(null, 1, 4)).toBe(0);
    expect(stepQueue(null, -1, 4)).toBe(3);
    expect(stepQueue(3, 1, 4)).toBe(0);
    expect(stepQueue(null, -1, 0)).toBe(0);
  });

  it("wraps the triage selection", () => {
    expect(moveSelection(0, -1, 3)).toBe(2);
    expect(moveSelection(2, 1, 3)).toBe(0);
    expect(moveSelection(0, 1, 0)).toBe(0);
  });

  it("keeps the selection on its card through a reorder", () => {
    const selection = { key: "b", index: 1 };
    expect(resolveSelection(["a", "b", "c"], selection)).toBe(selection);
    expect(resolveSelection(["b", "c", "a"], selection)).toEqual({ key: "b", index: 0 });
  });

  it("falls back to the last index only when the card leaves", () => {
    expect(resolveSelection(["a", "c"], { key: "b", index: 1 })).toEqual({ key: "c", index: 1 });
    expect(resolveSelection(["a"], { key: "b", index: 1 })).toEqual({ key: "a", index: 0 });
    expect(resolveSelection(["a", "b"], { key: null, index: 0 })).toEqual({ key: "a", index: 0 });
    const none = { key: null, index: 0 };
    expect(resolveSelection([], none)).toBe(none);
  });

  it("formats waits compactly", () => {
    expect(formatWaiting(14)).toBe("14m");
    expect(formatWaiting(65)).toBe("1h 05m");
    expect(formatWaiting(60 * 42 + 18)).toBe("1d 18h");
    expect(formatWaiting(60 * 50)).toBe("2d");
  });
});

describe("quotaBadge", () => {
  const readouts = [
    { name: "Neon", hue: "", exhausted: false, usedPercent: 42, resetLabel: null },
    { name: "Fable", hue: "", exhausted: true, usedPercent: 100, resetLabel: "17:00" },
  ] as const;

  it("shows a percent or OUT for Neon and Fable only", () => {
    expect(quotaBadge("neon", readouts)).toBe("42%");
    expect(quotaBadge("fable", readouts)).toBe("OUT");
    expect(quotaBadge("opus", readouts)).toBeNull();
    expect(quotaBadge("neon", [])).toBeNull();
  });

  it("reduces the lanes to ok or out, so the cost order ignores percent moves", () => {
    const key = quotaStatesKey(readouts);
    expect(quotaStatesKey([{ ...readouts[0], usedPercent: 43 }, readouts[1]])).toBe(key);
    expect(quotaState("neon", key)).toBe("ok");
    expect(quotaState("fable", key)).toBe("out");
    expect(quotaState("opus", key)).toBeNull();
    expect(quotaState("neon", "")).toBeNull();
  });
});

describe("isPlanReady", () => {
  const run = (status: "completed" | "running") => ({
    runId: "run-1" as never,
    status,
    requestedAt: null,
    startedAt: null,
    completedAt: null,
    assistantMessageId: null,
  });
  const shell = (overrides: Partial<Parameters<typeof isPlanReady>[0]> = {}) => ({
    interactionMode: "plan" as const,
    hasActionableProposedPlan: true,
    hasPendingUserInput: false,
    latestRun: run("completed"),
    runtime: null,
    ...overrides,
  });

  it("follows the sidebar's Plan Ready rule", () => {
    expect(isPlanReady(shell())).toBe(true);
    expect(isPlanReady(shell({ interactionMode: "default" }))).toBe(false);
    expect(isPlanReady(shell({ hasActionableProposedPlan: false }))).toBe(false);
    expect(isPlanReady(shell({ hasPendingUserInput: true }))).toBe(false);
    expect(isPlanReady(shell({ latestRun: run("running") }))).toBe(false);
    expect(isPlanReady(shell({ latestRun: null }))).toBe(false);
  });
});

describe("resolveNeedsYouAction", () => {
  const requestId = "req-1" as RuntimeRequestId;
  const approval = (overrides: Partial<ThreadPendingApproval> = {}): ThreadPendingApproval => ({
    requestId,
    requestKind: "command",
    createdAt: minutesAgo(1),
    detail: "bun run test\n--watch",
    responseCapability: "live",
    ...overrides,
  });
  const input = (overrides: Partial<ThreadPendingUserInput> = {}): ThreadPendingUserInput => ({
    requestId,
    createdAt: minutesAgo(1),
    questions: [
      { id: "q1", header: "Branch", question: "Which branch?", options: [], multiSelect: false },
    ],
    responseCapability: "live",
    dismissible: false,
    ...overrides,
  });
  const pending = (value: Partial<PendingThreadRequests>): PendingThreadRequests => ({
    approvals: [],
    userInputs: [],
    ...value,
  });

  it("approves one live approval in place with a one-line preview", () => {
    expect(resolveNeedsYouAction("approval", pending({ approvals: [approval()] }))).toEqual({
      type: "approve",
      approval: approval(),
      preview: "bun run test",
    });
  });

  it("opens the thread for approvals the card cannot answer", () => {
    const open = { type: "open" };
    expect(resolveNeedsYouAction("approval", null)).toEqual(open);
    expect(
      resolveNeedsYouAction(
        "approval",
        pending({ approvals: [approval({ responseCapability: "not_resumable" })] }),
      ),
    ).toEqual(open);
    expect(
      resolveNeedsYouAction(
        "approval",
        pending({
          approvals: [approval({ options: [{ decision: "accept", label: "Run once" }] })],
        }),
      ),
    ).toEqual(open);
    expect(
      resolveNeedsYouAction("approval", pending({ approvals: [approval(), approval()] })),
    ).toEqual(open);
  });

  it("answers a live request on the card, also with several questions, and opens anything richer", () => {
    const one = input();
    expect(resolveNeedsYouAction("input", pending({ userInputs: [one] }))).toEqual({
      type: "question",
      input: one,
    });
    const base = one.questions[0]!;
    const several = input({ questions: [base, { ...base, id: "q2" }] });
    expect(resolveNeedsYouAction("input", pending({ userInputs: [several] })).type).toBe(
      "question",
    );
    const choices = input({
      questions: [
        {
          ...base,
          options: [{ label: "main", description: "main" }],
          multiSelect: true,
          minSelections: 1,
          allowCustomAnswer: false,
        },
      ],
    });
    expect(resolveNeedsYouAction("input", pending({ userInputs: [choices] })).type).toBe(
      "question",
    );
    for (const richer of [
      input({ questions: [] }),
      input({ questions: [base, { ...base, id: "q2", allowCustomAnswer: false }] }),
      input({ responseCapability: "not_resumable" }),
      input({ responseMode: "message" }),
    ]) {
      expect(resolveNeedsYouAction("input", pending({ userInputs: [richer] }))).toEqual({
        type: "open",
      });
    }
    expect(resolveNeedsYouAction("input", pending({ userInputs: [one, input()] }))).toEqual({
      type: "open",
    });
    // A draft holding images or files can only be sent from the thread.
    expect(resolveNeedsYouAction("input", pending({ userInputs: [one] }), true)).toEqual({
      type: "open",
    });
  });

  it("maps digits to options and never past the list", () => {
    const question = {
      ...input().questions[0]!,
      options: [
        { label: "main", description: "main" },
        { label: "dev", description: "dev", value: "develop" },
      ],
    };
    expect(questionOptionValue(question, 1)).toBe("main");
    expect(questionOptionValue(question, 2)).toBe("develop");
    expect(questionOptionValue(question, 3)).toBeNull();
    expect(digitOf("1")).toBe(1);
    expect(digitOf("9")).toBe(9);
    expect(digitOf("0")).toBeNull();
    expect(digitOf("a")).toBeNull();
  });

  it("replies to failures and limits with a message, and opens guest requests", () => {
    expect(resolveNeedsYouAction("failed", null)).toEqual({ type: "message" });
    expect(resolveNeedsYouAction("limited", null)).toEqual({ type: "message" });
    expect(resolveNeedsYouAction("request", pending({}))).toEqual({ type: "open" });
  });

  it("cuts long previews at a word", () => {
    const long = `run ${"word ".repeat(40)}`;
    const preview = approvalPreview(long);
    expect(preview.length).toBeLessThanOrEqual(120);
    expect(preview.endsWith("word…")).toBe(true);
    expect(approvalPreview("\n  \n  ls   -la ")).toBe("ls -la");
  });
});

describe("quick launch projects", () => {
  it("spots dated scratch folders only", () => {
    expect(isStaleScratchTitle("scratch-2026-12-01-940e7b")).toBe(true);
    expect(isStaleScratchTitle("Scratch-2025-01-09-x")).toBe(true);
    expect(isStaleScratchTitle("scratchpad")).toBe(false);
    expect(isStaleScratchTitle("t3code")).toBe(false);
  });

  it("ranks by latest thread activity, then the project's own dates", () => {
    const project = (key: string, updatedAt: string) => ({ key, updatedAt, createdAt: updatedAt });
    const ranked = rankProjectsByActivity(
      [
        project("quiet", minutesAgo(5)),
        project("busy", minutesAgo(600)),
        project("old", minutesAgo(900)),
      ],
      new Map([["busy", NOW - 60_000]]),
    );
    expect(ranked.map((entry) => entry.key)).toEqual(["busy", "quiet", "old"]);
  });
});

describe("priority order", () => {
  it("puts asks above failures, what blocks the most work first, and a self-resuming limit last", () => {
    const threads = [
      thread("late-failure", { status: "failed", waitingSince: minutesAgo(90) }),
      thread("blocker", { status: "approval", waitingSince: minutesAgo(2), subagents: 2 }),
      thread("async", { status: "input", waitingSince: minutesAgo(2), asyncQuestion: true }),
      thread("auto", {
        status: "limited",
        waitingSince: minutesAgo(600),
        limit: {
          runId: "r1" as never,
          resetAt: minutesAgo(-30),
          stoppedAt: minutesAgo(600),
          recovery: { runId: "r1", resetAt: minutesAgo(-30), autoResume: true } as never,
          requestPending: false,
        },
      }),
    ];
    const items = deriveNeedsYou(threads, NOW);
    expect(items.map((item) => item.thread.threadId)).toEqual([
      "blocker",
      "async",
      "late-failure",
      "auto",
    ]);
    expect(items[0]!.cost.waiters).toBe(2);
    expect(items.at(-1)!.cost.score).toBe(0);
  });
});

describe("tallyChild", () => {
  const child = (parent: string | null, relationship: "subagent" | "fork", archived = false) =>
    ({
      environmentId: "env" as EnvironmentId,
      archivedAt: archived ? minutesAgo(1) : null,
      lineage: {
        parentThreadId: parent as ThreadId | null,
        relationshipToParent: relationship,
      },
    }) as never;

  it("counts running and asking subagent children under their parent only", () => {
    const tally: ChildTally = new Map();
    tallyChild(tally, child("p", "subagent"), "working");
    tallyChild(tally, child("p", "subagent"), "approval");
    tallyChild(tally, child("p", "subagent"), "ready");
    tallyChild(tally, child("p", "fork"), "working");
    tallyChild(tally, child("p", "subagent", true), "working");
    tallyChild(tally, child(null, "subagent"), "working");
    expect([...tally.values()]).toEqual([{ running: 1, asking: 1 }]);
  });
});
