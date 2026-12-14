import { useSyncExternalStore } from "react";

/** "sim" is the HEX × Sim skin in `mochaSim.css`; "t3" leaves T3's own look untouched. */
export type MochaLook = "sim" | "t3";

export const MOCHA_LOOK_STORAGE_KEY = "mocha:look:v1";
export const DEFAULT_MOCHA_LOOK: MochaLook = "sim";

const listeners = new Set<() => void>();
let look: MochaLook = DEFAULT_MOCHA_LOOK;

function parse(raw: string | null): MochaLook {
  return raw === "t3" || raw === "sim" ? raw : DEFAULT_MOCHA_LOOK;
}

function applyToDocument(next: MochaLook) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.mochaLook = next;
}

function load(): MochaLook {
  if (typeof window === "undefined") return look;
  try {
    look = parse(window.localStorage.getItem(MOCHA_LOOK_STORAGE_KEY));
  } catch {}
  return look;
}

function emit() {
  for (const listener of listeners) listener();
}

export function readMochaLook(): MochaLook {
  return look;
}

export function setMochaLook(next: MochaLook): void {
  try {
    window.localStorage.setItem(MOCHA_LOOK_STORAGE_KEY, next);
  } catch {}
  applyToDocument(next);
  if (next === look) return;
  look = next;
  emit();
}

export function toggleMochaLook(): MochaLook {
  const next = look === "sim" ? "t3" : "sim";
  setMochaLook(next);
  return next;
}

let unsubscribeStorage: (() => void) | null = null;

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_LOOK_STORAGE_KEY && event.key !== null) return;
  const before = look;
  applyToDocument(load());
  if (look !== before) emit();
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
