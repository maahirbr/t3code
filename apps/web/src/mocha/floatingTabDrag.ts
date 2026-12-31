import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { MessageResolver } from "../i18n/messages";
import {
  type FloatingFrame,
  type FloatingTab,
  frameAtPoint,
  frontPane,
  MAX_FLOATING_PANES,
} from "./floatingPane.logic";
import {
  dockFloatingPane,
  dockFloatingTab,
  floatPanelTab,
  moveTabToPane,
} from "./floatingPaneActions";
import { type DragPoint, type DragPress, followDrag } from "./floatingPaneGesture";
import { useFloatingPaneStore } from "./floatingPaneStore";

/** A closed panel takes a tab at the edge it opens from. */
const EDGE_ZONE = 48;
const TITLE_BAR_HEIGHT = 36;

/** Where a drop would land. `rect` is what the outline shows, or null with nothing on screen. */
type DropTarget =
  | { readonly kind: "dock"; readonly rect: FloatingFrame }
  | { readonly kind: "new"; readonly rect: FloatingFrame }
  | { readonly kind: "pane"; readonly rect: FloatingFrame | null; readonly paneId: string };

interface DropZone {
  readonly element: HTMLElement;
  readonly rect: FloatingFrame;
  /** The window or pill, or undefined for the panel. */
  readonly paneId: string | undefined;
}

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

const PANE = "[data-floating-pane], [data-floating-pill]";
const OPEN_PANEL = '[data-preview-panel-mode="inline"]:not([data-workspace-unavailable])';

const paneIdOf = ({ dataset }: HTMLElement) => dataset.floatingPane ?? dataset.floatingPill;

function rectOf(element: Element): FloatingFrame {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

/** The windows and the panel at a point, topmost first. A desktop page is drawn outside its own. */
const zonesAt = ({ x, y }: DragPoint): ReadonlyArray<DropZone> =>
  document
    .elementsFromPoint(x, y)
    .flatMap((element) =>
      element instanceof HTMLElement && element.matches(`${PANE}, ${OPEN_PANEL}`)
        ? [{ element, rect: rectOf(element), paneId: paneIdOf(element) }]
        : [],
    );

/** The panel at a point, or the edge a closed one opens from. */
function dockAt({ x }: DragPoint, zone: DropZone | undefined): DropTarget | null {
  if (zone) return zone.paneId === undefined ? { kind: "dock", rect: zone.rect } : null;
  const { width, height } = viewport();
  return x < width - EDGE_ZONE
    ? null
    : { kind: "dock", rect: { x: width - EDGE_ZONE, y: 0, width: EDGE_ZONE, height } };
}

function frontPaneTarget(): DropTarget | null {
  const pane = frontPane(useFloatingPaneStore.getState().panes);
  if (!pane) return null;
  const element = [...document.querySelectorAll<HTMLElement>(PANE)].find(
    (entry) => paneIdOf(entry) === pane.id,
  );
  return { kind: "pane", paneId: pane.id, rect: element ? rectOf(element) : null };
}

/** `fromPaneId` is the window the tab leaves, or null for its panel. */
function tabTargetAt(
  point: DragPoint,
  fromPaneId: string | null,
  canDock: boolean,
): DropTarget | null {
  const [zone] = zonesAt(point);
  if (zone?.paneId !== undefined) {
    return zone.paneId === fromPaneId
      ? null
      : { kind: "pane", paneId: zone.paneId, rect: zone.rect };
  }
  const dock = canDock ? dockAt(point, zone) : null;
  if (dock || zone) return dock;
  if (useFloatingPaneStore.getState().panes.length < MAX_FLOATING_PANES) {
    return { kind: "new", rect: frameAtPoint(point, viewport()) };
  }
  // With every window taken a tab joins the front one, which is where a window's own tab already is.
  return fromPaneId === null ? frontPaneTarget() : null;
}

const div = (className: string) => {
  const element = document.createElement("div");
  element.className = className;
  return element;
};

const moveTo = (element: HTMLElement, { x, y }: DragPoint) => {
  element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
};

/** Everything a drag draws, outside React so that a move renders nothing else. */
function openDragLayer() {
  const layer = div(
    "pointer-events-none fixed inset-0 z-60 overflow-hidden [-webkit-app-region:no-drag]",
  );
  layer.ariaHidden = "true";
  layer.dataset.floatingDragLayer = "";
  const outline = div(
    "absolute top-0 left-0 rounded-lg border border-foreground/30 bg-foreground/10",
  );
  outline.hidden = true;
  outline.dataset.floatingDropOutline = "";
  layer.append(outline);
  document.body.append(layer);
  return {
    layer,
    outlineTarget: (target: DropTarget | null) => {
      const rect = target?.rect;
      outline.hidden = !rect;
      if (!rect) return;
      moveTo(outline, rect);
      outline.style.width = `${rect.width}px`;
      outline.style.height = `${rect.height}px`;
    },
  };
}

/**
 * The thread in the main view, the only one whose panel can take a tab back. Read as the drag goes
 * on, since a shortcut can switch threads under it.
 */
type ReadShownRef = () => ScopedThreadRef | null;

const isShown = (hostRef: ScopedThreadRef, shownRef: ScopedThreadRef | null) =>
  shownRef !== null && scopedThreadKey(shownRef) === scopedThreadKey(hostRef);

/** Drags one tab as a copy of `source`, out of its panel or out of a window that keeps others. */
export function startTabDrag(
  press: DragPress,
  drag: {
    readonly tab: FloatingTab;
    readonly source: HTMLElement;
    /** The window the tab is in, or null for its panel. */
    readonly from: { readonly paneId: string; readonly readShownRef: ReadShownRef } | null;
    readonly messages: MessageResolver;
    readonly threshold?: number;
  },
): void {
  const { tab, from, messages } = drag;
  const readShownRef = () => from?.readShownRef() ?? null;
  const targetAt = (point: DragPoint) =>
    tabTargetAt(point, from?.paneId ?? null, isShown(tab.hostRef, readShownRef()));
  const ghost = div(
    "absolute top-0 left-0 rounded-md bg-popover text-popover-foreground shadow-lg ring-1 ring-border",
  );
  let layer: ReturnType<typeof openDragLayer> | null = null;
  followDrag(press, {
    ...(drag.threshold === undefined ? {} : { threshold: drag.threshold }),
    onStart: () => {
      layer = openDragLayer();
      const copy = drag.source.cloneNode(true) as HTMLElement;
      copy.removeAttribute("style");
      copy.inert = true;
      ghost.append(copy);
      layer.layer.append(ghost);
      moveTo(ghost, { x: press.clientX - 12, y: press.clientY - 12 });
      // Over the desktop pages, which would take the pointer, and with it the drag.
      layer.layer.classList.remove("pointer-events-none");
      layer.layer.classList.add("cursor-grabbing");
      layer.layer.setPointerCapture(press.pointerId);
    },
    onMove: (point) => {
      moveTo(ghost, { x: point.x - 12, y: point.y - 12 });
      layer?.outlineTarget(targetAt(point));
    },
    onEnd: (point, how) => {
      const target = how === "dropped" ? targetAt(point) : null;
      layer?.layer.remove();
      if (target === null) return;
      if (target.kind === "dock") {
        dockFloatingTab(tab, readShownRef(), messages);
        return;
      }
      const place = target.kind === "pane" ? { intoPaneId: target.paneId } : { at: point };
      if (from === null) floatPanelTab(tab.hostRef, tab.surfaceId, messages, place);
      else moveTabToPane(tab, messages, place);
    },
  });
}

/**
 * Where a window dragged by its title bar can go besides the place it is moved to: the panel of the
 * thread all its tabs belong to, or, held by its only tab, another window's title bar.
 */
export function trackPaneDrop(
  press: DragPress,
  paneId: string,
  readShownRef: ReadShownRef,
  heldByTab: boolean,
) {
  const start = { x: press.clientX, y: press.clientY };
  const startZones = zonesAt(start);
  // Windows open over the panel, where most moves only shift them. Those dock on its tabs alone.
  const startedOverPanel =
    dockAt(
      start,
      startZones.find((zone) => zone.paneId === undefined),
    ) !== null;
  // Cascaded windows are less than a title bar apart, where a small move would merge them. The ones
  // under the press take this window only once the pointer has left them.
  let notLeft = startZones.map((zone) => zone.paneId);
  let layer: ReturnType<typeof openDragLayer> | null = null;

  // Tabs can open and close in the window while it is dragged.
  const readTabs = () =>
    useFloatingPaneStore.getState().panes.find((pane) => pane.id === paneId)?.tabs ?? [];

  const targetAt = (point: DragPoint): DropTarget | null => {
    const tabs = readTabs();
    const shownRef = readShownRef();
    const canDock = tabs.length > 0 && tabs.every((tab) => isShown(tab.hostRef, shownRef));
    const canJoin = heldByTab && tabs.length === 1;
    if (!canDock && !canJoin) return null;
    const zones = zonesAt(point);
    notLeft = notLeft.filter((id) => zones.some((zone) => zone.paneId === id));
    const zone = zones.find((entry) => entry.paneId !== paneId);
    if (zone?.paneId !== undefined) {
      return canJoin && !notLeft.includes(zone.paneId) && point.y <= zone.rect.y + TITLE_BAR_HEIGHT
        ? { kind: "pane", paneId: zone.paneId, rect: zone.rect }
        : null;
    }
    const dock = canDock ? dockAt(point, zone) : null;
    if (!dock || !startedOverPanel) return dock;
    const strip = zone?.element.querySelector("[data-right-panel-tabbar]");
    return strip && point.y <= strip.getBoundingClientRect().bottom ? dock : null;
  };
  const close = () => layer?.layer.remove();

  return {
    close,
    show: (point: DragPoint) => {
      const target = targetAt(point);
      if (target) layer ??= openDragLayer();
      layer?.outlineTarget(target);
    },
    /** Whether the drop took the window's tabs. */
    drop: (point: DragPoint, messages: MessageResolver): boolean => {
      const target = targetAt(point);
      close();
      if (!target) return false;
      if (target.kind === "pane") {
        const [tab] = readTabs();
        return tab !== undefined && moveTabToPane(tab, messages, { intoPaneId: target.paneId });
      }
      return dockFloatingPane(paneId, readShownRef(), messages);
    },
  };
}
