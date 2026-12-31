import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { BrowserViewportResizeDirection } from "../browser/browserViewportLayout";

/** A right panel tab shown in a window. The tab itself stays in its thread's panel store. */
export interface FloatingTab {
  readonly hostRef: ScopedThreadRef;
  readonly surfaceId: string;
}

export interface FloatingFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FloatingPane extends FloatingFrame {
  readonly id: string;
  /** Never empty: a window closes with its last tab. */
  readonly tabs: ReadonlyArray<FloatingTab>;
  readonly activeTab: string;
  readonly minimized: boolean;
}

export type FloatingViewport = Pick<FloatingFrame, "width" | "height">;

export const MAX_FLOATING_PANES = 3;
const EDGE_GAP = 8;
/** Below the app's top bar, whose panel controls draw over the windows. */
const TOP_GAP = 60;
const CASCADE_STEP = 32;
const MIN_SIZE = { width: 320, height: 240 };
const PILL_SIZE = { width: 224, height: 28 };
const DEFAULT_SIZE = { width: 520, height: 460 };

export const floatingTabKey = ({ hostRef, surfaceId }: FloatingTab): string =>
  JSON.stringify([hostRef.environmentId, hostRef.threadId, surfaceId]);

const between = (value: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(max, value)));

/** The frame as the viewport can show it: whole, and never under its smallest size. */
export function clampFloatingFrame(
  frame: FloatingFrame,
  viewport: FloatingViewport,
): FloatingFrame {
  const width = between(frame.width, MIN_SIZE.width, viewport.width - EDGE_GAP * 2);
  const height = between(frame.height, MIN_SIZE.height, viewport.height - TOP_GAP - EDGE_GAP);
  return {
    x: between(frame.x, EDGE_GAP, viewport.width - width - EDGE_GAP),
    y: between(frame.y, TOP_GAP, viewport.height - height - EDGE_GAP),
    width,
    height,
  };
}

/** Where a minimized window's pill shows. It is small, so it reaches places its window cannot. */
export function clampFloatingPill(frame: FloatingFrame, viewport: FloatingViewport): FloatingFrame {
  return {
    ...frame,
    x: between(frame.x, EDGE_GAP, viewport.width - PILL_SIZE.width - EDGE_GAP),
    y: between(frame.y, TOP_GAP, viewport.height - PILL_SIZE.height - EDGE_GAP),
  };
}

/** Moves the dragged edges only; the opposite ones hold still at the smallest and largest size. */
export function resizeFloatingFrame(
  start: FloatingFrame,
  direction: BrowserViewportResizeDirection,
  delta: { readonly x: number; readonly y: number },
  viewport: FloatingViewport,
): FloatingFrame {
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  let { x, y, width, height } = start;
  if (direction.includes("east")) {
    width = between(width + delta.x, MIN_SIZE.width, viewport.width - EDGE_GAP - x);
  } else if (direction.includes("west")) {
    x = between(x + delta.x, EDGE_GAP, right - MIN_SIZE.width);
    width = right - x;
  }
  if (direction.includes("south")) {
    height = between(height + delta.y, MIN_SIZE.height, viewport.height - EDGE_GAP - y);
  } else if (direction.includes("north")) {
    y = between(y + delta.y, TOP_GAP, bottom - MIN_SIZE.height);
    height = bottom - y;
  }
  return { x, y, width, height };
}

function newPaneFrame(
  panes: ReadonlyArray<FloatingPane>,
  viewport: FloatingViewport,
): FloatingFrame {
  const front = panes.findLast((pane) => !pane.minimized);
  return clampFloatingFrame(
    front
      ? { ...DEFAULT_SIZE, x: front.x - CASCADE_STEP, y: front.y + CASCADE_STEP }
      : {
          ...DEFAULT_SIZE,
          x: viewport.width - DEFAULT_SIZE.width - CASCADE_STEP * 2,
          y: CASCADE_STEP * 3,
        },
    viewport,
  );
}

/** A window dropped at a point, with its first tab under the pointer. */
export const frameAtPoint = (
  { x, y }: Pick<FloatingFrame, "x" | "y">,
  viewport: FloatingViewport,
): FloatingFrame => clampFloatingFrame({ ...DEFAULT_SIZE, x: x - 24, y: y - 18 }, viewport);

/** The window a tab joins once every window is taken. */
export const frontPane = (panes: ReadonlyArray<FloatingPane>): FloatingPane | undefined =>
  panes.findLast((pane) => !pane.minimized) ?? panes.at(-1);

/** Brings a window to the front, restored if it was a pill. */
export function raisePane(
  panes: ReadonlyArray<FloatingPane>,
  paneId: string,
): ReadonlyArray<FloatingPane> {
  const pane = panes.find((entry) => entry.id === paneId);
  if (!pane || (panes.at(-1) === pane && !pane.minimized)) return panes;
  return [...panes.filter((entry) => entry !== pane), { ...pane, minimized: false }];
}

/** Selects a floating tab and raises its window. */
export function showFloatingTab(
  panes: ReadonlyArray<FloatingPane>,
  tab: FloatingTab,
): ReadonlyArray<FloatingPane> {
  const key = floatingTabKey(tab);
  const pane = panes.find((entry) => entry.tabs.some((other) => floatingTabKey(other) === key));
  if (!pane) return panes;
  return raisePane(
    pane.activeTab === key
      ? panes
      : panes.map((entry) => (entry === pane ? { ...pane, activeTab: key } : entry)),
    pane.id,
  );
}

/** Where a tab floats: in a window that is open, or in a new one at a point. */
export interface FloatPlace {
  readonly intoPaneId?: string;
  readonly at?: Pick<FloatingFrame, "x" | "y">;
}

interface FloatOptions extends FloatPlace {
  readonly newId: string;
  readonly viewport: FloatingViewport;
}

/**
 * Floats a tab: in `intoPaneId`, else in a window of its own, else with every window taken in the
 * front one.
 */
export function floatTab(
  panes: ReadonlyArray<FloatingPane>,
  tab: FloatingTab,
  options: FloatOptions,
): ReadonlyArray<FloatingPane> {
  const key = floatingTabKey(tab);
  if (panes.some((pane) => pane.tabs.some((other) => floatingTabKey(other) === key))) {
    return showFloatingTab(panes, tab);
  }
  const target =
    panes.find((pane) => pane.id === options.intoPaneId) ??
    (panes.length < MAX_FLOATING_PANES ? undefined : frontPane(panes));
  if (!target) {
    return [
      ...panes,
      {
        id: options.newId,
        tabs: [tab],
        activeTab: key,
        minimized: false,
        ...(options.at
          ? frameAtPoint(options.at, options.viewport)
          : newPaneFrame(panes, options.viewport)),
      },
    ];
  }
  return showFloatingTab(
    panes.map((pane) => (pane === target ? { ...pane, tabs: [...pane.tabs, tab] } : pane)),
    tab,
  );
}

/** Drops the tabs `keep` refuses. A window that loses its selected tab shows the next one. */
export function keepFloatingTabs(
  panes: ReadonlyArray<FloatingPane>,
  keep: (tab: FloatingTab) => boolean,
): ReadonlyArray<FloatingPane> {
  if (panes.every((pane) => pane.tabs.every(keep))) return panes;
  return panes.flatMap((pane) => {
    const tabs = pane.tabs.filter(keep);
    if (tabs.length === pane.tabs.length) return [pane];
    if (tabs.length === 0) return [];
    const keys = tabs.map(floatingTabKey);
    if (keys.includes(pane.activeTab)) return [{ ...pane, tabs }];
    const index = pane.tabs.findIndex((tab) => floatingTabKey(tab) === pane.activeTab);
    const before = pane.tabs.slice(0, Math.max(0, index)).filter(keep).length;
    return [{ ...pane, tabs, activeTab: keys[Math.min(before, keys.length - 1)]! }];
  });
}

/** Moves a floating tab to another window. Does nothing once the tab stopped floating. */
export function moveFloatingTab(
  panes: ReadonlyArray<FloatingPane>,
  tab: FloatingTab,
  options: FloatOptions,
): ReadonlyArray<FloatingPane> {
  const key = floatingTabKey(tab);
  const others = keepFloatingTabs(panes, (entry) => floatingTabKey(entry) !== key);
  return others === panes ? panes : floatTab(others, tab, options);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** The selected tab of each window that is not minimized. */
export const selectedFloatingTabs = (
  panes: ReadonlyArray<FloatingPane>,
): ReadonlyArray<FloatingTab> =>
  panes.flatMap((pane) =>
    pane.minimized ? [] : pane.tabs.filter((tab) => floatingTabKey(tab) === pane.activeTab),
  );

/** One entry a window, so browser tabs that share the save each write only their own changes. */
export const saveFloatingPanes = (panes: ReadonlyArray<FloatingPane>) => ({
  panes: Object.fromEntries(panes.map((pane) => [pane.id, pane])),
  order: { ids: panes.map((pane) => pane.id) },
});

/** Saved windows, without what a damaged save got wrong. Keeps the front ones over the limit. */
export function parseFloatingPanes(saved: unknown): ReadonlyArray<FloatingPane> {
  if (!isRecord(saved) || !isRecord(saved.panes)) return [];
  const ids = isRecord(saved.order) && Array.isArray(saved.order.ids) ? saved.order.ids : [];
  const seen = new Set<string>();
  return Object.entries(saved.panes)
    .toSorted(([left], [right]) => ids.indexOf(left) - ids.indexOf(right))
    .map(([, pane]) => pane)
    .flatMap((pane): FloatingPane[] => {
      if (!isRecord(pane) || typeof pane.id !== "string" || !Array.isArray(pane.tabs)) return [];
      const frame = [pane.x, pane.y, pane.width, pane.height];
      if (!frame.every((value) => typeof value === "number" && Number.isFinite(value))) return [];
      const tabs = pane.tabs.flatMap((tab): FloatingTab[] => {
        if (!isRecord(tab) || !isRecord(tab.hostRef) || typeof tab.surfaceId !== "string")
          return [];
        const { environmentId, threadId } = tab.hostRef;
        if (typeof environmentId !== "string" || typeof threadId !== "string") return [];
        const parsed = {
          hostRef: { environmentId, threadId } as ScopedThreadRef,
          surfaceId: tab.surfaceId,
        };
        const key = floatingTabKey(parsed);
        if (seen.has(key)) return [];
        seen.add(key);
        return [parsed];
      });
      const [first] = tabs;
      if (!first) return [];
      const activeTab = tabs.map(floatingTabKey).find((key) => key === pane.activeTab);
      const [x, y, width, height] = frame as [number, number, number, number];
      return [
        {
          id: pane.id,
          tabs,
          activeTab: activeTab ?? floatingTabKey(first),
          x,
          y,
          width,
          height,
          minimized: pane.minimized === true,
        },
      ];
    })
    .slice(-MAX_FLOATING_PANES);
}
