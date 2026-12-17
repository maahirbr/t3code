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

/**
 * A plain shell command one yes can cover: no full-access override, hook run, app access or warned
 * accept rides along. Claude also asks "command" approvals for Agent, Task or WebFetch, whose
 * detail is only a summary, so the shown text must start with the gated command item's input.
 */
export function isBatchable(approval: ThreadPendingApproval): boolean {
  const command = approval.commandInput;
  return (
    approval.requestKind === "command" &&
    command !== undefined &&
    command.trim() !== "" &&
    approval.detail !== undefined &&
    (approval.detail === command || approval.detail.startsWith(`${command}\n`)) &&
    canApproveInPlace(approval) &&
    approval.fullAccessOverride === undefined &&
    approval.pushHooks === undefined &&
    approval.appName === undefined &&
    !(approval.options ?? []).some((option) => option.decision === "accept" && option.warning)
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
    const key = JSON.stringify([
      thread.projectKey,
      thread.worktreePath,
      approval.detail,
      approval.commandInput,
    ]);
    groups.set(key, [...(groups.get(key) ?? []), { thread, approval }]);
  }
  return [...groups].flatMap(([key, members]) =>
    members.length < 2 ? [] : [{ key, command: members[0]!.approval.detail!, members }],
  );
}

export interface BatchRun {
  readonly outcome: "done" | "stopped" | "failed";
  /** Members approved by this run. */
  readonly sent: number;
  /** Members passed over because their request was no longer waiting. */
  readonly skipped: ReadonlyArray<number>;
  /** The member that failed, when `outcome` is `failed`. */
  readonly failedAt?: number;
}

/**
 * Sends one member at a time from `start`. Stops before the next send once `stopped()` reads true
 * (the dialog closed), passes over members no longer waiting, and halts at the first failure.
 */
export async function runBatch<Member>(input: {
  readonly members: ReadonlyArray<Member>;
  readonly start: number;
  readonly stopped: () => boolean;
  readonly pending: (member: Member) => boolean;
  readonly send: (member: Member) => Promise<boolean>;
  readonly onSettled: (index: number, result: "sent" | "skipped") => void;
}): Promise<BatchRun> {
  let sent = 0;
  const skipped: number[] = [];
  for (let index = input.start; index < input.members.length; index += 1) {
    if (input.stopped()) return { outcome: "stopped", sent, skipped };
    const member = input.members[index]!;
    if (!input.pending(member)) {
      skipped.push(index);
      input.onSettled(index, "skipped");
      continue;
    }
    if (!(await input.send(member))) return { outcome: "failed", sent, skipped, failedAt: index };
    sent += 1;
    input.onSettled(index, "sent");
  }
  return { outcome: "done", sent, skipped };
}
