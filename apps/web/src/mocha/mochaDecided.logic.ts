import type { ThreadUndoPlan } from "@t3tools/client-runtime/state/thread-undo";

import { parseIsoMs } from "./localTime.logic";
import { isRunning, needsYouKind, type MochaHomeThread } from "./mochaHome.logic";
import type { ThreadMuteLevel } from "./threadMute";

export const DECIDED_STORAGE_KEY = "mocha:decided:v1";
export const DECIDED_MAX = 10;
/** How long Home treats a decision as recent: for its all-clear line and the undo key. */
export const DECIDED_RECENT_MS = 60 * 60_000;

/** What a Home decision did. Only settle, mute and the limit toggle can be taken back. */
export type DecidedKind =
  | "approval"
  | "answer"
  | "plan"
  | "reply"
  | "retry"
  | "resume"
  | "settle"
  | "mute"
  | "limit";

export type DecidedUndo =
  | {
      readonly type: "thread";
      readonly plan: ThreadUndoPlan;
      /** The thread's `settledAt` right after this settle, when the shell had it. */
      readonly settledAt?: string;
    }
  | { readonly type: "unmute"; readonly level: ThreadMuteLevel }
  | { readonly type: "mute"; readonly level: ThreadMuteLevel }
  | {
      readonly type: "limit";
      readonly runId: string;
      readonly resetAt: string;
      /** The value to put back. */
      readonly autoResume: boolean;
    };

/** No titles or commands: the log names threads by key and resolves them when it renders. */
export interface DecidedEntry {
  readonly at: string;
  readonly threadKey: string;
  readonly kind: DecidedKind;
  readonly decision: string;
  readonly undoPlan?: DecidedUndo;
  /** Set once taken back; the plan is dropped so it cannot run twice. */
  readonly undone?: true;
  /** Set once an undo found the thread moved on; the plan is dropped so `u` reaches older entries. */
  readonly changed?: true;
}

const KINDS: ReadonlySet<string> = new Set<DecidedKind>([
  "approval",
  "answer",
  "plan",
  "reply",
  "retry",
  "resume",
  "settle",
  "mute",
  "limit",
]);

function isEntry(value: unknown): value is DecidedEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.at === "string" &&
    typeof entry.threadKey === "string" &&
    typeof entry.kind === "string" &&
    KINDS.has(entry.kind) &&
    typeof entry.decision === "string" &&
    (entry.undoPlan === undefined ||
      (typeof entry.undoPlan === "object" && entry.undoPlan !== null))
  );
}

export function parseDecided(raw: string | null): ReadonlyArray<DecidedEntry> {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(saved) ? saved.filter(isEntry).slice(0, DECIDED_MAX) : [];
  } catch {
    return [];
  }
}

/** Newest first, at most ten. */
export function pushDecided(
  log: ReadonlyArray<DecidedEntry>,
  entry: DecidedEntry,
): ReadonlyArray<DecidedEntry> {
  return [entry, ...log].slice(0, DECIDED_MAX);
}

/**
 * An undone entry, or one whose thread changed since, stays in the log, marked, without its plan:
 * it cannot run twice, and the undo key moves on to older entries.
 */
export function markUndone(
  log: ReadonlyArray<DecidedEntry>,
  target: DecidedEntry,
  mark: "undone" | "changed" = "undone",
): ReadonlyArray<DecidedEntry> {
  return log.map((entry) =>
    entry.at === target.at && entry.threadKey === target.threadKey && entry.kind === target.kind
      ? {
          at: entry.at,
          threadKey: entry.threadKey,
          kind: entry.kind,
          decision: entry.decision,
          ...(mark === "undone" ? { undone: true as const } : { changed: true as const }),
        }
      : entry,
  );
}

// The settle's own time can move from the client's guess to the server's; a later settle is newer.
const SETTLE_MATCH_MS = 60_000;

export interface DecidedThreadState {
  readonly settledAt: string | null;
  readonly muteLevel: ThreadMuteLevel | null;
  readonly limitRecovery: {
    readonly runId: string;
    readonly resetAt: string;
    readonly autoResume: boolean;
  } | null;
}

/**
 * `ready` when the thread still shows what the decision did; `changed` when something else moved
 * it since, so an undo would fight a newer change; `none` when nothing can be taken back.
 */
export function undoReadiness(
  entry: DecidedEntry,
  current: DecidedThreadState | null,
): "ready" | "changed" | "none" {
  const undo = entry.undoPlan;
  if (undo === undefined) return "none";
  if (current === null) return "changed";
  switch (undo.type) {
    case "thread": {
      if (current.settledAt === null) return "changed";
      if (undo.settledAt === undefined) return "ready";
      const resettled =
        Date.parse(current.settledAt) - Date.parse(undo.settledAt) > SETTLE_MATCH_MS;
      return resettled ? "changed" : "ready";
    }
    case "unmute":
      return current.muteLevel === undo.level ? "ready" : "changed";
    case "mute":
      return current.muteLevel === null ? "ready" : "changed";
    case "limit": {
      const recovery = current.limitRecovery;
      return recovery !== null &&
        recovery.runId === undo.runId &&
        recovery.resetAt === undo.resetAt &&
        recovery.autoResume !== undo.autoResume
        ? "ready"
        : "changed";
    }
  }
}

/** The newest recent entry that can still be taken back, for the undo key. */
export function latestUndoable(log: ReadonlyArray<DecidedEntry>, now: number): DecidedEntry | null {
  return (
    log.find(
      (entry) => entry.undoPlan !== undefined && now - Date.parse(entry.at) < DECIDED_RECENT_MS,
    ) ?? null
  );
}

const SENT_KINDS: ReadonlySet<DecidedKind> = new Set<DecidedKind>([
  "approval",
  "answer",
  "plan",
  "reply",
  "retry",
  "resume",
]);

type OutcomeThread = Pick<
  MochaHomeThread,
  "status" | "planReady" | "ask" | "runCompletedAt" | "runStopped" | "latestMessageAt"
>;

// A reply, or the reason sent with a decline, lands around the decision itself.
const OWN_MESSAGE_MS = 60_000;

/** Where a thread got to after a decision was sent to it. */
export type DecidedOutcome = "working" | "asks" | "failed" | "finished";

/**
 * The outcome for the newest decision sent to each thread, by log index. An older decision in the
 * same thread has none: what the thread shows now followed the newer one.
 */
export function decidedOutcomes(
  log: ReadonlyArray<DecidedEntry>,
  threads: ReadonlyMap<string, OutcomeThread>,
): ReadonlyMap<number, DecidedOutcome> {
  const outcomes = new Map<number, DecidedOutcome>();
  const seen = new Set<string>();
  for (const [index, entry] of log.entries()) {
    if (!SENT_KINDS.has(entry.kind) || seen.has(entry.threadKey)) continue;
    seen.add(entry.threadKey);
    const thread = threads.get(entry.threadKey);
    if (thread === undefined) continue;
    const outcome = decidedOutcome(entry, thread);
    if (outcome !== null) outcomes.set(index, outcome);
  }
  return outcomes;
}

function decidedOutcome(entry: DecidedEntry, thread: OutcomeThread): DecidedOutcome | null {
  const decidedAt = Date.parse(entry.at);
  // A message sent in the thread since then moved it on, so its state is not this decision's.
  if ((parseIsoMs(thread.latestMessageAt) ?? 0) > decidedAt + OWN_MESSAGE_MS) return null;
  if (isRunning(thread)) return "working";
  const kind = needsYouKind(thread);
  const isStopped = kind === "failed" || kind === "limited";
  if (kind !== null && kind !== "ask" && !isStopped) return "asks";
  // The run on screen must have ended after the decision, or it is not what the decision led to.
  const completedAt = parseIsoMs(thread.runCompletedAt);
  if (completedAt === null || completedAt < decidedAt) return null;
  if (kind === "ask") return "asks";
  if (isStopped || thread.runStopped) return "failed";
  return thread.status === "ready" ? "finished" : null;
}
