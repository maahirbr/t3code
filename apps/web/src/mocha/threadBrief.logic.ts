import { approvalTextParts } from "@t3tools/client-runtime/state/thread-requests";

import { finalAssistantText, plainMarkdownLine, resultLine } from "./mochaDecision.logic";

/** A reply one press sends. `label` is what the button says, `text` what the agent reads. */
export interface QuickReply {
  readonly type: "yes" | "no" | "option";
  readonly label: string;
  readonly text: string;
}

export interface ThreadAsk {
  /** The question with the line it stands in; null when the message asks several. */
  readonly question: string | null;
  readonly count: number;
  /** What a yes would do to the repository, in Git's own words. */
  readonly git: ReadonlyArray<string>;
  /** Empty unless the row shows everything the reply answers. */
  readonly replies: ReadonlyArray<QuickReply>;
}

export interface ThreadBrief {
  /** What the last turn came to. */
  readonly said: string | null;
  readonly ask: ThreadAsk | null;
}

const QUESTION_MAX = 240;
const OPTION_MAX = 80;
const OPTIONS_MAX = 4;

const LIST_MARK = /^\s*((?:\d{1,2}|[A-Za-z])[.)]|[-*+])\s+/;
const SENTENCE_END = /(?<=[.!?。？！]["”')\]]*)\s+/;
const QUESTION_END = /[?？]["”')\]]*$/;

const YES_NO =
  /^(?:(?:so|and|ok|okay)[,\s]+)*(?:do|does|shall|should|can|could|may|would|want|is|are|ready|commit|push|merge|deploy|publish|release)\b/i;
/** "Shall I go ahead?" says yes to text this row does not show. */
const NAMES_NOTHING =
  /\b(?:go ahead|proceed|continue|start|begin|do (?:it|that|this|so|them|both|these|those))(?:\s+(?:now|then|next|here|with (?:it|that|this|them|these|those)))*\s*\?/i;
/** A choice, or a request for something only you have: a bare yes answers neither. */
const NEEDS_WORDS = /\b(?:or|either)\b|^(?:can|could|will|would) you (?!like\b|want\b|prefer\b)/i;

const GIT_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["commit", /\bcommit(?:s|ted|ting)?\b/i],
  ["push", /\bpush(?:es|ed|ing)?\b/i],
  ["merge", /\bmerg(?:e|es|ed|ing)\b/i],
  ["pull request", /\bpull requests?\b|\bPR\b/],
  ["release", /\breleas(?:e|es|ed|ing)\b/i],
  [
    "deploy",
    /\b(?:re)?deploy(?:s|ed|ing)?\b|\bpublish(?:es|ed|ing)?\b|\b(?:go|put\b.{0,40}) live\b/i,
  ],
];

interface Line {
  readonly mark: string | null;
  readonly text: string;
  readonly questions: ReadonlyArray<string>;
}

function readLines(message: string): ReadonlyArray<Line> {
  return message
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .split(/\r?\n/)
    .flatMap((raw) => {
      if (/^\s*[|>]/.test(raw)) return [];
      const mark = LIST_MARK.exec(raw)?.[1] ?? null;
      const text = plainMarkdownLine(raw.replace(LIST_MARK, ""));
      if (text === "") return [];
      const questions = text.split(SENTENCE_END).filter((part) => QUESTION_END.test(part));
      return [{ mark, text, questions }];
    });
}

/** The list a question offers: right under it, or right above a "which one?". */
function optionLines(lines: ReadonlyArray<Line>, at: number): ReadonlyArray<Line> {
  const isOption = (line: Line | undefined) => line !== undefined && line.mark !== null;
  let end = at + 1;
  while (isOption(lines[end])) end += 1;
  if (end > at + 1) return lines.slice(at + 1, end);
  if (lines[at]?.mark !== null || !/\b(?:which|pick|choose)\b/i.test(lines[at].text)) return [];
  let start = at;
  while (isOption(lines[start - 1])) start -= 1;
  return lines.slice(start, at);
}

const drawsWhole = (text: string) =>
  approvalTextParts(text).parts.every((part) => part.named !== true);

/**
 * The question a finished turn ends on, and the replies that are safe to send from a list. A reply
 * is offered only for one question that is on screen in full and names what a yes would do.
 */
export function readAsk(message: string): ThreadAsk | null {
  const lines = readLines(message);
  const at = lines.findLastIndex((line) => line.questions.length > 0);
  const last = lines[at];
  if (last === undefined) return null;
  const options = optionLines(lines, at);
  const below = options.length > 0 && lines[at + 1] === options[0] ? options.length : 0;
  // More than one closing line after it: the turn moved on, so the question is not what waits.
  if (lines.length - 1 - at - below > 1) return null;

  const all = lines.flatMap((line) => line.questions);
  const gitText = all.join(" ");
  const git = GIT_WORDS.flatMap(([word, pattern]) => (pattern.test(gitText) ? [word] : []));
  const [only] = all;
  if (only === undefined || all.length > 1) {
    return { question: null, count: all.length, git, replies: [] };
  }

  const question = last.text.length <= QUESTION_MAX ? last.text : only;
  const base = { question, count: 1, git };
  if (question.length > QUESTION_MAX || !drawsWhole(question)) return { ...base, replies: [] };
  if (options.length > 0) {
    const fits =
      options.length >= 2 &&
      options.length <= OPTIONS_MAX &&
      options.every(({ text }) => text.length <= OPTION_MAX && drawsWhole(text));
    return {
      ...base,
      replies: fits
        ? options.map(({ mark, text }) => ({
            type: "option",
            label: text,
            text: mark === null || /^[-*+]$/.test(mark) ? text : `${mark} ${text}`,
          }))
        : [],
    };
  }
  // oxlint-disable t3code/no-untranslated-copy -- What the agent reads stays English.
  const isYesNo = YES_NO.test(only) && !NEEDS_WORDS.test(only) && !NAMES_NOTHING.test(only);
  return {
    ...base,
    replies: isYesNo
      ? [
          { type: "yes", label: "", text: "Yes." },
          { type: "no", label: "", text: "No." },
        ]
      : [],
  };
  // oxlint-enable t3code/no-untranslated-copy
}

/** What a thread's row says under its title: the outcome of its last turn, and what it asks. */
export function threadBrief(turnItems: Parameters<typeof resultLine>[0]): ThreadBrief | null {
  const said = resultLine(turnItems);
  const message = finalAssistantText(turnItems);
  const ask = message === null ? null : readAsk(message.text);
  if (said === null && ask === null) return null;
  return { said: ask?.question === said ? null : said, ask };
}
