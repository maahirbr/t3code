import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { useAllEnvironmentShellsBootstrapped, useProjects } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import {
  tallyChild,
  toMochaHomeThread,
  type ChildTally,
  type MochaHomeThread,
} from "./mochaHome.logic";
import { useThreadMutes } from "./threadMute";

/** Every listed thread as Home reads it. Quiet shells, so streaming ticks do not re-render Home. */
export function useMochaHomeThreads(): ReadonlyArray<MochaHomeThread> {
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const projects = useProjects();
  const mutes = useThreadMutes();
  const projectsByKey = new Map(
    projects.map((project) => [
      scopedProjectKey({ environmentId: project.environmentId, projectId: project.id }),
      project,
    ]),
  );
  const threads: MochaHomeThread[] = [];
  const children: ChildTally = new Map();
  for (const shell of shells) {
    const project = projectsByKey.get(
      scopedProjectKey({ environmentId: shell.environmentId, projectId: shell.projectId }),
    );
    const thread = toMochaHomeThread(
      shell,
      project?.title ?? null,
      mutes[scopedThreadKey({ environmentId: shell.environmentId, threadId: shell.id })]?.level ??
        null,
      project?.workspaceRoot ?? null,
    );
    if (thread !== null) threads.push(thread);
    else tallyChild(children, shell, resolveThreadListRowStatus(shell));
  }
  if (children.size === 0) return threads;
  return threads.map((thread) => {
    const counts = children.get(thread.key);
    return counts === undefined
      ? thread
      : { ...thread, runningChildren: counts.running, askingChildren: counts.asking };
  });
}

/** False while Home has no answer from a server yet, so an empty list proves nothing. */
export function useMochaConnected(): boolean {
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  return useAtomValue(liveShellEnvironmentIdsAtom).size > 0 && bootstrapped;
}

/** Raises a popped-out window when the thread has one, otherwise opens it in the main view. */
export function useOpenMochaThread() {
  const navigate = useNavigate();
  return (ref: ScopedThreadRef) => {
    if (revealThreadPopout(ref)) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ref.environmentId, threadId: ref.threadId },
    });
  };
}
