import { getMessages, msg, onLocaleChange } from "gt-react";

import { readMochaBroadcast, subscribeMochaBroadcast } from "./mochaBroadcast";

const COVER_SELECTOR = "[data-mocha-broadcast-cover]";
const PEEK_LABEL = msg("Broadcast · hold to peek");

const HOLD_MS = 250;

let peeking: HTMLElement | null = null;
let holdTimer: ReturnType<typeof setTimeout> | null = null;

function endPeek() {
  if (holdTimer !== null) {
    clearTimeout(holdTimer);
    holdTimer = null;
  }
  if (peeking === null) return;
  delete peeking.dataset.mochaPeek;
  peeking = null;
}

function startPeek(event: PointerEvent) {
  if (event.button !== 0 || event.ctrlKey) return;
  const target = event.target instanceof Element ? event.target : null;
  const cover = target?.closest(COVER_SELECTOR);
  if (!(cover instanceof HTMLElement)) return;
  // A "content" cover's header stays sharp and clickable, so presses there never peek.
  if (cover.dataset.mochaBroadcastCover === "content" && cover.firstElementChild?.contains(target))
    return;
  endPeek();
  // Only a held press peeks: an ordinary click must never uncover the pane.
  holdTimer = setTimeout(() => {
    holdTimer = null;
    cover.dataset.mochaPeek = "";
    peeking = cover;
  }, HOLD_MS);
}

async function writeLabel() {
  const m = await getMessages();
  // CSS `content` reads this as a quoted string; JSON quoting is valid CSS for plain labels.
  document.documentElement.style.setProperty(
    "--mocha-broadcast-peek-label",
    JSON.stringify(m(PEEK_LABEL)),
  );
}

function attach(): () => void {
  void writeLabel();
  const stopLabel = onLocaleChange(() => void writeLabel());
  document.addEventListener("pointerdown", startPeek, true);
  window.addEventListener("pointerup", endPeek, true);
  window.addEventListener("pointercancel", endPeek, true);
  window.addEventListener("blur", endPeek);
  window.addEventListener("contextmenu", endPeek, true);
  return () => {
    stopLabel();
    document.removeEventListener("pointerdown", startPeek, true);
    window.removeEventListener("pointerup", endPeek, true);
    window.removeEventListener("pointercancel", endPeek, true);
    window.removeEventListener("blur", endPeek);
    window.removeEventListener("contextmenu", endPeek, true);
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
