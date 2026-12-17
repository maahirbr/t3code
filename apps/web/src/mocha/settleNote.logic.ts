import type { MochaHomeThread } from "./mochaHome.logic";
import type { TurnDiff } from "./turnDiff.logic";

export const SETTLE_NOTES_STORAGE_KEY = "mocha:settle-notes:v1";

/** Two lines kept per project. `threadKey` and `settledAt` name the settle it came from. */
export interface SettleNote {
  readonly threadKey: string;
  readonly settledAt: string;
  readonly changed: string;
  readonly left: string;
}

const NAMED_FILES = 2;

/** `a.ts, b.ts +3 · +42 −7`: file names and counts only, so it needs no translation. */
export function describeTurnChange(diff: TurnDiff | null): string {
  if (diff === null) return "";
  const names = diff.files
    .slice(0, NAMED_FILES)
    .map((file) => file.path.split(/[\\/]/).at(-1) ?? file.path);
  const rest = diff.fileCount - names.length;
  return `${names.join(", ")}${rest > 0 ? ` +${rest}` : ""} · +${diff.additions} −${diff.deletions}`;
}

const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm;
const FOLLOW_UP =
  /\b(?:todo|to-do|follow[- ]?ups?|next steps?|still (?:needs?|to)|remaining|left to|not yet)\b/i;

/**
 * What the agent said is left: the first sentence of its last message that names a follow-up or
 * an open to-do, as Markdown. Empty when no sentence does.
 */
export function whatIsLeft(message: string | null): string {
  if (message === null) return "";
  for (const line of message.replace(CODE_FENCE, "").split("\n")) {
    for (const sentence of line.split(/(?<=[.!?。！？])\s+/)) {
      if (FOLLOW_UP.test(sentence)) return sentence.trim();
    }
  }
  return "";
}

/** The project's most recently settled thread, which its note describes. */
export function latestSettledThread(
  threads: ReadonlyArray<MochaHomeThread>,
  projectKey: string,
): { readonly thread: MochaHomeThread; readonly settledAt: string } | null {
  let latest: { thread: MochaHomeThread; settledAt: string } | null = null;
  for (const thread of threads) {
    const { settledAt } = thread;
    if (thread.projectKey !== projectKey || settledAt === null) continue;
    if (latest === null || settledAt > latest.settledAt) latest = { thread, settledAt };
  }
  return latest;
}

/** A newer settle replaces the note; an edit or clear of the same settle is kept. */
export function noteIsCurrent(
  note: SettleNote | undefined,
  settled: { readonly thread: { readonly key: string }; readonly settledAt: string },
): boolean {
  return note?.threadKey === settled.thread.key && note.settledAt === settled.settledAt;
}
