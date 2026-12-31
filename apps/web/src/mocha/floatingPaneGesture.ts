import type { PointerEvent as ReactPointerEvent } from "react";

import type { FloatingFrame } from "./floatingPane.logic";
import { FLOATING_PANE_MOVED } from "./floatingPaneStore";

/** A press that moves less than this is a click. */
const DRAG_THRESHOLD = 4;

export const announcePaneMoved = (element: HTMLElement) =>
  element.dispatchEvent(new CustomEvent(FLOATING_PANE_MOVED));

/**
 * Follows a press that moves or resizes a window, drawing at most once per frame. `onEnd` gets the
 * last frame, however the gesture stopped; a click never calls it.
 */
export function followPaneGesture(
  event: ReactPointerEvent<HTMLElement>,
  gesture: {
    readonly frameAt: (delta: { readonly x: number; readonly y: number }) => FloatingFrame;
    readonly onFrame: (frame: FloatingFrame) => void;
    readonly onEnd: (frame: FloatingFrame) => void;
  },
): void {
  if (event.button !== 0) return;
  const handle = event.currentTarget;
  const { pointerId, clientX, clientY, target } = event;
  let frame: FloatingFrame | null = null;
  let request = 0;
  // A press on a button is captured only once it drags, or the button would lose its click.
  if (!(target instanceof Element && target.closest("button"))) handle.setPointerCapture(pointerId);
  const draw = () => {
    request = 0;
    if (frame) gesture.onFrame(frame);
  };
  const end = () => {
    cancelAnimationFrame(request);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    window.removeEventListener("blur", end);
    if (frame) gesture.onEnd(frame);
  };
  const onUp = (up: PointerEvent) => {
    if (up.pointerId === pointerId) end();
  };
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return;
    // The release can go to another window.
    if ((move.buttons & 1) === 0) {
      end();
      return;
    }
    const delta = { x: move.clientX - clientX, y: move.clientY - clientY };
    if (frame === null) {
      if (Math.hypot(delta.x, delta.y) < DRAG_THRESHOLD) return;
      if (!handle.hasPointerCapture(pointerId)) handle.setPointerCapture(pointerId);
    }
    frame = gesture.frameAt(delta);
    request ||= requestAnimationFrame(draw);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("blur", end);
}
