import { useAtomValue } from "@effect/atom-react";
import { usageSummaryInput } from "@t3tools/client-runtime/state/usage";
import {
  AuthDiagnosticsReadScope,
  USAGE_CONTRACT_VERSION,
  type UsageSummaryInput,
} from "@t3tools/contracts";
import { makeWindow } from "@t3tools/shared/usageFormat";
import { mergeUsage, type EnvironmentUsage } from "@t3tools/shared/usageMerge";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentPresentations } from "../state/presentation";
import { serverEnvironment } from "../state/server";
import { environmentSession, sessionHasScope } from "../state/session";

// Home opens far more often than the Usage page, so it settles for an hour-old transcript scan.
const MAX_STALE_MS = 60 * 60_000;

const windowCostAtom = Atom.family((windowKey: string) =>
  Atom.make((get): number | null => {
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
    const cost = mergeUsage(answered, USAGE_CONTRACT_VERSION).costUsd;
    return cost > 0 ? cost : null;
  }).pipe(Atom.withLabel(`mocha:window-cost:${windowKey}`)),
);

/**
 * This month's model usage in USD at API prices, as T3's Usage page estimates it. Not a bill: a
 * subscription costs the same whatever this says. Null while unknown or when nothing was priced.
 */
export function useMonthCost(now: number): number | null {
  const date = new Date(now);
  return useWindowCost(makeWindow(date.getDate(), date));
}

/** The same estimate for any day window, such as last week's Monday to Sunday. */
export function useWindowCost(window: UsageSummaryInput): number | null {
  return useAtomValue(windowCostAtom(JSON.stringify(window)));
}
