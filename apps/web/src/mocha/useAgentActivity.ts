import { useAtomValue } from "@effect/atom-react";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentId, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../connection/catalog";
import { useNowMinute } from "../hooks/useNowMinute";
import { olderSettledThreads } from "../state/threads";
import {
  agentThreadOfHome,
  agentThreadOfShell,
  deriveAgentActivity,
  localDay,
  type AgentActivity,
  type AgentThread,
} from "./agentHeatmap.logic";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

// 25 threads a page, so at most the 1,000 newest older threads of each environment.
const MAX_OLDER_PAGES = 40;

/**
 * Settled threads the shell leaves out: it keeps only the newest 25, a few days of a busy year.
 * They come through the Settled shelf's own page read, only while the heatmap shows, and stay for
 * a while after so reopening does not read them again. An environment appears once all its pages
 * are in, which keeps the squares from changing level page by page.
 */
export const olderSettledShellsAtom = Atom.make(
  (get): ReadonlyArray<{ environmentId: EnvironmentId; shell: OrchestrationV2ThreadShell }> =>
    [...enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))].flatMap(
      (environmentId) => {
        const pages = get(
          olderSettledThreads.pagesAtom({ environmentId, projectIds: null }, MAX_OLDER_PAGES),
        );
        if (pages.status === "pending") return [];
        return pages.reads.flatMap((page) =>
          page.threads.map((shell) => ({ environmentId, shell })),
        );
      },
    ),
).pipe(Atom.setIdleTTL(5 * 60_000), Atom.withLabel("mocha:older-settled-shells"));

const olderAgentThreadsAtom = Atom.make((get): ReadonlyArray<AgentThread> =>
  get(olderSettledShellsAtom).map(({ environmentId, shell }) =>
    agentThreadOfShell(environmentId, shell),
  ),
).pipe(Atom.withLabel("mocha:older-agent-threads"));

export function useAgentActivity(): { readonly today: string; readonly activity: AgentActivity } {
  const held = useMochaHomeThreads();
  const older = useAtomValue(olderAgentThreadsAtom);
  const today = localDay(Date.parse(`${useNowMinute()}:00Z`));
  return {
    today,
    activity: deriveAgentActivity([...held.map(agentThreadOfHome), ...older], today),
  };
}
