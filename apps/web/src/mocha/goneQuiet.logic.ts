import * as Schema from "effect/Schema";

import {
  deriveNeedsYou,
  deriveReadyToReview,
  isRunning,
  type MochaHomeThread,
} from "./mochaHome.logic";

const DAY_MS = 86_400_000;
export const GONE_QUIET_AFTER_MS = 2 * DAY_MS;
export const GONE_QUIET_SNOOZE_MS = 7 * DAY_MS;
export const GONE_QUIET_LIMIT = 5;
export const GONE_QUIET_SNOOZE_STORAGE_KEY = "mocha:gone-quiet-snoozed:v1";

/** Thread key to the moment its snooze ends. */
export const GoneQuietSnoozesSchema = Schema.Record(Schema.String, Schema.Number);
export type GoneQuietSnoozes = typeof GoneQuietSnoozesSchema.Type;

export interface GoneQuietItem {
  readonly thread: MochaHomeThread;
  readonly idleDays: number;
}

/**
 * The newest message or run, else creation, as T3's auto-settle measures idle time. Not
 * `updatedAt`, which also moves on unarchive, rename and other edits.
 */
export function lastMovedAt(thread: MochaHomeThread): number {
  let latest = Number.NaN;
  for (const iso of [thread.latestMessageAt, thread.runStartedAt, thread.runCompletedAt]) {
    const at = iso === null ? Number.NaN : Date.parse(iso);
    if (Number.isFinite(at) && !(at <= latest)) latest = at;
  }
  return Number.isFinite(latest) ? latest : Date.parse(thread.createdAt);
}

/**
 * Open threads with no movement for two days, longest quiet first. Settled, server-snoozed, fully
 * muted and running threads stay out, and so do threads Needs you or Ready to review lists.
 */
export function deriveGoneQuiet(
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
  snoozes: GoneQuietSnoozes,
): ReadonlyArray<GoneQuietItem> {
  const listed = new Set(
    [...deriveNeedsYou(threads, now), ...deriveReadyToReview(threads, now)].map(
      (item) => item.thread.key,
    ),
  );
  return threads
    .filter((thread) => {
      if (thread.settledAt !== null || thread.muteLevel === "all") return false;
      if (isRunning(thread) || listed.has(thread.key)) return false;
      const wakesAt = thread.snoozedUntil === null ? Number.NaN : Date.parse(thread.snoozedUntil);
      if (wakesAt > now) return false;
      if ((snoozes[thread.key] ?? 0) > now) return false;
      return now - lastMovedAt(thread) >= GONE_QUIET_AFTER_MS;
    })
    .map((thread) => ({ thread, idleDays: Math.floor((now - lastMovedAt(thread)) / DAY_MS) }))
    .toSorted(
      (a, b) =>
        lastMovedAt(a.thread) - lastMovedAt(b.thread) || a.thread.key.localeCompare(b.thread.key),
    );
}

/** Adds a seven-day snooze for `key` and drops snoozes that already ended. */
export function snoozeGoneQuiet(
  snoozes: GoneQuietSnoozes,
  key: string,
  now: number,
): GoneQuietSnoozes {
  const next: Record<string, number> = {};
  for (const [other, until] of Object.entries(snoozes)) if (until > now) next[other] = until;
  next[key] = now + GONE_QUIET_SNOOZE_MS;
  return next;
}
