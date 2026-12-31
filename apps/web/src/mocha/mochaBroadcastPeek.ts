import { getMessages, msg, onLocaleChange } from "gt-react";

import { readMochaBroadcast, subscribeMochaBroadcast } from "./mochaBroadcast";

/** Fleet draws its own terminal tiles, so mochaFleetLook.css covers their body by class. */
const COVER_SELECTOR = "[data-mocha-broadcast-cover], #t3-fleet .tile.shell .body";
const PEEK_LABEL = msg("Broadcast · hold to peek");
const DRAWINGS_LABEL = msg("Broadcast · drawings hidden");
const MEDIA_LABEL = msg("Broadcast · preview hidden");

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

async function writeLabels() {
  const m = await getMessages();
  const { style } = document.documentElement;
  // CSS `content` reads these as quoted strings; JSON quoting is valid CSS for plain labels.
  style.setProperty("--mocha-broadcast-peek-label", JSON.stringify(m(PEEK_LABEL)));
  // Fleet's board shows this one, from mochaFleetLook.css.
  style.setProperty("--mocha-broadcast-drawings-label", JSON.stringify(m(DRAWINGS_LABEL)));
  style.setProperty("--mocha-broadcast-media-label", JSON.stringify(m(MEDIA_LABEL)));
}

function attach(view: Window): () => void {
  void writeLabels();
  const stopLabel = onLocaleChange(() => void writeLabels());
  view.document.addEventListener("pointerdown", startPeek, true);
  view.addEventListener("pointerup", endPeek, true);
  view.addEventListener("pointercancel", endPeek, true);
  view.addEventListener("blur", endPeek);
  view.addEventListener("contextmenu", endPeek, true);
  return () => {
    stopLabel();
    view.document.removeEventListener("pointerdown", startPeek, true);
    view.removeEventListener("pointerup", endPeek, true);
    view.removeEventListener("pointercancel", endPeek, true);
    view.removeEventListener("blur", endPeek);
    view.removeEventListener("contextmenu", endPeek, true);
    endPeek();
  };
}

/** Press-and-hold on a `[data-mocha-broadcast-cover]` pane lifts its blur; no listeners while Broadcast is off. */
export function initMochaBroadcastPeek(view: Window = window): () => void {
  let detach: (() => void) | null = null;
  const sync = () => {
    const on = readMochaBroadcast();
    if (on && detach === null) detach = attach(view);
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
