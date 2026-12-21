import { useSyncExternalStore } from "react";

import { seedHomeSections } from "./homeSections.logic";

/** "t3" leaves T3's own look untouched. Components branch on this, never on the skin. */
export type MochaLook = "mocha" | "t3";
/** The material of the Mocha look, one stylesheet each: `mochaChrome.css`, `mochaInk.css`. The T3 look has no skins. */
export type MochaSkin = "default" | "chrome" | "ink";

const MOCHA_LOOK_STORAGE_KEY = "mocha:look:v1";
const MOCHA_SKIN_STORAGE_KEY = "mocha:skin:v1";

const listeners = new Set<() => void>();
let look: MochaLook = "mocha";
let skin: MochaSkin = "default";

function applyToDocument() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.mochaLook = look;
  root.dataset.mochaSkin = skin;
  // Open terminals re-read their colours only when <html>'s class or style changes.
  root.style.setProperty("--mocha-look", `${look} ${skin}`);
}

function load() {
  if (typeof window === "undefined") return;
  try {
    const savedLook = window.localStorage.getItem(MOCHA_LOOK_STORAGE_KEY);
    const savedSkin = window.localStorage.getItem(MOCHA_SKIN_STORAGE_KEY);
    look = savedLook === "t3" ? "t3" : "mocha";
    // The first Chrome build saved its skin under the look key.
    const saved = savedSkin ?? savedLook;
    skin = saved === "chrome" || saved === "ink" ? saved : "default";
  } catch {}
}

function emit() {
  for (const listener of listeners) listener();
}

function readMochaSkin(): MochaSkin {
  return skin;
}

export function readMochaLook(): MochaLook {
  return look;
}

function save(nextLook: MochaLook, nextSkin: MochaSkin) {
  try {
    window.localStorage.setItem(MOCHA_LOOK_STORAGE_KEY, nextLook);
    window.localStorage.setItem(MOCHA_SKIN_STORAGE_KEY, nextSkin);
  } catch {}
  const changed = nextLook !== look || nextSkin !== skin;
  look = nextLook;
  skin = nextSkin;
  applyToDocument();
  if (changed) emit();
}

/** Keeps the skin, so a visit to the T3 look comes back to the same Mocha. */
export function setMochaLook(next: MochaLook): void {
  save(next, skin);
}

export function setMochaSkin(next: MochaSkin): void {
  save(look, next);
}

export function toggleMochaLook(): void {
  setMochaLook(look === "mocha" ? "t3" : "mocha");
}

let unsubscribeStorage: (() => void) | null = null;

function onStorage(event: StorageEvent) {
  if (
    event.key !== MOCHA_LOOK_STORAGE_KEY &&
    event.key !== MOCHA_SKIN_STORAGE_KEY &&
    event.key !== null
  )
    return;
  const before = `${look} ${skin}`;
  load();
  applyToDocument();
  if (`${look} ${skin}` !== before) emit();
}

/** Reads the saved look and skin, stamps them on <html>, and follows other tabs. Call once before mount. */
export function initMochaLook(): () => void {
  // Before anything else of Mocha writes: a new browser is one with no Mocha key yet.
  try {
    seedHomeSections(window.localStorage);
  } catch {}
  load();
  applyToDocument();
  if (unsubscribeStorage === null && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    unsubscribeStorage = () => window.removeEventListener("storage", onStorage);
  }
  return () => {
    unsubscribeStorage?.();
    unsubscribeStorage = null;
  };
}

export function subscribeMochaLook(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMochaLook(): MochaLook {
  return useSyncExternalStore(subscribeMochaLook, readMochaLook, readMochaLook);
}

export function useMochaSkin(): MochaSkin {
  return useSyncExternalStore(subscribeMochaLook, readMochaSkin, readMochaSkin);
}
