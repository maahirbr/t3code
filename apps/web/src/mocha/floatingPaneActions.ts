import { sideThreadComposer, sideThreadKindOf } from "@t3tools/client-runtime/side-thread";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-react";

import { shouldRenderPreviewMiniPlayer } from "../components/ChatView.logic";
import type { MessageResolver } from "../i18n/messages";
import { announce } from "../lib/announce";
import { focusTerminal } from "../lib/terminalFocus";
import { requestWorkspaceContentFocus, requestWorkspaceFocus } from "../lib/workspaceFocus";
import {
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "../previewMiniPlayerStore";
import {
  canFloatSurface,
  type RightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import { readThreadShell } from "../state/entities";
import { type FloatingTab, floatingTabKey, type FloatPlace } from "./floatingPane.logic";
import {
  floatedSurfaceIds,
  minimizeFloatingPane,
  moveFloatingPaneTab,
  removeFloatingTab,
  showFloatingPaneTab,
  useFloatingPaneStore,
} from "./floatingPaneStore";

export const floatingPaneArea = (paneId: string) => `floating-pane:${paneId}`;

const readFloatingSurface = ({ hostRef, surfaceId }: FloatingTab): RightPanelSurface | undefined =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, hostRef).surfaces.find(
    (surface) => surface.id === surfaceId,
  );

/** Selects a floating tab, brings its window to the front and puts the cursor in it. */
export function focusFloatingTab(tab: FloatingTab): void {
  showFloatingPaneTab(tab);
  const key = floatingTabKey(tab);
  const pane = useFloatingPaneStore.getState().panes.find((entry) => entry.activeTab === key);
  const surface = readFloatingSurface(tab);
  if (!pane || !surface) return;
  const area = floatingPaneArea(pane.id);
  if (surface.kind === "terminal") {
    focusTerminal(tab.hostRef, surface.activeTerminalId);
    return;
  }
  if (surface.kind === "thread") {
    const threadRef = scopeThreadRef(tab.hostRef.environmentId, surface.threadId);
    const kind = sideThreadKindOf(readThreadShell(threadRef)?.source);
    // An ordinary thread has no kind, and always a composer.
    if (kind === null || sideThreadComposer(kind) === "composer") {
      requestWorkspaceFocus({
        area,
        selector: `[data-side-chat-pane="${CSS.escape(surface.threadId)}"] [data-workspace-area="composer"] [contenteditable="true"]`,
      });
      return;
    }
  }
  requestWorkspaceFocus({ area });
}

const announceTabMove = (message: string) => announce(message, "floating-tab");

const announceFloated = (messages: MessageResolver) =>
  announceTabMove(messages(msg("Tab moved to a floating window")));

/** Moves a right panel tab into a floating window. */
export function floatPanelTab(
  hostRef: ScopedThreadRef,
  surfaceId: string,
  messages: MessageResolver,
  place?: FloatPlace,
): void {
  const alreadyFloats = floatedSurfaceIds(hostRef).includes(surfaceId);
  useRightPanelStore.getState().floatSurface(hostRef, surfaceId, place);
  if (!floatedSurfaceIds(hostRef).includes(surfaceId)) return;
  const tab = { hostRef, surfaceId };
  const miniPlayers = usePreviewMiniPlayerStore.getState();
  const miniPlayer = selectThreadPreviewMiniPlayer(miniPlayers.byThreadKey, hostRef);
  // One page or device cannot show in two places.
  if (
    miniPlayer &&
    !shouldRenderPreviewMiniPlayer(miniPlayer.source, readFloatingSurface(tab) ?? null)
  ) {
    miniPlayers.close(hostRef);
  }
  focusFloatingTab(tab);
  if (!alreadyFloats) announceFloated(messages);
}

/** Moves a floating tab to another window, or to one of its own. False once it stopped floating. */
export function moveTabToPane(
  tab: FloatingTab,
  messages: MessageResolver,
  place: FloatPlace,
): boolean {
  if (!moveFloatingPaneTab(tab, place)) return false;
  focusFloatingTab(tab);
  announceFloated(messages);
  return true;
}

/** The tab "Float the active panel tab" moves, or null when `hostRef`'s panel shows none. */
export function floatablePanelTab(hostRef: ScopedThreadRef | null): FloatingTab | null {
  if (hostRef === null) return null;
  const { isOpen, activeSurfaceId } = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    hostRef,
  );
  return isOpen && activeSurfaceId !== null && canFloatSurface(activeSurfaceId)
    ? { hostRef, surfaceId: activeSurfaceId }
    : null;
}

/** Puts a floating tab back in its panel. `shownRef` is the thread in the main view. */
export function dockFloatingTab(
  tab: FloatingTab,
  shownRef: ScopedThreadRef | null,
  messages: MessageResolver,
): void {
  if (!floatedSurfaceIds(tab.hostRef).includes(tab.surfaceId)) return;
  const surface = readFloatingSurface(tab);
  useRightPanelStore.getState().dockSurface(tab.hostRef, tab.surfaceId);
  if (shownRef === null || scopedThreadKey(shownRef) !== scopedThreadKey(tab.hostRef)) {
    // A notice says where the tab went.
    requestWorkspaceContentFocus();
    return;
  }
  if (surface?.kind === "terminal") focusTerminal(tab.hostRef, surface.activeTerminalId);
  else requestWorkspaceFocus({ area: "panel" });
  announceTabMove(messages(msg("Tab moved back to the panel")));
}

/** Puts all of a window's tabs back in their panel. False once the window closed. */
export function dockFloatingPane(
  paneId: string,
  shownRef: ScopedThreadRef | null,
  messages: MessageResolver,
): boolean {
  const pane = useFloatingPaneStore.getState().panes.find((entry) => entry.id === paneId);
  const active = pane?.tabs.find((tab) => floatingTabKey(tab) === pane.activeTab);
  if (!pane || !active) return false;
  for (const tab of pane.tabs) {
    if (tab !== active) useRightPanelStore.getState().dockSurface(tab.hostRef, tab.surfaceId);
  }
  dockFloatingTab(active, shownRef, messages);
  return true;
}

export function minimizePane(paneId: string): void {
  minimizeFloatingPane(paneId);
  requestWorkspaceContentFocus();
}

/**
 * Takes a tab off the screen for the mini player that now shows its page or device: out of its
 * window, or by closing the panel it is in.
 */
export function yieldToMiniPlayer(hostRef: ScopedThreadRef, surfaceId: string): void {
  if (floatedSurfaceIds(hostRef).includes(surfaceId)) removeFloatingTab({ hostRef, surfaceId });
  else useRightPanelStore.getState().close(hostRef);
}
