import {
  approvalTextParts,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { ThreadNotificationKind } from "../components/ThreadNotificationCoordinator.logic";
import { isParked, type MochaHomeThread } from "./mochaHome.logic";

/** `interrupt` toasts in the Mocha look; `ambient` shows only as the sidebar row's unread mark. */
export type MochaNotifyTier = "interrupt" | "ambient";

/** A thread that needs the user: an approval, a question, a guest's message, or a run that failed. */
const ASKS: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "action",
  "request",
  "failed",
]);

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

/**
 * One toast per thread, newest first: a thread that asks again moves to the front. A new ask
 * drops toasts still leaving, since a folded stack never plays their exit.
 */
export function queueInterrupt(
  queue: ReadonlyArray<MochaInterrupt>,
  item: MochaInterrupt,
): ReadonlyArray<MochaInterrupt> {
  return [item, ...queue.filter((queued) => queued.key !== item.key && !queued.leaving)];
}

export const MOCHA_STACK_MIN = 2;

/** Folding the stack drops toasts still leaving: a folded stack never plays their exit. */
export function collapseInterrupts(
  queue: ReadonlyArray<MochaInterrupt>,
): ReadonlyArray<MochaInterrupt> {
  return queue.some((item) => item.leaving) ? queue.filter((item) => !item.leaving) : queue;
}

export type MochaInterruptThread = Pick<
  MochaHomeThread,
  "status" | "muteLevel" | "settledAt" | "snoozedUntil"
>;

/**
 * The queued toasts still worth showing: the thread still asks, is not fully muted, parked or
 * open. A leaving toast stays until its exit ends.
 */
export function liveInterrupts<T extends MochaInterruptThread>(
  queue: ReadonlyArray<MochaInterrupt>,
  threads: ReadonlyMap<string, T>,
  openKey: string | null,
  now: number,
): ReadonlyArray<{ readonly item: MochaInterrupt; readonly thread: T }> {
  const live: Array<{ readonly item: MochaInterrupt; readonly thread: T }> = [];
  for (const item of queue) {
    const thread = threads.get(item.key);
    if (thread === undefined) continue;
    const asks =
      ASKS.has(thread.status) &&
      thread.muteLevel !== "all" &&
      !isParked(thread, now) &&
      item.key !== openKey;
    if (asks || item.leaving) live.push({ item, thread });
  }
  return live;
}

export function previewShowsWhole(source: string, preview: string): boolean {
  return source.replace(/\s+/g, " ").trim() === preview;
}

/**
 * Whether one line of preview is enough to approve on. Anything the line leaves out has to be read
 * on the selected card first: more text, an undrawn character, the files, or a note beside them.
 */
export function canApproveFromPreview(approval: ThreadPendingApproval, preview: string): boolean {
  const { detail } = approval;
  return (
    detail !== undefined &&
    preview !== "" &&
    previewShowsWhole(detail, preview) &&
    approvalTextParts(detail).parts.every((part) => part.named !== true) &&
    approval.requestKind !== "file-change" &&
    approval.fullAccessOverride === undefined &&
    approval.pushHooks === undefined &&
    approval.appName === undefined &&
    approval.reason === undefined
  );
}

export type MochaStackMode = "single" | "collapsed" | "expanded";

/** Two or more open toasts fold into one stack until it is clicked open. */
export function resolveStackMode(count: number, expanded: boolean): MochaStackMode | null {
  if (count === 0) return null;
  if (count < MOCHA_STACK_MIN) return "single";
  return expanded ? "expanded" : "collapsed";
}
