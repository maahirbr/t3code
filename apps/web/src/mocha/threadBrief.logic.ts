import { approvalTextParts } from "@t3tools/client-runtime/state/thread-requests";

import {
  finalAssistantText,
  itemsSinceAsk,
  plainMarkdownLine,
  resultLine,
} from "./mochaDecision.logic";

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
  /** Everything the message says before the question, line by line. */
  readonly above: string;
  /** `above`, the question and the options are the whole message, so a row can show all of it. */
  readonly isWhole: boolean;
  /** Safe to send only while the whole message is on screen. */
  readonly replies: ReadonlyArray<QuickReply>;
}

export interface ThreadBrief {
  /** What the last turn came to; everything it said when the row offers a reply to it. */
  readonly said: string | null;
  readonly ask: ThreadAsk | null;
  /** The message as written, when the row can open it because it does not show all of it. */
  readonly full: string | null;
}

const QUESTION_MAX = 240;
const ABOVE_MAX = 320;
const ABOVE_LINES_MAX = 5;
const FULL_MAX = 8000;
const OPTION_MAX = 80;
const OPTIONS_MAX = 4;

const LIST_MARK = /^(\s*)((?:\d{1,2}|[A-Za-z])[.)]|[-*+])\s+/;
const LINK = /\]\(|<\w/;
/** Code, tables, quotes and pictures, which a row of plain lines cannot show. */
const FENCE = /(```|~~~)[\s\S]*?(?:\1|$)/g;
const NOT_A_LINE = /^\s*(?:[|>]|!\[)|^(?: {4}|\t)(?!\s*(?:(?:\d{1,2}|[A-Za-z])[.)]|[-*+])\s)/;
const SENTENCE_END = /(?<=[.!?。？！]["”')\]]*)\s+/;
const QUESTION_END = /[?？]["”')\]]*$/;

const YES_NO =
  /^(?:(?:so|and|ok|okay)[,\s]+)*(?:do|does|shall|should|can|could|may|would|want|is|are|ready|commit|push|merge|deploy|publish|release)\b/i;
const ASKS_TO_PICK = /\b(?:which|pick|choose|prefer)\b/i;
/** A choice, or a request for something only you have: a bare yes answers neither. */
const NEEDS_WORDS =
  /\b(?:or|either|vs|versus)\b|^(?:can|could|will|would) you (?!like\b|want\b|prefer\b)/i;
/** "Do you mind…" and "Should I not…": a yes can mean both. */
const TWO_WAYS = /\b(?:mind|not|problem|object|objections?|against|concerns?)\b|n['’]t\b/i;
/** Points at text outside the message, or at nothing when the question stands alone. */
const POINTS_AWAY = /\b(?:above|below|attached|following|earlier|previous)\b/i;
const POINTS_BACK =
  /\b(?:go ahead|proceed|continue|start|begin|it|this|that|these|those|them|they|both|so)\b/i;

/** "I'd say yes, because…" after the question gives advice. It does not answer in your place. */
const ADVISES =
  /^(?:(?:I['’]d|I would) say|My (?:recommendation|suggestion|advice)(?: is|:)) (?:yes|no)\b/i;
/** Advice with a condition or another choice in it: a bare yes could agree to either. */
const HAS_A_CATCH =
  /\b(?:or|but|if|unless|until|once|after|before|first|wait|except|instead|rather|otherwise|only|option)\b/i;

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
  readonly indent: number;
  readonly text: string;
  readonly questions: ReadonlyArray<string>;
}

function readLines(message: string): {
  readonly lines: ReadonlyArray<Line>;
  readonly all: boolean;
} {
  const unfenced = message.replace(FENCE, "\n");
  let all = unfenced === message;
  const lines = unfenced.split(/\r?\n/).flatMap((raw): ReadonlyArray<Line> => {
    if (NOT_A_LINE.test(raw)) {
      all &&= raw.trim() === "";
      return [];
    }
    // The row shows a link's label only, and the label can say something else than its target.
    all &&= !LINK.test(raw);
    const [, indent = "", mark = null] = LIST_MARK.exec(raw) ?? [];
    const text = plainMarkdownLine(raw.replace(LIST_MARK, ""));
    if (text === "") return [];
    const questions = text.split(SENTENCE_END).filter((part) => QUESTION_END.test(part));
    return [{ mark, indent: indent.length, text, questions }];
  });
  return { lines, all };
}

/** The list a question offers: right under it, or right above a "which one?". */
function optionLines(lines: ReadonlyArray<Line>, at: number): ReadonlyArray<Line> {
  const isOption = (line: Line | undefined) => line !== undefined && line.mark !== null;
  let end = at + 1;
  while (isOption(lines[end])) end += 1;
  if (end > at + 1) return lines.slice(at + 1, end);
  if (lines[at]?.mark !== null || !ASKS_TO_PICK.test(lines[at].text)) return [];
  let start = at;
  while (isOption(lines[start - 1])) start -= 1;
  return lines.slice(start, at);
}

/** One flat list with one kind of mark, counted from its start: 1 2 3, a b c, or bullets. */
function isOneList(options: ReadonlyArray<Line>): boolean {
  const [first] = options;
  if (first === undefined || first.mark === null) return false;
  const kind = first.mark.at(-1);
  const start = first.mark.slice(0, -1);
  if (start !== "" && !/^[1aA]$/.test(start)) return false;
  return (
    new Set(options.map(({ text }) => text)).size === options.length &&
    options.every(({ mark, indent }, index) => {
      const expected =
        start === "1"
          ? String(index + 1)
          : start && String.fromCharCode(start.charCodeAt(0) + index);
      return indent === first.indent && mark === `${expected}${kind}`;
    })
  );
}

const drawsWhole = (text: string) =>
  approvalTextParts(text).parts.every((part) => part.named !== true);

/**
 * The question a finished turn ends on, and the replies that fit it. They may be sent only while
 * the whole message is on screen: a note, a table or a code block that a row leaves out can change
 * what a yes agrees to.
 */
export function readAsk(message: string): ThreadAsk | null {
  const { lines, all } = readLines(message);
  const at = lines.findLastIndex((line) => line.questions.length > 0);
  const last = lines[at];
  if (last === undefined) return null;
  const options = optionLines(lines, at);
  const under = options.length > 0 && lines[at + 1] === options[0] ? options.length : 0;
  const after = lines.length - 1 - at - under;
  // More than one closing line after it: the turn moved on, so the question is not what waits.
  if (after > 1) return null;

  const questions = lines.flatMap((line) => line.questions);
  const gitText = questions.join(" ");
  const git = GIT_WORDS.flatMap(([word, pattern]) => (pattern.test(gitText) ? [word] : []));
  const [only] = questions;
  if (only === undefined || questions.length > 1) {
    return { question: null, count: questions.length, git, above: "", isWhole: false, replies: [] };
  }

  const before = lines.slice(0, under > 0 ? at : at - options.length);
  const above = before
    .map(({ mark, text }) => (mark === null ? text : `${mark} ${text}`))
    .join("\n");
  const question = last.text.length <= QUESTION_MAX ? last.text : only;
  const replies = repliesTo();
  const isWhole =
    all &&
    after === 0 &&
    last.text.length <= QUESTION_MAX &&
    before.length <= ABOVE_LINES_MAX &&
    above.length <= ABOVE_MAX &&
    // A list that is not offered as answers stands nowhere on the row.
    (options.length === 0 || replies.length > 0);
  return { question, count: 1, git, above, isWhole, replies };

  function repliesTo(): ReadonlyArray<QuickReply> {
    // "Is it done? Yes, I checked." answers itself, and an undrawn character can hide a word.
    if (last === undefined || only === undefined) return [];
    const closing = last.text.slice(last.text.indexOf(only) + only.length).trim();
    const isAdvice =
      ADVISES.test(closing) &&
      !HAS_A_CATCH.test(closing) &&
      closing.split(SENTENCE_END).length === 1;
    if (closing !== "" && !isAdvice) return [];
    if (POINTS_AWAY.test(only) || message.length > FULL_MAX || !drawsWhole(message)) return [];
    if (options.length > 0) {
      const isTheList =
        // "Sound good?" over a list: the lines are its steps, not its answers.
        ASKS_TO_PICK.test(only) &&
        options.length >= 2 &&
        options.length <= OPTIONS_MAX &&
        isOneList(options) &&
        (under > 0 ? [before.at(-1)] : before).every((line) => !line?.mark) &&
        // A line under an option can belong to it, and its button would leave it out.
        after === 0 &&
        options.every(({ text }) => text.length <= OPTION_MAX);
      if (!isTheList) return [];
      return options.map(({ mark, text }) => ({
        type: "option",
        label: text,
        text: mark === null || /^[-*+]$/.test(mark) ? text : `${mark} ${text}`,
      }));
    }
    const standsAlone = lines.length === 1 && last.text.startsWith(only) && all;
    const canAgree =
      YES_NO.test(only) &&
      !NEEDS_WORDS.test(only) &&
      !TWO_WAYS.test(only) &&
      !(standsAlone && POINTS_BACK.test(only));
    if (!canAgree) return [];
    // oxlint-disable t3code/no-untranslated-copy -- What the agent reads stays English.
    return [
      { type: "yes", label: "", text: "Yes." },
      { type: "no", label: "", text: "No." },
    ];
    // oxlint-enable t3code/no-untranslated-copy
  }
}

/** What a thread's row says under its title: the outcome of its last turn, and what it asks. */
export function threadBrief(turnItems: Parameters<typeof resultLine>[0]): ThreadBrief | null {
  const said = resultLine(turnItems);
  const final = finalAssistantText(itemsSinceAsk(turnItems));
  const message = final?.text ?? "";
  const read = readAsk(message);
  // The agent asked and then went on by itself, so a yes can come too late.
  const ask = read !== null && final?.isLast === false ? { ...read, replies: [] } : read;
  if (said === null && ask === null) return null;
  if (ask?.isWhole) return { said: ask.above || null, ask, full: null };
  const full = ask !== null && message.length <= FULL_MAX ? message.trim() : null;
  return { said: ask?.question === said ? null : said, ask, full };
}
