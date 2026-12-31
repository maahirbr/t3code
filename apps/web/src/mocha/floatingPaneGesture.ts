import type { PointerEvent as ReactPointerEvent } from "react";

import type { FloatingFrame } from "./floatingPane.logic";
import { FLOATING_PANE_MOVED } from "./floatingPaneStore";

/** A press that moves less than this is a click. */
const DRAG_THRESHOLD = 4;

export interface DragPoint {
  readonly x: number;
  readonly y: number;
}

export type DragPress = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;

/** "lost" is a drag whose release went to another window or was taken by the system. */
type DragEnd = "dropped" | "canceled" | "lost";

export const announcePaneMoved = (element: HTMLElement) =>
  element.dispatchEvent(new CustomEvent(FLOATING_PANE_MOVED));

/** The release of a drag is no click on what it started or ended on. */
function swallowClick() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, true);
  setTimeout(() => window.removeEventListener("click", stop, true));
}

/** Escape ends a drag with the button still down. A release that never comes must cost no click. */
function swallowReleaseClick(pointerId: number) {
  const stop = () => {
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== pointerId) return;
    stop();
    swallowClick();
  };
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointerdown", stop, true);
}

/** Follows a press until it ends, drawing at most once per frame. A click calls nothing. */
export function followDrag(
  { pointerId, clientX, clientY }: DragPress,
  drag: {
    readonly threshold?: number;
    readonly onStart: () => void;
    readonly onMove: (point: DragPoint) => void;
    readonly onEnd: (point: DragPoint, how: DragEnd) => void;
  },
): void {
  const { threshold = DRAG_THRESHOLD } = drag;
  let point: DragPoint = { x: clientX, y: clientY };
  let started = false;
  let request = 0;
  const draw = () => {
    request = 0;
    drag.onMove(point);
  };
  const moveTo = (next: DragPoint) => {
    if (!started) {
      if (Math.hypot(next.x - clientX, next.y - clientY) < threshold) return;
      started = true;
      drag.onStart();
    }
    point = next;
    request ||= requestAnimationFrame(draw);
  };
  const end = (how: DragEnd) => {
    cancelAnimationFrame(request);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("keydown", onKeyDown, true);
    if (!started) return;
    if (how === "dropped") swallowClick();
    if (how === "canceled") swallowReleaseClick(pointerId);
    drag.onEnd(point, how);
  };
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return;
    if ((move.buttons & 1) === 0) end("lost");
    else moveTo({ x: move.clientX, y: move.clientY });
  };
  const onUp = (up: PointerEvent) => {
    if (up.pointerId === pointerId) end("dropped");
  };
  const onCancel = (cancel: PointerEvent) => {
    if (cancel.pointerId === pointerId) end("lost");
  };
  const onBlur = () => end("lost");
  const onKeyDown = (event: KeyboardEvent) => {
    if (!started || event.key !== "Escape") return;
    // Escape also stops a running turn. While dictation records it hears the key first: that one
    // cancels the recording, and the next one the drag.
    event.preventDefault();
    event.stopImmediatePropagation();
    end("canceled");
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("blur", onBlur);
  window.addEventListener("keydown", onKeyDown, true);
  moveTo(point);
}

/**
 * Follows a press that moves or resizes a window. `onEnd` gets the last frame, and where the
 * pointer let go of it, or null when the release was lost.
 */
export function followPaneGesture(
  event: ReactPointerEvent<HTMLElement>,
  gesture: {
    readonly frameAt: (delta: DragPoint) => FloatingFrame;
    readonly onFrame: (frame: FloatingFrame, point: DragPoint) => void;
    readonly onEnd: (frame: FloatingFrame, point: DragPoint | null) => void;
    readonly onCancel: () => void;
  },
): void {
  if (event.button !== 0) return;
  const handle = event.currentTarget;
  const { pointerId, clientX, clientY, target } = event;
  // A press on a button is captured only once it drags, or the button would lose its click.
  if (!(target instanceof Element && target.closest("button"))) handle.setPointerCapture(pointerId);
  const frameAt = ({ x, y }: DragPoint) => gesture.frameAt({ x: x - clientX, y: y - clientY });
  followDrag(event.nativeEvent, {
    onStart: () => {
      if (!handle.hasPointerCapture(pointerId)) handle.setPointerCapture(pointerId);
    },
    onMove: (point) => gesture.onFrame(frameAt(point), point),
    onEnd: (point, how) => {
      if (how === "canceled") gesture.onCancel();
      else gesture.onEnd(frameAt(point), how === "dropped" ? point : null);
    },
  });
}
