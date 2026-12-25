import { useSyncExternalStore } from "react";

import { type HomeVisit, isQueued, type MochaHomeThread, toHomeVisit } from "./mochaHome.logic";

// In memory: after a reload the person is no longer working through Home's list.
let visit: HomeVisit | null = null;
const listeners = new Set<() => void>();

function set(next: HomeVisit | null) {
  if (next === visit) return;
  visit = next;
  for (const listener of listeners) listener();
}

/** Notes a thread opened from Home. One that was in neither list ends the visit instead. */
export function startHomeVisit(thread: MochaHomeThread, now: number): void {
  set(isQueued(thread, now) ? toHomeVisit(thread) : null);
}

/** T3 moves on by itself after a settle, so the visit goes along to the thread it lands on. */
export function moveHomeVisit(thread: MochaHomeThread): void {
  set(toHomeVisit(thread));
}

export function endHomeVisit(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => visit;

export function useHomeVisit(): HomeVisit | null {
  return useSyncExternalStore(subscribe, read, read);
}
