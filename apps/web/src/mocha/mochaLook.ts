import { useSyncExternalStore } from "react";

/** "t3" leaves T3's own look untouched. Components branch on this, never on the skin. */
export type MochaLook = "mocha" | "t3";
/** What the user picks. "chrome" is the Mocha look in the materials of `mochaChrome.css`. */
export type MochaSkin = MochaLook | "chrome";

const MOCHA_LOOK_STORAGE_KEY = "mocha:look:v1";
const DEFAULT_MOCHA_SKIN: MochaSkin = "mocha";

const listeners = new Set<() => void>();
let skin: MochaSkin = DEFAULT_MOCHA_SKIN;

function parse(raw: string | null): MochaSkin {
  // Saves made before the rename hold "sim", the old name of the Mocha look.
  if (raw === "sim") return "mocha";
  return raw === "t3" || raw === "mocha" || raw === "chrome" ? raw : DEFAULT_MOCHA_SKIN;
}

function applyToDocument(next: MochaSkin) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.mochaLook = readMochaLook();
  root.dataset.mochaSkin = next;
  // Open terminals re-read their colours only when <html>'s class or style changes.
  root.style.setProperty("--mocha-look", next);
}

function load(): MochaSkin {
  if (typeof window === "undefined") return skin;
  try {
    skin = parse(window.localStorage.getItem(MOCHA_LOOK_STORAGE_KEY));
  } catch {}
  return skin;
}

function emit() {
  for (const listener of listeners) listener();
}

function readMochaSkin(): MochaSkin {
  return skin;
}

export function readMochaLook(): MochaLook {
  return skin === "t3" ? "t3" : "mocha";
}

export function setMochaSkin(next: MochaSkin): void {
  try {
    window.localStorage.setItem(MOCHA_LOOK_STORAGE_KEY, next);
  } catch {}
  const before = skin;
  skin = next;
  applyToDocument(next);
  if (next !== before) emit();
}

/** Steps Mocha, Chrome, T3 and round again, for the look shortcut. */
export function cycleMochaSkin(): void {
  setMochaSkin(skin === "mocha" ? "chrome" : skin === "chrome" ? "t3" : "mocha");
}

let unsubscribeStorage: (() => void) | null = null;

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_LOOK_STORAGE_KEY && event.key !== null) return;
  const before = skin;
  applyToDocument(load());
  if (skin !== before) emit();
}

/** Reads the saved look, stamps it on <html>, and follows other tabs. Call once before mount. */
export function initMochaLook(): () => void {
  applyToDocument(load());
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
