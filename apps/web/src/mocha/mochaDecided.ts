import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

import {
  DECIDED_STORAGE_KEY,
  markUndone,
  parseDecided,
  pushDecided,
  type DecidedEntry,
} from "./mochaDecided.logic";

const listeners = new Set<() => void>();
let log: ReadonlyArray<DecidedEntry> = [];
let lastRaw: string | null | undefined;

/** Reads localStorage only when its text changed, so snapshots stay stable for React. */
function load(): ReadonlyArray<DecidedEntry> {
  if (typeof window === "undefined") return log;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(DECIDED_STORAGE_KEY);
  } catch {
    return log;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    log = parseDecided(raw);
  }
  return log;
}

function save(next: ReadonlyArray<DecidedEntry>) {
  log = next;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(DECIDED_STORAGE_KEY, raw);
    lastRaw = raw;
  } catch {}
  for (const listener of listeners) listener();
}

/** Adds a Home decision to the log. Keep thread text out: the log stores keys, not titles. */
export function recordDecision(
  ref: ScopedThreadRef,
  entry: Pick<DecidedEntry, "kind" | "decision" | "undoPlan">,
): void {
  save(
    pushDecided(load(), {
      at: new Date().toISOString(),
      threadKey: scopedThreadKey(ref),
      kind: entry.kind,
      decision: entry.decision,
      ...(entry.undoPlan === undefined ? {} : { undoPlan: entry.undoPlan }),
    }),
  );
}

export function markDecisionUndone(
  entry: DecidedEntry,
  mark: "undone" | "changed" = "undone",
): void {
  save(markUndone(load(), entry, mark));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDecidedLog(): ReadonlyArray<DecidedEntry> {
  return useSyncExternalStore(subscribe, load, load);
}
