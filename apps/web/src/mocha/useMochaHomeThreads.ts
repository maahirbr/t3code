import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../connection/catalog";
import { useProjects } from "../state/entities";
import { allEnvironmentShellsBootstrappedAtom, environmentShell } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { useFinishedAsks, type FinishedRun } from "./finishedAsk";
import { parseIsoMs } from "./localTime.logic";
import {
  isUnseenFinish,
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
  const finished: { thread: MochaHomeThread; run: FinishedRun }[] = [];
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
    if (thread === null) {
      tallyChild(children, shell, resolveThreadListRowStatus(shell));
      continue;
    }
    threads.push(thread);
    if (shell.latestRun !== null && isUnseenFinish(thread)) {
      const ref = { environmentId: shell.environmentId, threadId: shell.id };
      finished.push({ thread, run: { ref, runId: shell.latestRun.runId } });
    }
  }
  // Newest first, because only the first ones are read.
  finished.sort(
    (a, b) =>
      (parseIsoMs(b.thread.runCompletedAt) ?? 0) - (parseIsoMs(a.thread.runCompletedAt) ?? 0),
  );
  const found = useFinishedAsks(finished.map(({ run }) => run));
  const asks = new Map(finished.map(({ thread }, index) => [thread.key, found[index] ?? null]));
  return threads.map((thread) => {
    const counts = children.get(thread.key);
    const ask = asks.get(thread.key) ?? null;
    if (counts === undefined && ask === null) return thread;
    return {
      ...thread,
      runningChildren: counts?.running ?? 0,
      askingChildren: counts?.asking ?? 0,
      ask,
      // It has waited since its turn ended, whatever touched the thread later.
      waitingSince:
        ask === null ? thread.waitingSince : (thread.runCompletedAt ?? thread.waitingSince),
    };
  });
}

// A snapshot outlives a reconnect, so this does not flip back on a dropped socket.
const homeConnectedAtom = Atom.make((get) => {
  if (!get(allEnvironmentShellsBootstrappedAtom)) return false;
  const ids = [...enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))];
  return ids.length === 0 || ids.some((id) => get(environmentShell.hasSnapshotAtom(id)));
}).pipe(Atom.withLabel("web-mocha-home-connected"));

/** False while no server has sent its threads yet, so an empty list proves nothing. */
export function useMochaConnected(): boolean {
  return useAtomValue(homeConnectedAtom);
}

/**
 * Raises a popped-out window when the thread has one, otherwise opens it in the main view. Returns
 * whether the main view took it.
 */
export function useOpenMochaThread() {
  const navigate = useNavigate();
  return (ref: ScopedThreadRef): boolean => {
    if (revealThreadPopout(ref)) return false;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ref.environmentId, threadId: ref.threadId },
    });
    return true;
  };
}
