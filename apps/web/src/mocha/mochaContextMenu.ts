import { useThreadPopoutStore } from "../threadPopoutStore";
import { readMochaLook } from "./mochaLook";

/**
 * Whether the desktop app shows the page's own context menu in place of the system one. The page's
 * menu draws in the main window only, so a click in a pop-out keeps the system menu. `:hover` finds
 * a pop-out that a right-click reached without giving it focus.
 */
export function mochaDrawsContextMenu(): boolean {
  if (readMochaLook() !== "mocha") return false;
  const { popouts, workingKey } = useThreadPopoutStore.getState();
  return (
    workingKey === null &&
    !popouts.some((popout) => popout.window.document.querySelector(":hover") !== null)
  );
}
