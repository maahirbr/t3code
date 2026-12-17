import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { useProjects } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { toMochaHomeThread, type MochaHomeThread } from "./mochaHome.logic";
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
  }
  return threads;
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
