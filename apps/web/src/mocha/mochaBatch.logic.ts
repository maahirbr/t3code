import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";

import { canApproveInPlace } from "./mochaHome.logic";

export interface BatchMember<Thread> {
  readonly thread: Thread;
  readonly approval: ThreadPendingApproval;
}

export interface BatchGroup<Thread> {
  readonly key: string;
  readonly command: string;
  readonly members: ReadonlyArray<BatchMember<Thread>>;
}

/** A plain command one yes can cover: no full-access override, hook run or app access rides along. */
export function isBatchable(approval: ThreadPendingApproval): boolean {
  return (
    approval.requestKind === "command" &&
    approval.detail !== undefined &&
    approval.detail !== "" &&
    canApproveInPlace(approval) &&
    approval.fullAccessOverride === undefined &&
    approval.pushHooks === undefined &&
    approval.appName === undefined
  );
}

/**
 * Threads asking to run the exact same command in the exact same folder, two or more to a group.
 * A thread with several approvals waiting is left out, as it is for approve-in-place.
 */
export function deriveBatchGroups<
  Thread extends { readonly projectKey: string; readonly worktreePath: string | null },
>(
  candidates: ReadonlyArray<{
    readonly thread: Thread;
    readonly approvals: ReadonlyArray<ThreadPendingApproval>;
  }>,
): ReadonlyArray<BatchGroup<Thread>> {
  const groups = new Map<string, Array<BatchMember<Thread>>>();
  for (const { thread, approvals } of candidates) {
    const approval = approvals[0];
    if (approvals.length !== 1 || approval === undefined || !isBatchable(approval)) continue;
    const key = JSON.stringify([thread.projectKey, thread.worktreePath, approval.detail]);
    groups.set(key, [...(groups.get(key) ?? []), { thread, approval }]);
  }
  return [...groups].flatMap(([key, members]) =>
    members.length < 2 ? [] : [{ key, command: members[0]!.approval.detail!, members }],
  );
}
