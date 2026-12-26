import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

import type { ThreadNotificationKind } from "../components/ThreadNotificationCoordinator.logic";
import { readMochaLook } from "./mochaLook";
import {
  collapseInterrupts,
  MOCHA_STACK_MIN,
  queueInterrupt,
  resolveMochaNotifyTier,
  type MochaInterrupt,
} from "./mochaNotify.logic";

interface MochaInterruptState {
  readonly queue: ReadonlyArray<MochaInterrupt>;
  readonly expanded: boolean;
}

const listeners = new Set<() => void>();
let state: MochaInterruptState = { queue: [], expanded: false };

function update(queue: ReadonlyArray<MochaInterrupt>, expanded = state.expanded) {
  const next = { queue, expanded: queue.length >= MOCHA_STACK_MIN && expanded };
  if (next.queue === state.queue && next.expanded === state.expanded) return;
  state = next;
  for (const listener of listeners) listener();
}

/**
 * Takes over an in-app toast while the Mocha look is on: an ask queues a Mocha interrupt toast,
 * anything else is dropped and left to the sidebar's unread mark. False hands it back to T3.
 */
export function presentMochaToast(
  ref: ScopedThreadRef,
  status: ThreadListStatus,
  kind: ThreadNotificationKind,
): boolean {
  if (readMochaLook() !== "mocha") return false;
  if (resolveMochaNotifyTier(kind, status) === "interrupt") {
    update(queueInterrupt(state.queue, { key: scopedThreadKey(ref), ref, leaving: false }));
  }
  return true;
}

export function leaveMochaInterrupt(key: string): void {
  if (!state.queue.some((item) => item.key === key && !item.leaving)) return;
  update(state.queue.map((item) => (item.key === key ? { ...item, leaving: true } : item)));
}

export function dropMochaInterrupts(keys: ReadonlySet<string>): void {
  if (!state.queue.some((item) => keys.has(item.key))) return;
  update(state.queue.filter((item) => !keys.has(item.key)));
}

/** Drops queued toasts whose thread the user can no longer see or hear. */
export function closeMochaInterrupts(shouldClose: (key: string) => boolean): void {
  dropMochaInterrupts(new Set(state.queue.map((item) => item.key).filter(shouldClose)));
}

export function setMochaInterruptsExpanded(expanded: boolean): void {
  update(expanded ? state.queue : collapseInterrupts(state.queue), expanded);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readMochaInterrupts(): MochaInterruptState {
  return state;
}

export function useMochaInterrupts(): MochaInterruptState {
  return useSyncExternalStore(subscribe, readMochaInterrupts, readMochaInterrupts);
}
