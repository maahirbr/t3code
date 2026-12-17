import { msg, onCurrentMessagesChange } from "gt-react";

import { m } from "../i18n/messages";
import { readMochaBroadcast, subscribeMochaBroadcast } from "./mochaBroadcast";

const COVER_SELECTOR = "[data-mocha-broadcast-cover]";
const PEEK_LABEL = msg("BROADCAST · HOLD TO PEEK");

let peeking: HTMLElement | null = null;

function endPeek() {
  if (peeking === null) return;
  delete peeking.dataset.mochaPeek;
  peeking = null;
}

function startPeek(event: PointerEvent) {
  if (event.button !== 0) return;
  const cover = event.target instanceof Element ? event.target.closest(COVER_SELECTOR) : null;
  if (!(cover instanceof HTMLElement)) return;
  endPeek();
  cover.dataset.mochaPeek = "";
  peeking = cover;
}

function writeLabel() {
  // CSS `content` reads this as a quoted string; JSON quoting is valid CSS for plain labels.
  document.documentElement.style.setProperty(
    "--mocha-broadcast-peek-label",
    JSON.stringify(m(PEEK_LABEL)),
  );
}

function attach(): () => void {
  writeLabel();
  const stopLabel = onCurrentMessagesChange(writeLabel);
  document.addEventListener("pointerdown", startPeek, true);
  window.addEventListener("pointerup", endPeek, true);
  window.addEventListener("pointercancel", endPeek, true);
  window.addEventListener("blur", endPeek);
  return () => {
    stopLabel();
    document.removeEventListener("pointerdown", startPeek, true);
    window.removeEventListener("pointerup", endPeek, true);
    window.removeEventListener("pointercancel", endPeek, true);
    window.removeEventListener("blur", endPeek);
    endPeek();
  };
}

/** Press-and-hold on a `[data-mocha-broadcast-cover]` pane lifts its blur; no listeners while Broadcast is off. */
export function initMochaBroadcastPeek(): () => void {
  let detach: (() => void) | null = null;
  const sync = () => {
    const on = readMochaBroadcast();
    if (on && detach === null) detach = attach();
    else if (!on && detach !== null) {
      detach();
      detach = null;
    }
  };
  sync();
  const unsubscribe = subscribeMochaBroadcast(sync);
  return () => {
    unsubscribe();
    detach?.();
    detach = null;
  };
}
