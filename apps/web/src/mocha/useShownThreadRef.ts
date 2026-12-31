import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useComposerDraftStore } from "../composerDraftStore";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { useFloatedSurfaceIds } from "./floatingPaneStore";

/** The thread in the main view, or the one an open draft will become. */
export function useShownThreadRef(): ScopedThreadRef | null {
  const { shownTarget } = useShownThreadRouteTarget();
  const draft = useComposerDraftStore((store) =>
    shownTarget?.kind === "draft" ? store.getDraftSession(shownTarget.draftId) : null,
  );
  if (shownTarget?.kind === "server") return shownTarget.threadRef;
  return draft ? scopeThreadRef(draft.environmentId, draft.threadId) : null;
}

/** Only a thread's own chat shows its mini player, which a window can be open without. */
export function useMiniPlayerReachable(hostRef: ScopedThreadRef, surfaceId: string): boolean {
  const floating = useFloatedSurfaceIds(hostRef).includes(surfaceId);
  const shownRef = useShownThreadRef();
  return !floating || (shownRef !== null && scopedThreadKey(shownRef) === scopedThreadKey(hostRef));
}
