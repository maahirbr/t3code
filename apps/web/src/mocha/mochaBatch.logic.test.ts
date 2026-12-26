import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { deriveBatchGroups, isBatchable, runBatch } from "./mochaBatch.logic";

function approval(overrides: Partial<ThreadPendingApproval> = {}): ThreadPendingApproval {
  return {
    requestId: `req-${Math.random()}` as RuntimeRequestId,
    requestKind: "command",
    createdAt: "2026-12-18T10:00:00.000Z",
    detail: "vp test run",
    commandInput: "vp test run",
    responseCapability: "live",
    ...overrides,
  };
}

const thread = (key: string, projectKey = "env:p", worktreePath: string | null = "/wt/a") => ({
  key,
  projectKey,
  worktreePath,
});

describe("isBatchable", () => {
  it("takes only a plain live command with a plain approve and decline", () => {
    expect(isBatchable(approval())).toBe(true);
    expect(isBatchable(approval({ requestKind: "file-change" }))).toBe(false);
    expect(isBatchable(approval({ detail: "" }))).toBe(false);
    // Claude's Agent, Task and WebFetch asks are "command" approvals with no shell command item.
    expect(isBatchable({ ...approval(), commandInput: undefined } as never)).toBe(false);
    expect(isBatchable(approval({ commandInput: "" }))).toBe(false);
    expect(isBatchable(approval({ detail: "Run the tests", commandInput: "make deploy" }))).toBe(
      false,
    );
    expect(isBatchable(approval({ detail: "vp test run\ncwd /wt/a" }))).toBe(true);
    expect(isBatchable(approval({ detail: "vp test run && make deploy" }))).toBe(false);
    expect(isBatchable({ ...approval(), detail: undefined } as never)).toBe(false);
    expect(isBatchable(approval({ responseCapability: "not_resumable" }))).toBe(false);
    expect(isBatchable(approval({ fullAccessOverride: "ask_rule" }))).toBe(false);
    expect(isBatchable(approval({ appName: "GitHub" }))).toBe(false);
    const options = (warning?: string) =>
      [
        { id: "y", label: "Yes", decision: "accept", ...(warning ? { warning } : {}) },
        { id: "n", label: "No", decision: "decline" },
      ] as never;
    expect(isBatchable(approval({ options: options() }))).toBe(true);
    expect(isBatchable(approval({ options: options("Runs outside the sandbox") }))).toBe(false);
    expect(
      isBatchable(approval({ pushHooks: { branch: "main", files: [], commands: [] } as never })),
    ).toBe(false);
    expect(
      isBatchable(
        approval({ options: [{ id: "x", label: "Allow", decision: "accept" }] as never }),
      ),
    ).toBe(false);
  });
});

describe("deriveBatchGroups", () => {
  it("groups the exact same command in the same project and folder, two or more", () => {
    const groups = deriveBatchGroups([
      { thread: thread("a"), approvals: [approval()] },
      { thread: thread("b"), approvals: [approval()] },
      { thread: thread("c"), approvals: [approval({ detail: "vp test run " })] },
      { thread: thread("d", "env:p", "/wt/b"), approvals: [approval()] },
      { thread: thread("e", "env:q"), approvals: [approval()] },
      { thread: thread("f"), approvals: [approval(), approval()] },
      { thread: thread("g"), approvals: [approval({ fullAccessOverride: "provider_check" })] },
      { thread: thread("h"), approvals: [] },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.command).toBe("vp test run");
    expect(groups[0]!.members.map((member) => member.thread.key)).toEqual(["a", "b"]);
  });

  it("keeps apart the same shown text over different commands", () => {
    const shown = "vp test run\ncwd /wt/a";
    const groups = deriveBatchGroups([
      { thread: thread("a"), approvals: [approval({ detail: shown })] },
      { thread: thread("b"), approvals: [approval({ detail: shown, commandInput: shown })] },
    ]);
    expect(groups).toEqual([]);
  });

  it("treats the project root as its own folder and skips a lone match", () => {
    const groups = deriveBatchGroups([
      { thread: thread("a", "env:p", null), approvals: [approval()] },
      { thread: thread("b", "env:p", "/wt/a"), approvals: [approval()] },
    ]);
    expect(groups).toEqual([]);
  });
});

describe("runBatch", () => {
  const settle = () => {
    const log: Array<[number, string]> = [];
    return { log, onSettled: (index: number, result: string) => log.push([index, result]) };
  };

  it("sends in order and passes over members no longer waiting", async () => {
    const { log, onSettled } = settle();
    const sent: string[] = [];
    const run = await runBatch({
      members: ["a", "b", "c"],
      start: 0,
      stopped: () => false,
      pending: (member) => member !== "b",
      send: async (member) => {
        sent.push(member);
        return true;
      },
      onSettled,
    });
    expect(run).toEqual({ outcome: "done", sent: 2, skipped: [1] });
    expect(sent).toEqual(["a", "c"]);
    expect(log).toEqual([
      [0, "sent"],
      [1, "skipped"],
      [2, "sent"],
    ]);
  });

  it("stops before the next send once the dialog closes", async () => {
    let closed = false;
    const sent: string[] = [];
    const run = await runBatch({
      members: ["a", "b", "c"],
      start: 0,
      stopped: () => closed,
      pending: () => true,
      send: async (member) => {
        sent.push(member);
        closed = true;
        return true;
      },
      onSettled: () => {},
    });
    expect(run).toEqual({ outcome: "stopped", sent: 1, skipped: [] });
    expect(sent).toEqual(["a"]);
  });

  it("halts at the first failure and resumes from there", async () => {
    const first = await runBatch({
      members: ["a", "b", "c"],
      start: 0,
      stopped: () => false,
      pending: () => true,
      send: async (member) => member !== "b",
      onSettled: () => {},
    });
    expect(first).toEqual({ outcome: "failed", sent: 1, skipped: [], failedAt: 1 });
    const sent: string[] = [];
    const rest = await runBatch({
      members: ["a", "b", "c"],
      start: 1,
      stopped: () => false,
      // `b` was answered elsewhere in the meantime.
      pending: (member) => member !== "b",
      send: async (member) => {
        sent.push(member);
        return true;
      },
      onSettled: () => {},
    });
    expect(rest).toEqual({ outcome: "done", sent: 1, skipped: [1] });
    expect(sent).toEqual(["c"]);
  });
});
