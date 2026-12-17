import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveBatchGroups, isBatchable } from "./mochaBatch.logic";

function approval(overrides: Partial<ThreadPendingApproval> = {}): ThreadPendingApproval {
  return {
    requestId: `req-${Math.random()}` as RuntimeRequestId,
    requestKind: "command",
    createdAt: "2026-12-18T10:00:00.000Z",
    detail: "vp test run",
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
    expect(isBatchable({ ...approval(), detail: undefined } as never)).toBe(false);
    expect(isBatchable(approval({ responseCapability: "not_resumable" }))).toBe(false);
    expect(isBatchable(approval({ fullAccessOverride: "ask_rule" }))).toBe(false);
    expect(isBatchable(approval({ appName: "GitHub" }))).toBe(false);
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

  it("treats the project root as its own folder and skips a lone match", () => {
    const groups = deriveBatchGroups([
      { thread: thread("a", "env:p", null), approvals: [approval()] },
      { thread: thread("b", "env:p", "/wt/a"), approvals: [approval()] },
    ]);
    expect(groups).toEqual([]);
  });
});
