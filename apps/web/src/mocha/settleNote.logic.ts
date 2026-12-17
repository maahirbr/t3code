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
  /\b(?:todo|to-do|follow[- ]?ups?|next steps?|still (?:needs?|to)|remaining|left to do|not yet)\b/i;
const NEGATION = /\b(?:no|nothing|none)\b/i;
const SENTENCE_END = /(?<=[.!?。！？])\s+/;
/** `## Next steps` or `**Next steps:**`: a line that only introduces the lines below it. */
const LABEL_LINE = /^\s{0,3}(?:#{1,6}\s+\S.*|(\*\*|__)[^*_]+?(?::\1|\1:))\s*$/;
const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** The keyword match, unless a `no`, `nothing` or `none` in the same clause negates it. */
function namesFollowUp(sentence: string): boolean {
  const match = FOLLOW_UP.exec(sentence);
  if (match === null) return false;
  const clause = sentence.slice(0, match.index).split(/[,;:]/).at(-1) ?? "";
  return !NEGATION.test(clause);
}

/**
 * What the agent said is left: the first sentence of its last message that names a follow-up or
 * an open to-do, as Markdown. Under a heading or label line, the first item below it. Empty when
 * no sentence does.
 */
export function whatIsLeft(message: string | null): string {
  if (message === null) return "";
  const lines = message.replace(CODE_FENCE, "").split("\n");
  for (const [index, line] of lines.entries()) {
    if (LABEL_LINE.test(line)) {
      if (!namesFollowUp(line.replace(/[#*_]/g, " "))) continue;
      const next = lines.slice(index + 1).find((candidate) => candidate.trim() !== "");
      if (next === undefined || LABEL_LINE.test(next)) continue;
      return (next.replace(LIST_MARKER, "").split(SENTENCE_END)[0] ?? "").trim();
    }
    for (const sentence of line.split(SENTENCE_END)) {
      if (namesFollowUp(sentence)) return sentence.trim();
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

/**
 * A newer settle replaces the note. An edit or clear is kept until then, even when the newest
 * settle is undone and an older one becomes the latest again. Both are normalized ISO strings.
 */
export function noteIsCurrent(
  note: SettleNote | undefined,
  settled: { readonly settledAt: string },
): boolean {
  return note !== undefined && note.settledAt >= settled.settledAt;
}
