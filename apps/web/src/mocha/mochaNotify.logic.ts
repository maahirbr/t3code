import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";

import type { ThreadNotificationKind } from "../components/ThreadNotificationCoordinator.logic";
import type { ThreadMuteLevel } from "./threadMute";

/** `interrupt` toasts in Sim; `ambient` shows only as the sidebar row's unread mark. */
export type MochaNotifyTier = "interrupt" | "ambient";

/** A thread that asks the user something: an approval, a question, or a guest's message. */
const ASKS: ReadonlySet<ThreadListStatus> = new Set(["approval", "input", "request"]);

export function resolveMochaNotifyTier(
  kind: ThreadNotificationKind,
  status: ThreadListStatus,
): MochaNotifyTier {
  return kind === "input" && ASKS.has(status) ? "interrupt" : "ambient";
}

export interface MochaInterrupt {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  /** Playing its exit; it stays on screen until the exit ends. */
  readonly leaving: boolean;
}

/** One toast per thread, newest first: a thread that asks again moves to the front. */
export function queueInterrupt(
  queue: ReadonlyArray<MochaInterrupt>,
  item: MochaInterrupt,
): ReadonlyArray<MochaInterrupt> {
  return [item, ...queue.filter((queued) => queued.key !== item.key)];
}

export interface MochaInterruptThread {
  readonly status: ThreadListStatus;
  readonly muteLevel: ThreadMuteLevel | null;
}

/**
 * The queued toasts still worth showing: the thread still asks, is not fully muted and is not
 * the open thread. A leaving toast stays until its exit ends.
 */
export function liveInterrupts<T extends MochaInterruptThread>(
  queue: ReadonlyArray<MochaInterrupt>,
  threads: ReadonlyMap<string, T>,
  openKey: string | null,
): ReadonlyArray<{ readonly item: MochaInterrupt; readonly thread: T }> {
  const live: Array<{ readonly item: MochaInterrupt; readonly thread: T }> = [];
  for (const item of queue) {
    const thread = threads.get(item.key);
    if (thread === undefined) continue;
    const asks = ASKS.has(thread.status) && thread.muteLevel !== "all" && item.key !== openKey;
    if (asks || item.leaving) live.push({ item, thread });
  }
  return live;
}

export const MOCHA_STACK_MIN = 2;

export type MochaStackMode = "single" | "collapsed" | "expanded";

/** Two or more open toasts fold into one stack until it is clicked open. */
export function resolveStackMode(count: number, expanded: boolean): MochaStackMode | null {
  if (count === 0) return null;
  if (count < MOCHA_STACK_MIN) return "single";
  return expanded ? "expanded" : "collapsed";
}
