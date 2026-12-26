import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { environmentPresentations } from "../state/presentation";
import {
  deriveResetReadouts,
  NEEDS_YOU_SORT_STORAGE_KEY,
  NEEDS_YOU_SORTS,
  quotaStatesKey,
  resolveSort,
  RETIRED_SORTS,
} from "./mochaHome.logic";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";

// The cost order needs only whether each quota lane is out, so Home skips every other provider push.
const quotaKeyAtom = Atom.family((now: number) =>
  Atom.make((get) =>
    quotaStatesKey(
      deriveResetReadouts(
        deriveQuotaMeterSnapshot(get(environmentPresentations.presentationsWithProvidersAtom), now)
          .lanes,
      ),
    ),
  ).pipe(Atom.setIdleTTL(0)),
);

const NeedsYouSortSchema = Schema.Literals([...NEEDS_YOU_SORTS, ...RETIRED_SORTS]);

/** What orders Needs you, so Home and the Next bar agree on which thread is first. */
export function useNeedsYouOrder(now: number) {
  const [storedSort, setSort] = useLocalStorage(
    NEEDS_YOU_SORT_STORAGE_KEY,
    "priority",
    NeedsYouSortSchema,
  );
  return { sort: resolveSort(storedSort), setSort, quotaKey: useAtomValue(quotaKeyAtom(now)) };
}
