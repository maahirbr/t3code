import { useAtomValue } from "@effect/atom-react";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../connection/catalog";
import { useNowMinute } from "../hooks/useNowMinute";
import { olderSettledThreads } from "../state/threads";
import {
  agentThreadOfHome,
  agentThreadOfShell,
  deriveAgentActivity,
  type AgentActivity,
  type AgentThread,
} from "./agentHeatmap.logic";
import { useMochaHomeThreads } from "./useMochaHomeThreads";
import { localDay } from "./localTime.logic";

// 25 threads a page, so at most the 1,000 newest older threads of each environment.
const MAX_OLDER_PAGES = 40;

const olderPages = (environmentId: EnvironmentId, pages: number) =>
  olderSettledThreads.pagesAtom({ environmentId, projectIds: null }, pages);

/**
 * Settled threads the shell leaves out (it keeps only the newest 25), read only while the heatmap
 * shows and kept a while so reopening does not read them again. An environment appears once its
 * pages are in, so squares do not change level page by page; a failed read keeps earlier pages.
 */
const olderAgentThreadsAtom = Atom.make((get): ReadonlyArray<AgentThread> =>
  [...enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))].flatMap((environmentId) => {
    const pages = get(olderPages(environmentId, MAX_OLDER_PAGES));
    if (pages.status === "pending") return [];
    return pages.reads.flatMap((page) =>
      page.threads.map((shell) => agentThreadOfShell(environmentId, shell)),
    );
  }),
).pipe(Atom.setIdleTTL(5 * 60_000), Atom.withLabel("mocha:older-agent-threads"));

export interface OlderReceiptThread extends AgentThread {
  readonly settledAt: number | null;
}

/**
 * The older settled threads a receipt for the week from `weekStart` needs, or null until every
 * environment has them: a partial list would show too few. Pages run newest settle first, so the
 * reads stop at the first page that reaches back past the week. They are the heatmap's page reads,
 * so either one reuses what the other has open.
 */
export const olderReceiptThreadsAtom = Atom.family((weekStart: number) =>
  Atom.make((get): ReadonlyArray<OlderReceiptThread> | null => {
    const threads: OlderReceiptThread[] = [];
    let known = true;
    for (const environmentId of enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))) {
      for (let count = 1; count <= MAX_OLDER_PAGES; count += 1) {
        const pages = get(olderPages(environmentId, count));
        if (pages.status !== "ready") {
          known = false;
          break;
        }
        const last = pages.reads.at(-1)?.threads.at(-1)?.settledAt;
        const reachesBack = last != null && DateTime.toEpochMillis(last) < weekStart;
        if (pages.frontier !== null && !reachesBack && count < MAX_OLDER_PAGES) continue;
        for (const page of pages.reads) {
          for (const shell of page.threads) {
            threads.push({
              ...agentThreadOfShell(environmentId, shell),
              settledAt: shell.settledAt === null ? null : DateTime.toEpochMillis(shell.settledAt),
            });
          }
        }
        break;
      }
    }
    return known ? threads : null;
  }).pipe(Atom.setIdleTTL(5 * 60_000), Atom.withLabel(`mocha:older-receipt-threads:${weekStart}`)),
);

export function useAgentActivity(): { readonly today: string; readonly activity: AgentActivity } {
  const held = useMochaHomeThreads();
  const older = useAtomValue(olderAgentThreadsAtom);
  const today = localDay(Date.parse(`${useNowMinute()}:00Z`));
  return {
    today,
    activity: deriveAgentActivity([...held.map(agentThreadOfHome), ...older], today),
  };
}
