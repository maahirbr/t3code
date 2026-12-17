import { useSyncExternalStore } from "react";

export const MOCHA_FOCUS_STORAGE_KEY = "mocha:focus:v1";

const listeners = new Set<() => void>();
let focus: boolean | null = null;

function read(): boolean {
  if (focus !== null) return focus;
  try {
    focus = window.localStorage.getItem(MOCHA_FOCUS_STORAGE_KEY) === "1";
  } catch {
    focus = false;
  }
  return focus;
}

export function setMochaFocus(next: boolean): void {
  try {
    if (next) window.localStorage.setItem(MOCHA_FOCUS_STORAGE_KEY, "1");
    else window.localStorage.removeItem(MOCHA_FOCUS_STORAGE_KEY);
  } catch {}
  if (next === read()) return;
  focus = next;
  for (const listener of listeners) listener();
}

/** Focus mode only narrows what Home mounts; the Sections choice underneath is left as it was. */
export function toggleMochaFocus(): void {
  setMochaFocus(!read());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMochaFocus(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
