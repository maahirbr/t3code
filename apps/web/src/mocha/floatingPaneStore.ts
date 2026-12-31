import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";

import {
  readRightPanelSheetLayout,
  useRightPanelSheetLayout,
} from "../hooks/useRightPanelSheetLayout";
import { createTabMergedStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import { isThreadPoppedOut, useThreadPopout } from "../threadPopoutStore";
import {
  type FloatingFrame,
  type FloatingPane,
  type FloatingTab,
  floatingTabKey,
  type FloatPlace,
  floatTab,
  keepFloatingTabs,
  moveFloatingTab,
  parseFloatingPanes,
  raisePane,
  saveFloatingPanes,
  selectedFloatingTabs,
  showFloatingTab,
} from "./floatingPane.logic";

/**
 * Mocha's floating windows, back to front. A window lists right panel tabs by thread and id; the
 * tabs themselves stay in `rightPanelStore`, whose panel leaves out the ones a window shows. So
 * terminals, reconciling and closing treat a floating tab like any other.
 */
export const useFloatingPaneStore = create<{ readonly panes: ReadonlyArray<FloatingPane> }>()(
  persist(() => ({ panes: [] as ReadonlyArray<FloatingPane> }), {
    name: "mocha:floating-panes:v2",
    // Like the panels' own tabs: another browser tab's windows survive this one's writes.
    storage: createTabMergedStorage(),
    partialize: ({ panes }) => saveFloatingPanes(panes),
    merge: (saved, current) => ({ ...current, panes: parseFloatingPanes(saved) }),
  }),
);

const readPanes = () => useFloatingPaneStore.getState().panes;

function setPanes(update: (panes: ReadonlyArray<FloatingPane>) => ReadonlyArray<FloatingPane>) {
  const panes = readPanes();
  const next = update(panes);
  if (next !== panes) useFloatingPaneStore.setState({ panes: next });
}

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

export const addFloatingTab = (tab: FloatingTab, place?: FloatPlace): void =>
  setPanes((panes) =>
    floatTab(panes, tab, { newId: randomUUID(), viewport: viewport(), ...place }),
  );

/** Whether the tab still floated, and so moved. */
export function moveFloatingPaneTab(tab: FloatingTab, place: FloatPlace): boolean {
  const before = readPanes();
  setPanes((panes) =>
    moveFloatingTab(panes, tab, { newId: randomUUID(), viewport: viewport(), ...place }),
  );
  return readPanes() !== before;
}

export const showFloatingPaneTab = (tab: FloatingTab): void =>
  setPanes((panes) => showFloatingTab(panes, tab));

export const keepFloatingPaneTabs = (keep: (tab: FloatingTab) => boolean): void =>
  setPanes((panes) => keepFloatingTabs(panes, keep));

export const removeFloatingTab = (tab: FloatingTab): void => {
  const key = floatingTabKey(tab);
  keepFloatingPaneTabs((entry) => floatingTabKey(entry) !== key);
};

const raiseFloatingPane = (paneId: string): void => setPanes((panes) => raisePane(panes, paneId));

export const placeFloatingPane = (paneId: string, frame: FloatingFrame): void =>
  setPanes((panes) => panes.map((pane) => (pane.id === paneId ? { ...pane, ...frame } : pane)));

export const minimizeFloatingPane = (paneId: string): void =>
  setPanes((panes) =>
    panes.map((pane) => (pane.id === paneId ? { ...pane, minimized: true } : pane)),
  );

const NO_IDS: ReadonlyArray<string> = [];

const surfaceIdsIn = (tabs: ReadonlyArray<FloatingTab>, threadKey: string) =>
  tabs.flatMap((tab) => (scopedThreadKey(tab.hostRef) === threadKey ? [tab.surfaceId] : []));

const allTabs = (panes: ReadonlyArray<FloatingPane>) => panes.flatMap((pane) => pane.tabs);

/** Whether a thread's tabs can float now: not in a narrow window, nor from a pop-out. */
export const canFloatTabs = (hostRef: ScopedThreadRef): boolean =>
  !readRightPanelSheetLayout(window) && !isThreadPoppedOut(hostRef);

/**
 * The tabs a thread's panel leaves to the windows. None where nothing floats: in a narrow window,
 * and for a thread in its own window. Their tabs show in the panel until there is room again.
 */
export function floatedSurfaceIds(hostRef: ScopedThreadRef): ReadonlyArray<string> {
  const ids = surfaceIdsIn(allTabs(readPanes()), scopedThreadKey(hostRef));
  return ids.length > 0 && canFloatTabs(hostRef) ? ids : NO_IDS;
}

function useSurfaceIds(
  hostRef: ScopedThreadRef | null,
  tabsOf: (panes: ReadonlyArray<FloatingPane>) => ReadonlyArray<FloatingTab>,
): ReadonlyArray<string> {
  const threadKey = hostRef === null ? null : scopedThreadKey(hostRef);
  const ids = useFloatingPaneStore(
    useShallow((state) =>
      threadKey === null ? NO_IDS : surfaceIdsIn(tabsOf(state.panes), threadKey),
    ),
  );
  const poppedOut = useThreadPopout(hostRef) !== undefined;
  return useRightPanelSheetLayout() || poppedOut ? NO_IDS : ids;
}

export const useFloatedSurfaceIds = (hostRef: ScopedThreadRef | null) =>
  useSurfaceIds(hostRef, allTabs);

/** The floated tabs on screen: the selected ones of windows that are not minimized. */
export const useShownFloatingSurfaceIds = (hostRef: ScopedThreadRef | null) =>
  useSurfaceIds(hostRef, selectedFloatingTabs);

export const isFloatingTabShown = (hostRef: ScopedThreadRef, surfaceId: string): boolean =>
  surfaceIdsIn(selectedFloatingTabs(readPanes()), scopedThreadKey(hostRef)).includes(surfaceId) &&
  canFloatTabs(hostRef);

/** Whether an open window shows the thread's chat, whichever thread's tab it is. */
export const isThreadInFloatingPane = (threadRef: ScopedThreadRef): boolean =>
  selectedFloatingTabs(readPanes()).some(
    ({ hostRef, surfaceId }) =>
      hostRef.environmentId === threadRef.environmentId &&
      surfaceId === `thread:${threadRef.threadId}` &&
      canFloatTabs(hostRef),
  );

export const isSurfaceFloating = (hostRef: ScopedThreadRef, surfaceId: string): boolean =>
  floatedSurfaceIds(hostRef).includes(surfaceId);

/** Fires on a window's element each time it moved or changed place in the stack. */
export const FLOATING_PANE_MOVED = "mocha:floating-pane-moved";

const POPUP = '[data-base-ui-portal], [role="menu"], [role="dialog"], [role="alertdialog"]';

/** The window an element is in. A desktop page is drawn outside it, over its slot. */
function paneIdOf(element: Element): string | null {
  const page = element.closest<HTMLElement>(
    "[data-preview-viewport], [data-browser-surface-overlay]",
  )?.dataset;
  const runtimeTabId = page?.previewViewport ?? page?.browserSurfaceOverlay;
  const inside =
    runtimeTabId === undefined
      ? element
      : document.querySelector(`[data-browser-surface-slot="${CSS.escape(runtimeTabId)}"]`);
  return inside?.closest<HTMLElement>("[data-floating-pane]")?.dataset.floatingPane ?? null;
}

let workingPaneId: string | null = null;

/** Follows which window the user works in. A popup belongs to the window that opened it. */
export function trackWorkingFloatingPane(): () => void {
  const onEvent = ({ target }: Event) => {
    if (!(target instanceof Element)) return;
    const paneId = paneIdOf(target);
    if (paneId === null && target.closest(POPUP)) return;
    workingPaneId = paneId;
    if (paneId !== null) raiseFloatingPane(paneId);
  };
  document.addEventListener("focusin", onEvent, true);
  document.addEventListener("pointerdown", onEvent, true);
  return () => {
    document.removeEventListener("focusin", onEvent, true);
    document.removeEventListener("pointerdown", onEvent, true);
    workingPaneId = null;
  };
}

/** The window the user is working in, or null for the app behind the windows. */
export function workingFloatingPane(): FloatingPane | null {
  if (workingPaneId === null || readRightPanelSheetLayout(window)) return null;
  return readPanes().find((pane) => pane.id === workingPaneId && !pane.minimized) ?? null;
}

/**
 * Whether `element` is where the user is working: in their window, or in the app behind them all.
 * A pop-out has no windows, and only hears its own keys.
 */
export function isInWorkingFloatingPane(element: Element | null): boolean {
  if (element && element.ownerDocument !== document) return true;
  return (element && paneIdOf(element)) === (workingFloatingPane()?.id ?? null);
}

/** The window that takes a tab `hostRef`'s panel opens: the one the user opened it from. */
export function floatingPaneTakingTabs(hostRef: ScopedThreadRef): string | undefined {
  if (isThreadPoppedOut(hostRef)) return undefined;
  const pane = workingFloatingPane();
  const active = pane?.tabs.find((tab) => floatingTabKey(tab) === pane.activeTab);
  return active && scopedThreadKey(active.hostRef) === scopedThreadKey(hostRef)
    ? pane?.id
    : undefined;
}
