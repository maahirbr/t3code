import { sideThreadComposer, sideThreadKindOf } from "@t3tools/client-runtime/side-thread";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { canOpenThreadInPanel } from "../lib/sideChatPane";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { rightPanelHostRef, useRightPanelStore } from "../rightPanelStore";
import { readThreadShell } from "../state/entities";
import { isThreadPoppedOut } from "../threadPopoutStore";

/** Whether any thread can open next to `openRef`. One in its own window leaves only a placeholder. */
export function canHostBeside(openRef: ScopedThreadRef | null): openRef is ScopedThreadRef {
  return openRef !== null && !isThreadPoppedOut(rightPanelHostRef(openRef));
}

/** Whether `threadRef` can open next to `openRef`, the thread in the main view. */
export function canOpenSideBySide(
  threadRef: ScopedThreadRef,
  openRef: ScopedThreadRef | null,
): openRef is ScopedThreadRef {
  // A thread in its own window would leave only a placeholder here.
  return canOpenThreadInPanel(threadRef, openRef) && !isThreadPoppedOut(threadRef);
}

/** Opens `threadRef` as a tab of `openRef`'s right panel, with the cursor in its composer if it has one. */
export function openSideBySide(threadRef: ScopedThreadRef, openRef: ScopedThreadRef | null): void {
  if (!canOpenSideBySide(threadRef, openRef)) return;
  const panels = useRightPanelStore.getState();
  panels.openThread(openRef, threadRef.threadId);
  // A panel left maximized would hide the chat this one opens beside.
  panels.setMaximized(openRef, false);
  const kind = sideThreadKindOf(readThreadShell(threadRef)?.source);
  // An ordinary thread has no kind, and always a composer.
  requestWorkspaceFocus(
    kind === null || sideThreadComposer(kind) === "composer"
      ? {
          area: "panel",
          selector: `[data-side-chat-pane="${CSS.escape(threadRef.threadId)}"] [data-workspace-area="composer"] [contenteditable="true"]`,
        }
      : { area: "panel" },
  );
}
