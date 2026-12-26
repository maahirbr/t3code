import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import type { PlanId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { sentMessageFromToolItem } from "@t3tools/shared/toolOutput";

export interface ActiveProposedPlan {
  readonly planId: PlanId;
  readonly markdown: string;
}

/**
 * The plan a plan-ready thread waits on: the latest active proposed plan. A plan whose text lives
 * in its turn item reads it there; null while that item is outside the loaded window.
 */
export function activeProposedPlan(
  projection: Pick<ThreadStructure, "plans" | "turnItems"> | null,
): ActiveProposedPlan | null {
  if (projection === null) return null;
  const plan = projection.plans.findLast(
    (candidate) => candidate.kind === "proposed_plan" && candidate.status === "active",
  );
  if (plan === undefined || plan.kind !== "proposed_plan") return null;
  if (plan.detailInTurnItem !== true) {
    return plan.markdown.trim() === "" ? null : { planId: plan.id, markdown: plan.markdown };
  }
  const item = projection.turnItems.findLast(
    (candidate) => candidate.type === "proposed_plan" && candidate.planId === plan.id,
  );
  return item?.type === "proposed_plan" && item.markdown.trim() !== ""
    ? { planId: plan.id, markdown: item.markdown }
    : null;
}

/** What the cost order weighs for one card, so its chip can explain the order. */
export interface NeedsYouCost {
  readonly score: number;
  /** Subagents and child threads held up behind this card. */
  readonly waiters: number;
  /** The model's quota lane is spent, so an answer would only queue. */
  readonly quotaOut: boolean;
}

interface CostInput {
  readonly kind:
    | "approval"
    | "input"
    | "action"
    | "request"
    | "plan"
    | "ask"
    | "failed"
    | "limited";
  readonly waitingMinutes: number;
  readonly thread: {
    readonly asyncQuestion: boolean;
    readonly limit: {
      readonly runId: string;
      readonly recovery: { readonly runId: string; readonly autoResume: boolean } | null;
    } | null;
    readonly subagents: number;
    readonly runningChildren: number;
    readonly askingChildren: number;
  };
}

/** A blocking ask costs most; a limit that will resume itself costs nothing. */
export function needsYouKindWeight(input: Pick<CostInput, "kind" | "thread">): number {
  switch (input.kind) {
    case "approval":
    case "action":
    case "request":
      return 3;
    case "input":
      return input.thread.asyncQuestion ? 1 : 3;
    case "plan":
      return 2;
    case "ask":
    case "failed":
      return 1;
    case "limited": {
      const limit = input.thread.limit;
      // Auto-resume set for this very run: the thread will go on without you.
      return limit?.recovery?.autoResume === true && limit.recovery.runId === limit.runId ? 0 : 0.5;
    }
  }
}

/**
 * kind × model × (1 + waiters) × log2(2 + minutes waited). A lane with quota left weighs 1.5,
 * a spent one 0.5, and a model with no lane 1. Running subagents and running children can be the
 * same work, so the larger of the two counts once; asking children always add.
 */
export function needsYouCost(input: CostInput, quota: "ok" | "out" | null): NeedsYouCost {
  const waiters =
    Math.max(input.thread.subagents, input.thread.runningChildren) + input.thread.askingChildren;
  const model = quota === "ok" ? 1.5 : quota === "out" ? 0.5 : 1;
  const score =
    needsYouKindWeight(input) * model * (1 + waiters) * Math.log2(2 + input.waitingMinutes);
  return { score, waiters, quotaOut: quota === "out" };
}

const LINE_MAX = 160;

type AgentItem = {
  readonly type: string;
  readonly text?: string;
  readonly toolName?: string | null;
  readonly output?: unknown;
};

/** One line of Markdown as plain text: no marks, link targets or doubled spaces. */
export function plainMarkdownLine(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}|[-*+]|>)\s+/, "")
    .replace(/\[([^\]]+)\]\((?:<[^>]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g, "$1")
    .replace(/(\*\*|`)(.+?)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
}

const WORK: ReadonlySet<string> = new Set([
  "command_execution",
  "dynamic_tool",
  "file_change",
  "subagent",
]);

/**
 * The last text the agent wrote since the person last spoke; an older one is out of date. `isLast`
 * is false when the agent did more work after it.
 */
export function finalAssistantText(
  turnItems: ReadonlyArray<AgentItem>,
): { readonly text: string; readonly isSent: boolean; readonly isLast: boolean } | null {
  let isLast = true;
  for (let index = turnItems.length - 1; index >= 0; index -= 1) {
    const item = turnItems[index];
    if (item === undefined) continue;
    if (item.type === "user_message") return null;
    const sent =
      item.type === "dynamic_tool"
        ? sentMessageFromToolItem({ toolName: item.toolName, output: item.output })
        : undefined;
    const text = item.type === "assistant_message" ? item.text : sent;
    if (text !== undefined && text.trim() !== "") {
      return { text, isSent: sent !== undefined, isLast };
    }
    if (WORK.has(item.type)) isLast = false;
  }
  return null;
}

/**
 * The last non-empty line of the agent's last text, cut near the limit. Text sent with
 * `send_to_user` gives its first line: it is written to stand alone, so it opens with the point and
 * often ends in a list. `first` reads a finished answer the same way.
 */
export function lastAssistantLine(
  turnItems: ReadonlyArray<AgentItem>,
  pick: "first" | "last" = "last",
): string | null {
  const message = finalAssistantText(turnItems);
  if (message === null) return null;
  const lines = message.text
    .split(/\r?\n/)
    .map(plainMarkdownLine)
    .filter((part) => part !== "");
  const line = !message.isSent && pick === "last" ? lines.at(-1) : lines[0];
  if (line === undefined) return null;
  return line.length <= LINE_MAX ? line : `${line.slice(0, LINE_MAX - 1)}…`;
}

const ASKS: ReadonlySet<string> = new Set(["approval_request", "user_input_request"]);

/** What happened after the last request to the person: an older line is from before the answer. */
export function itemsSinceAsk<Item extends AgentItem>(
  turnItems: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  return turnItems.slice(turnItems.findLastIndex((item) => ASKS.has(item.type)) + 1);
}

/**
 * What a finished run came to: agents open their final answer with the outcome. Null when the agent
 * said nothing after its last request, since an older line describes work from before the answer.
 */
export function resultLine(turnItems: Parameters<typeof lastAssistantLine>[0]): string | null {
  return lastAssistantLine(itemsSinceAsk(turnItems), "first");
}

// Agent-facing, so these stay English.
export const RETRY_PROMPT = "The last step failed. Please retry it.";
const WRONG_QUESTION_OPENING = "This is the wrong question.";
const WRONG_QUESTION_PROMPT =
  "This is the wrong question. Stop, and do not continue from any of its options. First write a short message that restates my goal in one sentence and lists what you assumed. Then ask me a better question with the same question tool, not as plain text.";

/** The answer "Wrong question" sends, with the person's own note when there is one. */
export function wrongQuestionAnswer(note: string): string {
  const trimmed = note.trim();
  return trimmed === "" ? WRONG_QUESTION_PROMPT : `${WRONG_QUESTION_PROMPT}\n\n${trimmed}`;
}

// Far past the two lines a card shows, so a cut never leaves half a secret for Broadcast to miss.
const ASKED_MAX = 2000;
/** Shorter messages ("yes, do both") rarely say what the thread is for. */
const ASKED_MIN = 24;

const cutAsked = (text: string) =>
  text.length <= ASKED_MAX ? text : `${text.slice(0, ASKED_MAX - 1)}…`;

/** A message a person wrote, whitespace folded; null for agents, schedules and Mocha's own retry. */
function personText(item: OrchestrationV2TurnItem & { readonly type: "user_message" }) {
  if (item.text === RETRY_PROMPT) return null;
  const shown = resolveUserMessagePresentation({ ...item, id: item.messageId, role: "user" });
  if (shown.attribution !== null) return null;
  const text = replaceComposerContextReferences(shown.text, (reference) => reference.label)
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? null : text;
}

/**
 * What the person last asked this thread for, whitespace folded and cut. Skips messages agents and
 * schedules sent, and passes over short replies while an earlier message says more.
 */
export function lastUserRequest(turnItems: ReadonlyArray<OrchestrationV2TurnItem>): string | null {
  let short: string | null = null;
  for (let index = turnItems.length - 1; index >= 0; index -= 1) {
    const item = turnItems[index];
    if (item?.type !== "user_message") continue;
    // A steer corrects the request, and an answered question comes back as a message of its own.
    if (item.inputIntent === "steer" || item.messageId.startsWith("async-answer:")) continue;
    const text = personText(item);
    if (text === null) continue;
    if (text.length >= ASKED_MIN) return cutAsked(text);
    short ??= text;
  }
  return short;
}

/** The answers to a question card on one line; "Wrong question" gives its note, else its opening. */
function answerText(answers: Readonly<Record<string, unknown>>): string | null {
  const parts = Object.values(answers)
    .flat()
    .filter((answer): answer is string => typeof answer === "string")
    .map((answer) =>
      // By its opening and the blank line before the note, so answers sent with older wording match.
      answer.startsWith(WRONG_QUESTION_OPENING)
        ? answer.split("\n\n").slice(1).join(" ").trim() || WRONG_QUESTION_OPENING
        : answer,
    )
    .map((answer) => answer.replace(/\s+/g, " ").trim())
    .filter((answer) => answer !== "");
  return parts.length === 0 ? null : parts.join(", ");
}

/**
 * What the person last told the thread: a reply, a steer, a reason for a decline or an answer, so a
 * follow-up card does not look like the one before it. Null while that is the request itself.
 */
export function lastUserReply(turnItems: ReadonlyArray<OrchestrationV2TurnItem>): string | null {
  for (let index = turnItems.length - 1; index >= 0; index -= 1) {
    const item = turnItems[index];
    if (item?.type === "user_input_request") {
      const answer = item.questionAnswer ? answerText(item.questionAnswer.answers) : null;
      if (answer !== null) return cutAsked(answer);
    }
    // The question itself holds this answer, without the question's own text.
    if (item?.type !== "user_message" || item.messageId.startsWith("async-answer:")) continue;
    const text = personText(item);
    if (text === null) continue;
    const reply = cutAsked(text);
    return reply === lastUserRequest(turnItems) ? null : reply;
  }
  return null;
}

export interface LimitToggle {
  /** Auto-resume is set for this run and reset. */
  readonly scheduled: boolean;
  readonly resetPassed: boolean;
}

/** The limit card's Resume toggle, as the chat's recovery banner reads it; null when it cannot change. */
export function limitToggle(
  limit: {
    readonly runId: string;
    readonly resetAt: string | null;
    readonly stoppedAt: string;
    readonly recovery: {
      readonly runId: string;
      readonly resetAt: string;
      readonly autoResume: boolean;
    } | null;
    readonly requestPending: boolean;
  } | null,
  settled: boolean,
  now: number,
): LimitToggle | null {
  if (limit === null || limit.resetAt === null || settled || limit.requestPending) return null;
  const resetAt = Date.parse(limit.resetAt);
  if (!Number.isFinite(resetAt) || resetAt <= Date.parse(limit.stoppedAt)) return null;
  return {
    scheduled:
      limit.recovery?.runId === limit.runId &&
      limit.recovery.resetAt === limit.resetAt &&
      limit.recovery.autoResume,
    resetPassed: resetAt <= now,
  };
}

interface ItemLike {
  readonly id: string;
  readonly type: string;
  readonly nativeItemRef?: unknown;
  readonly requestId?: string;
}

/**
 * The file changes a file-change approval asks about: `file_change` items that share the approval
 * item's provider reference. Empty when the provider links nothing, so the card never names a
 * file the request is not about.
 */
export function approvalFileChanges<Item extends ItemLike>(
  turnItems: ReadonlyArray<Item>,
  requestId: string,
): ReadonlyArray<Item> {
  const request = turnItems.findLast(
    (item) => item.type === "approval_request" && item.requestId === requestId,
  );
  if (request?.nativeItemRef === undefined || request.nativeItemRef === null) return [];
  const ref = JSON.stringify(request.nativeItemRef);
  return turnItems.filter(
    (item) => item.type === "file_change" && JSON.stringify(item.nativeItemRef) === ref,
  );
}
