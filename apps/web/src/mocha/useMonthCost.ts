import { useAtomValue } from "@effect/atom-react";
import { usageSummaryInput } from "@t3tools/client-runtime/state/usage";
import { AuthDiagnosticsReadScope } from "@t3tools/contracts/auth";
import { USAGE_CONTRACT_VERSION, type UsageSummaryInput } from "@t3tools/contracts/usage";
import { makeWindow } from "@t3tools/shared/usageFormat";
import {
  mergeUsage,
  type EnvironmentUsage,
  type ProjectFolderCost,
} from "@t3tools/shared/usageMerge";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { environmentPresentations } from "../state/presentation";
import { serverEnvironment } from "../state/server";
import { environmentSession, sessionHasScope } from "../state/session";

// Home opens far more often than the Usage page, so it settles for an hour-old transcript scan.
const MAX_STALE_MS = 60 * 60_000;

export interface WindowCost {
  readonly costUsd: number;
  /** Empty unless the window was read split by project and a server named a folder. */
  readonly projectFolders: readonly ProjectFolderCost[];
}

const windowCostAtom = Atom.family((windowKey: string) =>
  Atom.make((get): WindowCost | null => {
    const window = JSON.parse(windowKey) as UsageSummaryInput;
    const answered: EnvironmentUsage[] = [];
    for (const [environmentId, presentation] of get(environmentPresentations.presentationsAtom)) {
      if (presentation.connection.phase !== "connected") continue;
      const session = get(environmentSession.sessionStateAtom(environmentId));
      if (!sessionHasScope(session, AuthDiagnosticsReadScope)) continue;
      const modelFilter = get(serverEnvironment.usageModelFilterAtom(environmentId));
      const result = get(
        serverEnvironment.usageSummary({
          environmentId,
          input: usageSummaryInput({ ...window, maxStaleMs: MAX_STALE_MS }, modelFilter),
        }),
      );
      const summary = AsyncResult.getOrElse(result, () => null);
      if (summary === null) continue;
      answered.push({ environmentId, label: presentation.entry.target.label, summary });
    }
    const { costUsd, projectFolders } = mergeUsage(answered, USAGE_CONTRACT_VERSION);
    return costUsd > 0 ? { costUsd, projectFolders } : null;
  }).pipe(Atom.withLabel(`mocha:window-cost:${windowKey}`)),
);

/**
 * This month's model usage in USD at API prices, as T3's Usage page estimates it, with the cost
 * of each folder agents ran in. Not a bill: a subscription costs the same whatever this says.
 * Null while unknown or when nothing was priced.
 */
export function useMonthCost(now: number): WindowCost | null {
  const date = new Date(now);
  const window = { ...makeWindow(date.getDate(), date), splitByProject: true };
  return useAtomValue(windowCostAtom(JSON.stringify(window)));
}

/** The same estimate for any day window, such as last week's Monday to Sunday. */
export function useWindowCost(window: UsageSummaryInput): number | null {
  return useAtomValue(windowCostAtom(JSON.stringify(window)))?.costUsd ?? null;
}
