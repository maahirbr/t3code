import type { ThreadUndoPlan } from "@t3tools/client-runtime/state/thread-undo";

import type { ThreadMuteLevel } from "./threadMute";

export const DECIDED_STORAGE_KEY = "mocha:decided:v1";
export const DECIDED_MAX = 10;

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
  | { readonly type: "thread"; readonly plan: ThreadUndoPlan }
  | { readonly type: "unmute" }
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

/** An undone entry stays in the log, marked, and cannot be undone twice. */
export function markUndone(
  log: ReadonlyArray<DecidedEntry>,
  target: DecidedEntry,
): ReadonlyArray<DecidedEntry> {
  return log.map((entry) =>
    entry.at === target.at && entry.threadKey === target.threadKey && entry.kind === target.kind
      ? {
          at: entry.at,
          threadKey: entry.threadKey,
          kind: entry.kind,
          decision: entry.decision,
          undone: true as const,
        }
      : entry,
  );
}

export interface DecidedThreadState {
  readonly settled: boolean;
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
    case "thread":
      return current.settled ? "ready" : "changed";
    case "unmute":
      return current.muteLevel !== null ? "ready" : "changed";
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

/** The newest entry that can still be taken back, for the undo key. */
export function latestUndoable(log: ReadonlyArray<DecidedEntry>): DecidedEntry | null {
  return log.find((entry) => entry.undoPlan !== undefined) ?? null;
}
