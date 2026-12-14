import type {
  PendingThreadRequests,
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  approvalPreview,
  countNeedsYou,
  deriveMomentum,
  deriveNeedsYou,
  deriveResetReadouts,
  deriveRunning,
  formatWaiting,
  moveSelection,
  quotaBadge,
  resolveNeedsYouAction,
  runningLane,
  type MochaHomeThread,
} from "./mochaHome.logic";
import type { QuotaLane } from "./quotaMeter.logic";
import { SIM_FAILED_HUE, SIM_MODEL_HUES } from "./simThreadStatus.logic";

const NOW = new Date(2026, 11, 14, 21, 0).getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function thread(id: string, overrides: Partial<MochaHomeThread> = {}): MochaHomeThread {
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    threadId: id as ThreadId,
    title: id,
    projectName: "mocha",
    branch: null,
    status: "ready",
    muteLevel: null,
    model: "claude-fable-5-2",
    family: "fable",
    runtimeMode: "approval-required",
    interactionMode: "default",
    waitingSince: minutesAgo(1),
    runStartedAt: null,
    runCompletedAt: null,
    createdAt: minutesAgo(60 * 48),
    ...overrides,
  };
}

describe("deriveNeedsYou", () => {
  it("lists the five waiting kinds oldest first and skips the rest", () => {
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
      ["d", "failed", 30],
      ["b", "input", 14],
      ["a", "approval", 3],
      ["g", "limited", 2],
      ["f", "request", 1],
    ]);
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

  it("paints failures red and the rest in the model's hue", () => {
    const [failed, input] = deriveNeedsYou(
      [
        thread("a", { status: "failed", waitingSince: minutesAgo(5) }),
        thread("b", { status: "input", family: "neon" }),
      ],
      NOW,
    );
    expect(failed?.hue).toBe(SIM_FAILED_HUE);
    expect(input?.hue).toBe(SIM_MODEL_HUES.neon);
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
    expect(items[1]?.hue).toBe(SIM_MODEL_HUES.opus);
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
        hue: SIM_MODEL_HUES.neon,
        exhausted: false,
        usedPercent: 40,
        resetLabel: "14:00",
      },
      {
        name: "Fable",
        hue: SIM_MODEL_HUES.fable,
        exhausted: true,
        usedPercent: 40,
        resetLabel: "17 Dec 11:30",
      },
    ]);
    expect(deriveResetReadouts([])).toEqual([]);
  });
});

describe("helpers", () => {
  it("wraps the triage selection", () => {
    expect(moveSelection(0, -1, 3)).toBe(2);
    expect(moveSelection(2, 1, 3)).toBe(0);
    expect(moveSelection(0, 1, 0)).toBe(0);
  });

  it("formats waits compactly", () => {
    expect(formatWaiting(14)).toBe("14m");
    expect(formatWaiting(65)).toBe("1h 05m");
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

  it("answers one free-text question and opens anything richer", () => {
    expect(resolveNeedsYouAction("input", pending({ userInputs: [input()] }))).toEqual({
      type: "answer",
      requestId,
      questionId: "q1",
      question: "Which branch?",
    });
    const base = input().questions[0]!;
    for (const richer of [
      input({ questions: [base, { ...base, id: "q2" }] }),
      input({ questions: [{ ...base, allowCustomAnswer: false }] }),
      input({ responseCapability: "not_resumable" }),
      input({ responseMode: "message" }),
    ]) {
      expect(resolveNeedsYouAction("input", pending({ userInputs: [richer] }))).toEqual({
        type: "open",
      });
    }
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
