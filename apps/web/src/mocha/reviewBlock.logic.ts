export interface ReviewBlockSection {
  readonly title: string;
  readonly summary: string;
  readonly paths: ReadonlyArray<string>;
}

const FENCE_OPEN = /^ {0,3}```review[ \t]*$/;
const FENCE_CLOSE = /^ {0,3}```[ \t]*$/;
const BLANK_LINE = /\r?\n[ \t]*(?:\r?\n)+/;
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;

function cleanPath(line: string): string {
  return line
    .replace(LIST_MARKER, "")
    .replace(/^`(.*)`$/, "$1")
    .replace(/^\.\//, "");
}

/** Sections split by blank lines, each a title line, a one-line summary, then paths. */
function parseReviewBody(body: string): ReadonlyArray<ReviewBlockSection> | null {
  const sections: ReviewBlockSection[] = [];
  for (const chunk of body.split(BLANK_LINE)) {
    const lines = chunk
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (lines.length === 0) continue;
    const [title, summary, ...paths] = lines;
    if (title === undefined || summary === undefined || paths.length === 0) return null;
    sections.push({
      title: title.replace(/^#+\s*/, ""),
      summary,
      paths: paths.map(cleanPath),
    });
  }
  return sections.length === 0 ? null : sections;
}

/**
 * The last ```review block of the agent's message. Null when there is none or it is
 * malformed.
 */
export function parseReviewBlock(message: string | null): ReadonlyArray<ReviewBlockSection> | null {
  if (message === null) return null;
  // One pass over the lines: a regex with a lazy body is quadratic on many unclosed fences.
  let body: string | undefined;
  let open: string[] | null = null;
  for (const line of message.split(/\r?\n/)) {
    if (open === null) {
      if (FENCE_OPEN.test(line)) open = [];
    } else if (FENCE_CLOSE.test(line)) {
      body = open.join("\n");
      open = null;
    } else {
      open.push(line);
    }
  }
  return body === undefined ? null : parseReviewBody(body);
}

/**
 * True for a fence the chat leaves out: "Review this turn" shows it instead. A malformed block
 * stays visible, but only once the message has settled, so a block does not flash as it streams.
 */
export function isHiddenReviewFence(language: string, code: string, isStreaming: boolean): boolean {
  return language === "review" && (isStreaming || parseReviewBody(code) !== null);
}
