import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useState } from "react";

import { useChildThreadInputs } from "../state/entities";
import { environmentThreadDetails, environmentThreadShells } from "../state/threads";
import type { SidebarThreadSummary } from "../types";
import { useFinishedAsks } from "./finishedAsk";
import { useMochaBroadcast } from "./mochaBroadcast";
import { describeWaitingFor, readableRequestId, type WaitingFor } from "./waitingFor.logic";

const NO_PENDING_ATOM = Atom.make<PendingThreadRequests | null>(null);
const NO_THREAD_ATOM = Atom.make<SidebarThreadSummary | null>(null);
const GIVE_UP_MS = 20_000;

/**
 * The command, file or question a sidebar row waits on, or null. The thread list carries only the
 * request's id, so this opens the thread until the text is in and then lets go of it: every
 * subscriber counts as a viewer. `canLoad` is off for rows out of view, which keep a text they have.
 */
export function useWaitingFor(
  thread: SidebarThreadSummary,
  status: "approval" | "input" | "finished-question" | null,
  canLoad: boolean,
  cwd: string | null,
): WaitingFor | null {
  const isBroadcast = useMochaBroadcast();
  const kind = isBroadcast || status === "finished-question" ? null : status;
  const isOwn =
    kind === "approval"
      ? thread.hasPendingApprovals
      : thread.source.pendingRuntimeRequest?.kind === "user_input";
  const children = useChildThreadInputs(
    kind === null || isOwn || thread.pendingSubagentRequest == null
      ? null
      : scopeThreadRef(thread.environmentId, thread.id),
  );
  const child = children.find(
    (candidate) => candidate.hasPendingApprovals === (kind === "approval"),
  );
  // The child list keeps its old entries when only the request changes, so the id is read here.
  const liveChild = useAtomValue(
    child === undefined
      ? NO_THREAD_ATOM
      : environmentThreadShells.threadShellAtom(scopeThreadRef(child.environmentId, child.id)),
  );
  const asker = isOwn ? thread : liveChild;
  const requestId =
    kind === null || asker === null ? null : readableRequestId(asker.source.pendingRuntimeRequest);

  const [read, setRead] = useState<{ id: string; waitingFor: WaitingFor | null } | null>(null);
  const isRead = requestId !== null && read?.id === requestId;
  const isLoading = canLoad && requestId !== null && !isRead;
  const pending = useAtomValue(
    !isLoading || asker === null
      ? NO_PENDING_ATOM
      : environmentThreadDetails.pendingRequestsAtom(scopeThreadRef(asker.environmentId, asker.id)),
  );
  if (isLoading) {
    const waitingFor = describeWaitingFor(pending, requestId, asker?.worktreePath ?? cwd);
    if (waitingFor !== null) setRead({ id: requestId, waitingFor });
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer lets go of a thread whose request never shows up
  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setRead({ id: requestId, waitingFor: null }), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [isLoading, requestId]);

  const [finished] = useFinishedAsks(
    !isBroadcast && status === "finished-question" && thread.latestRun !== null
      ? [{ ref: scopeThreadRef(thread.environmentId, thread.id), runId: thread.latestRun.runId }]
      : [],
  );
  if (read !== null && isRead) return read.waitingFor;
  return finished?.question ? { text: finished.question, isCommand: false } : null;
}
