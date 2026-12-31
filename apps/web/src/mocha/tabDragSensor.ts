import { PointerSensor, type PointerSensorOptions, type SensorProps } from "@dnd-kit/core";

import { canFloatSurface } from "../rightPanelStore";
import type { DragPress } from "./floatingPaneGesture";

/** How far past the strip a tab leaves it. Dragging one to the front overshoots sideways. */
const LEAVE_DOWN = 24;
const LEAVE_SIDE = 48;

export type TabDragOut = (tabId: string, press: DragPress, tab: HTMLElement) => void;

interface TabDragSensorOptions extends PointerSensorOptions {
  /** Takes over a drag that leaves the tab strip. Without it, tabs only reorder. */
  readonly onDragOut?: TabDragOut | undefined;
}

/** Reorders tabs inside their strip, and hands a tab dragged out of it to `onDragOut`. */
export class TabDragSensor extends PointerSensor {
  constructor(props: SensorProps<TabDragSensorOptions>) {
    const tab = props.activeNode.node.current;
    const strip = tab?.closest("[data-right-panel-tabbar]")?.getBoundingClientRect();
    const onDragOut = canFloatSurface(String(props.active)) ? props.options.onDragOut : undefined;
    const view = tab?.ownerDocument.defaultView ?? window;
    let cancel = () => {};
    // The page's own Escape stops a running turn.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    const releaseEscape = () => view.removeEventListener("keydown", onKeyDown, true);
    super({
      ...props,
      onStart: (point) => {
        view.addEventListener("keydown", onKeyDown, true);
        props.onStart(point);
      },
      onMove: (point) => {
        const inside =
          !strip ||
          (point.y <= strip.bottom + LEAVE_DOWN &&
            point.x >= strip.left - LEAVE_SIDE &&
            point.x <= strip.right + LEAVE_SIDE);
        if (inside || !onDragOut || !tab) {
          props.onMove(point);
          return;
        }
        cancel();
        const { pointerId } = props.event as PointerEvent;
        onDragOut(String(props.active), { pointerId, clientX: point.x, clientY: point.y }, tab);
      },
      onEnd: () => {
        releaseEscape();
        props.onEnd();
      },
      onCancel: () => {
        releaseEscape();
        props.onCancel();
      },
    });
    // dnd-kit has no public cancel, and only its own removes the listeners it holds on the page.
    cancel = () => this["handleCancel"]();
  }
}
