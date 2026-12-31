import { useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../components/chat/composerFocusRedirect";
import { registerCommands } from "../shortcuts/dispatcher";
import { isRightPanelShortcutBlockedByContextMenu } from "../shortcuts/rightPanelShortcuts";
import { workingFloatingPane } from "./floatingPaneStore";

const isWorkingIn = (paneId: string) => workingFloatingPane()?.id === paneId;

/** Whether keys are for this window: the user works in it, with no dialog or menu open. */
export const takesPaneKeys = (paneId: string): boolean =>
  isWorkingIn(paneId) &&
  !isCommandPaletteOpen() &&
  document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) === null;

/** Stops the chat behind the windows from running the key on its own panel. */
export const claimPaneKey = (event: KeyboardEvent): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/** Closes the window's selected tab with the shortcut that closes the panel's. */
export function usePaneCloseShortcut(paneId: string, onClose: () => void): void {
  const close = useEffectEvent(onClose);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the close shortcut, which a focused desktop page sends as a menu action
  useEffect(() => {
    const stopKeys = registerCommands(
      {
        "rightPanel.close": (event) => {
          if (isRightPanelShortcutBlockedByContextMenu("rightPanel.close")) return false;
          claimPaneKey(event);
          if (!event.repeat) close();
        },
      },
      { capture: true, when: () => takesPaneKeys(paneId) },
    );
    const stopMenu = window.desktopBridge?.onMenuAction((action) => {
      // After the chat heard it too: closing now would make this look like the chat's own key.
      if (action === "rightPanel.close" && isWorkingIn(paneId)) setTimeout(() => close());
    });
    return () => {
      stopKeys();
      stopMenu?.();
    };
  }, [paneId]);
}
