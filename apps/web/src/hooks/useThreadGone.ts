import { useAtomValue } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useQuietThreadShell } from "../state/entities";
import { useEnvironmentShellStatus } from "../state/shell";
import { environmentThreadShells, useEnvironmentThread } from "../state/threads";
import { isThreadRouteSnapshotAuthoritative, resolveThreadRouteRenderState } from "../threadRoutes";

/**
 * Why a thread shown outside its route should leave the screen, as its route would leave it:
 * `hidden` by a tag filter, or `missing` once deleted or archived. Never missing while its
 * environment's thread list may be out of date.
 */
export function useThreadGone(
  threadRef: ScopedThreadRef,
  draftExists = false,
): "hidden" | "missing" | null {
  const shell = useQuietThreadShell(threadRef);
  const shellStatus = useEnvironmentShellStatus(threadRef.environmentId);
  // An archived or deleted thread leaves the shell, so its own detail says which it was.
  const unlisted = shell === null && !draftExists;
  const unlistedDetail = useEnvironmentThread(
    unlisted ? threadRef.environmentId : null,
    unlisted ? threadRef.threadId : null,
  );
  const hidden = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom).has(
    threadKey(threadRef),
  );
  if (hidden) return "hidden";
  return resolveThreadRouteRenderState({
    bootstrapComplete: isThreadRouteSnapshotAuthoritative(shellStatus),
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: unlistedDetail,
    draftThreadExists: draftExists,
  }) === "missing"
    ? "missing"
    : null;
}
