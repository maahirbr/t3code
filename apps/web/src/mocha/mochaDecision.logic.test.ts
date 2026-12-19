import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  activeProposedPlan,
  approvalFileChanges,
  lastAssistantLine,
  lastUserReply,
  lastUserRequest,
  RETRY_PROMPT,
  wrongQuestionAnswer,
  limitToggle,
  resultLine,
  needsYouCost,
  needsYouKindWeight,
} from "./mochaDecision.logic";

type Plans = ThreadStructure["plans"];
type Items = ThreadStructure["turnItems"];

function plan(id: string, status: "active" | "completed", markdown: string, inItem = false) {
  return {
    id,
    threadId: "t",
    runId: null,
    nodeId: "n",
    status,
    kind: "proposed_plan",
    markdown,
    ...(inItem ? { detailInTurnItem: true } : {}),
  } as unknown as Plans[number];
}

describe("activeProposedPlan", () => {
  it("reads the latest active proposed plan", () => {
    const plans = [plan("p1", "active", "# Old"), plan("p2", "completed", "# Done")];
    expect(activeProposedPlan({ plans, turnItems: [] })).toEqual({
      planId: "p1",
      markdown: "# Old",
    });
    expect(activeProposedPlan({ plans: [plan("p2", "completed", "# Done")], turnItems: [] })).toBe(
      null,
    );
    expect(activeProposedPlan(null)).toBe(null);
  });

  it("reads a plan kept in its turn item, and waits while that item is not loaded", () => {
    const plans = [plan("p1", "active", "", true)];
    const item = { type: "proposed_plan", planId: "p1", markdown: "# From item" };
    expect(activeProposedPlan({ plans, turnItems: [item] as unknown as Items })).toEqual({
      planId: "p1",
      markdown: "# From item",
    });
    expect(activeProposedPlan({ plans, turnItems: [] })).toBe(null);
  });
});

const costThread: Parameters<typeof needsYouKindWeight>[0]["thread"] = {
  asyncQuestion: false,
  limit: null,
  subagents: 0,
  runningChildren: 0,
  askingChildren: 0,
};

describe("needsYouCost", () => {
  it("weighs each kind", () => {
    const weight = (kind: Parameters<typeof needsYouKindWeight>[0]["kind"], thread = costThread) =>
      needsYouKindWeight({ kind, thread });
    expect(weight("approval")).toBe(3);
    expect(weight("request")).toBe(3);
    expect(weight("input")).toBe(3);
    expect(weight("input", { ...costThread, asyncQuestion: true })).toBe(1);
    expect(weight("plan")).toBe(2);
    expect(weight("failed")).toBe(1);
    const limit = { runId: "r1", recovery: { runId: "r1", autoResume: true } };
    expect(weight("limited", { ...costThread, limit: { runId: "r1", recovery: null } })).toBe(0.5);
    expect(weight("limited", { ...costThread, limit })).toBe(0);
    expect(
      weight("limited", {
        ...costThread,
        limit: { ...limit, recovery: { runId: "r0", autoResume: true } },
      }),
    ).toBe(0.5);
  });

  it("multiplies kind, model, waiters and log time, counting overlapping children once", () => {
    const thread = { ...costThread, subagents: 2, runningChildren: 1, askingChildren: 1 };
    const cost = needsYouCost({ kind: "approval", waitingMinutes: 14, thread }, "ok");
    expect(cost.waiters).toBe(3);
    expect(cost.score).toBeCloseTo(3 * 1.5 * 4 * Math.log2(16));
    expect(
      needsYouCost({ kind: "approval", waitingMinutes: 0, thread: costThread }, "out"),
    ).toEqual({ score: 1.5, waiters: 0, quotaOut: true });
    expect(needsYouCost({ kind: "plan", waitingMinutes: 2, thread: costThread }, null).score).toBe(
      4,
    );
  });
});

describe("lastAssistantLine", () => {
  it("reads the agent's last non-empty line and cuts long ones", () => {
    const items = [
      { type: "assistant_message", text: "first\n\n  Running   the   tests  \n" },
      { type: "command", text: "ignored" },
    ];
    expect(lastAssistantLine(items)).toBe("Running the tests");
    expect(lastAssistantLine([{ type: "assistant_message", text: "  " }])).toBe(null);
    const long = lastAssistantLine([{ type: "assistant_message", text: "x".repeat(400) }]);
    expect(long).toHaveLength(160);
    expect(long?.endsWith("…")).toBe(true);
  });

  it("drops Markdown marks and lines from before the person's last message", () => {
    const old = { type: "assistant_message", text: "**Better question:** what does `Save` do?" };
    expect(lastAssistantLine([old])).toBe("Better question: what does Save do?");
    expect(lastAssistantLine([old, { type: "user_message", text: "It saves." }])).toBe(null);
  });

  it("opens with the point of text the agent sent with send_to_user", () => {
    const sentMessage = "**Your goal:** pick a colour.\n\n**What I assumed:**\n- A page exists.";
    const sent = {
      type: "dynamic_tool",
      toolName: "mcp__t3-code__send_to_user",
      output: { structuredContent: { sentMessage }, content: [] },
    };
    const question = { type: "user_input_request" };
    expect(lastAssistantLine([{ type: "user_message", text: "Wrong" }, sent, question])).toBe(
      "Your goal: pick a colour.",
    );
  });
});

describe("lastUserRequest", () => {
  const said = (text: string, over: object = {}) =>
    ({
      type: "user_message",
      messageId: "m",
      text,
      createdBy: "user",
      creationSource: "web",
      ...over,
    }) as never;
  const goal = said("Show how many seats are left\n on each sailing");

  it("passes over short replies, Mocha's own retry, answers, steers and messages agents or schedules sent", () => {
    expect(
      lastUserRequest([
        goal,
        said("yes, do both"),
        said("Check the winter timetable every morning", { scheduledTaskId: "task" }),
        said("The child thread finished its part of the work", { createdBy: "agent" }),
        said(RETRY_PROMPT),
        said("Which version should win?\nKeep the newest edit", { messageId: "async-answer:1" }),
        said("No new packages, a plain filter is enough", { inputIntent: "steer" }),
        { type: "assistant_message", text: "Which database should I use for the seats?" } as never,
      ]),
    ).toBe("Show how many seats are left on each sailing");
  });

  it("uses a short message when nothing longer is loaded, and cuts long ones", () => {
    expect(lastUserRequest([said("Fix the map"), said("go on")])).toBe("go on");
    expect(lastUserRequest([])).toBe(null);
    expect(lastUserRequest([said("x".repeat(4000))])).toHaveLength(2000);
  });
});

describe("lastUserReply", () => {
  const said = (text: string, over: object = {}) =>
    ({
      type: "user_message",
      messageId: "m",
      text,
      createdBy: "user",
      creationSource: "web",
      ...over,
    }) as never;
  const answered = (answer: string) =>
    ({ type: "user_input_request", questionAnswer: { answers: { q: answer } } }) as never;
  const goal = said("Create test.txt on the Desktop with one line");

  it("reads the newest reply, steer or answer after the request", () => {
    const steer = said("Use the Documents folder instead.", { inputIntent: "steer" });
    expect(lastUserReply([goal, steer])).toBe("Use the Documents folder instead.");
    expect(lastUserReply([goal, said("yes, do both")])).toBe("yes, do both");
    const copy = said("Which one?\nBlue", { messageId: "async-answer:1" });
    expect(lastUserReply([goal, answered("Blue"), copy])).toBe("Blue");
  });

  it("stays out when the request is the last word, or an open question has no answer yet", () => {
    expect(lastUserReply([goal])).toBe(null);
    expect(lastUserReply([goal, { type: "user_input_request" } as never])).toBe(null);
    expect(lastUserReply([])).toBe(null);
  });

  it("gives the note of a wrong question, not Mocha's prompt", () => {
    expect(lastUserReply([goal, answered(wrongQuestionAnswer("It is for the crew."))])).toBe(
      "It is for the crew.",
    );
    expect(lastUserReply([goal, answered(wrongQuestionAnswer(""))])).toBe(
      "This is the wrong question.",
    );
  });
});

describe("resultLine", () => {
  it("opens with the outcome of the final answer", () => {
    const answer = {
      type: "assistant_message",
      text: "**Done.** It is in Documents.\n\nAnything else?",
    };
    expect(resultLine([{ type: "user_message", text: "yes" }, answer])).toBe(
      "Done. It is in Documents.",
    );
  });

  it("claims nothing when the agent said nothing after the request", () => {
    const before = { type: "assistant_message", text: "I will install it first." };
    expect(resultLine([before, { type: "approval_request" }])).toBe(null);
  });
});

describe("wrongQuestionAnswer", () => {
  it("adds the note only when there is one", () => {
    expect(wrongQuestionAnswer("  ")).not.toContain("\n");
    expect(wrongQuestionAnswer(" It is for the crew. ")).toMatch(/\n\nIt is for the crew\.$/);
  });
});

describe("limitToggle", () => {
  const limit = {
    runId: "r1",
    resetAt: "2026-12-18T12:00:00.000Z",
    stoppedAt: "2026-12-18T10:00:00.000Z",
    recovery: null,
    requestPending: false,
  };
  const before = Date.parse("2026-12-18T11:00:00.000Z");

  it("offers auto-resume only for a future reset on an open, idle thread", () => {
    expect(limitToggle(limit, false, before)).toEqual({ scheduled: false, resetPassed: false });
    expect(limitToggle(limit, true, before)).toBe(null);
    expect(limitToggle({ ...limit, requestPending: true }, false, before)).toBe(null);
    expect(limitToggle({ ...limit, resetAt: null }, false, before)).toBe(null);
    expect(limitToggle({ ...limit, resetAt: limit.stoppedAt }, false, before)).toBe(null);
    expect(limitToggle(null, false, before)).toBe(null);
  });

  it("reads scheduled only for this run and reset, and notices a passed reset", () => {
    const recovery = { runId: "r1", resetAt: limit.resetAt, autoResume: true };
    expect(limitToggle({ ...limit, recovery }, false, before)?.scheduled).toBe(true);
    expect(
      limitToggle({ ...limit, recovery: { ...recovery, runId: "r0" } }, false, before)?.scheduled,
    ).toBe(false);
    expect(limitToggle(limit, false, Date.parse(limit.resetAt))?.resetPassed).toBe(true);
  });
});

describe("approvalFileChanges", () => {
  it("returns the file changes that share the approval's provider reference", () => {
    const ref = { provider: "codex", id: "item-1" };
    const items = [
      { id: "a", type: "file_change", nativeItemRef: ref },
      { id: "b", type: "file_change", nativeItemRef: { provider: "codex", id: "item-2" } },
      { id: "c", type: "approval_request", requestId: "req", nativeItemRef: ref },
    ];
    expect(approvalFileChanges(items, "req").map((item) => item.id)).toEqual(["a"]);
    expect(approvalFileChanges(items, "other")).toEqual([]);
    expect(
      approvalFileChanges([{ id: "c", type: "approval_request", requestId: "req" }], "req"),
    ).toEqual([]);
  });
});
