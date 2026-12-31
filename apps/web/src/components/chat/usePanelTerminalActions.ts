import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useMessages } from "gt-react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { confirmTerminalClose } from "../../lib/terminalCloseConfirm";
import { focusActivePanelTerminal, focusTerminal } from "../../lib/terminalFocus";
// mocha-layer: floating-panes
import { floatingTabKey } from "../../mocha/floatingPane.logic";
import { isSurfaceFloating, workingFloatingPane } from "../../mocha/floatingPaneStore";
import {
  type RightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../../rightPanelStore";
import { readEnvironmentScope } from "../../state/session";
import { useTerminalUiStateStore } from "../../terminalUiStateStore";
import { MAX_TERMINALS_PER_GROUP } from "../../types";
import type { useThreadTerminalActions } from "../terminal/useThreadTerminalActions";

/** The terminals of one right panel tab, `surface`, in the panel or in a floating window. */
export function usePanelTerminalActions(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly surface: RightPanelSurface | null;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly terminalActions: ReturnType<typeof useThreadTerminalActions>;
}) {
  const { threadRef, surface, terminalLabelsById, terminalActions } = input;
  const m = useMessages();
  const view = useOwnerWindow();

  const launch = (place: (threadRef: ScopedThreadRef, terminalId: string) => void) => {
    if (!threadRef) return;
    const launched = terminalActions.launchTerminal({
      place: (terminalId) => place(threadRef, terminalId),
    });
    if (!launched) return;
    focusTerminal(threadRef, launched.terminalId);
    void launched.result;
  };
  const splitPanelTerminal = (direction: "horizontal" | "vertical") => {
    if (surface?.kind !== "terminal" || surface.terminalIds.length >= MAX_TERMINALS_PER_GROUP) {
      return;
    }
    launch((ref, terminalId) =>
      useRightPanelStore.getState().splitTerminal(ref, surface.id, terminalId, direction),
    );
  };
  const closePanelTerminal = (terminalId: string, target = threadRef) => {
    if (!target || !readEnvironmentScope(target.environmentId, AuthTerminalOperateScope)) return;
    const readTabs = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, target).surfaces;
    const closing = readTabs().find(
      (entry) => entry.kind === "terminal" && entry.terminalIds.includes(terminalId),
    );
    if (!closing) return;
    const floating = isSurfaceFloating(target, closing.id);
    terminalActions.closeTerminalSession(terminalId, target);
    useTerminalUiStateStore.getState().closeTerminal(target, terminalId);
    useRightPanelStore.getState().closeTerminal(target, closing.id, terminalId);
    if (!floating) {
      focusActivePanelTerminal(target);
      return;
    }
    const left = readTabs().find((entry) => entry.id === closing.id);
    // A shell can end in a window the user is not in, which must not take their focus.
    const working = workingFloatingPane()?.tabs.some(
      (tab) => floatingTabKey(tab) === floatingTabKey({ hostRef: target, surfaceId: closing.id }),
    );
    if (left?.kind === "terminal" && working) {
      focusTerminal(target, left.activeTerminalId);
    }
  };

  return {
    addTerminalSurfaceStable: useStableCallback(() =>
      launch((ref, terminalId) => useRightPanelStore.getState().openTerminal(ref, terminalId)),
    ),
    splitPanelTerminalStable: useStableCallback(() => splitPanelTerminal("horizontal")),
    splitPanelTerminalVerticalStable: useStableCallback(() => splitPanelTerminal("vertical")),
    activatePanelTerminalStable: useStableCallback((terminalId: string) => {
      if (!threadRef || surface?.kind !== "terminal") return;
      useRightPanelStore.getState().activateTerminal(threadRef, surface.id, terminalId);
      focusTerminal(threadRef, terminalId);
    }),
    closePanelTerminalStable: useStableCallback(closePanelTerminal),
    requestClosePanelTerminalStable: useStableCallback((terminalId: string) => {
      const canClose = () =>
        threadRef !== null &&
        readEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
      if (!canClose()) return;
      const label = terminalLabelsById.get(terminalId) ?? getTerminalLabel(terminalId, m);
      void confirmTerminalClose([label], view).then((confirmed) => {
        if (confirmed && canClose()) closePanelTerminal(terminalId);
      });
    }),
  };
}
