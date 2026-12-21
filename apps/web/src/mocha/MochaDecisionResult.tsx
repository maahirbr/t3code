import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { useMochaBroadcastText } from "./mochaBroadcast";
import { useDecidedLog } from "./mochaDecided";
import { decidedOutcomes, type DecidedEntry, type DecidedKind } from "./mochaDecided.logic";
import type { MochaHomeThread } from "./mochaHome.logic";
import { MOCHA_LINK } from "./MochaSectionLabel";

const SHOWN_MS = 2 * 60_000;
/** The answers that make a card leave. Settle has T3's own toast, with its Undo. */
const ANSWERS: ReadonlySet<DecidedKind> = new Set([
  "approval",
  "answer",
  "plan",
  "reply",
  "retry",
  "resume",
]);

export interface DecisionResult {
  readonly entry: DecidedEntry;
  /** The place its card had in the list. */
  readonly index: number;
}

/** The last answer sent while Home is open, until its thread asks again or two minutes pass. */
export function useDecisionResult(input: {
  readonly selected: number;
  readonly listed: (threadKey: string) => boolean;
  readonly now: number;
}): DecisionResult | null {
  const newest = useDecidedLog()[0] ?? null;
  const [seenAt, setSeenAt] = useState(newest?.at ?? null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  if (newest !== null && newest.at !== seenAt) {
    setSeenAt(newest.at);
    if (ANSWERS.has(newest.kind)) setResult({ entry: newest, index: input.selected });
  }
  if (result === null || input.listed(result.entry.threadKey)) return null;
  return input.now - Date.parse(result.entry.at) < SHOWN_MS ? result : null;
}

function useSentText() {
  const gt = useGT();
  return ({ kind, decision }: DecidedEntry): string => {
    switch (kind) {
      case "approval":
        return decision === "decline" || decision === "cancel"
          ? gt`Declined. The agent was told no.`
          : gt`Approved.`;
      case "answer":
        return decision === "wrong" ? gt`Sent. The agent will ask again.` : gt`Answer sent.`;
      case "plan":
        return decision === "refine" ? gt`Change sent.` : gt`Plan approved.`;
      case "retry":
        return gt`Asked to retry.`;
      case "resume":
        return gt`Resumed.`;
      default:
        return gt`Reply sent.`;
    }
  };
}

/** Where the answered card was: what was sent, and what its thread did with it. */
export function MochaDecisionResult(props: {
  readonly result: DecisionResult;
  readonly thread: MochaHomeThread | undefined;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const sent = useSentText();
  const { entry } = props.result;
  const { thread } = props;
  const title = useMochaBroadcastText(markdownPlainText(thread?.title ?? ""));
  const outcome =
    thread === undefined
      ? undefined
      : decidedOutcomes([entry], new Map([[thread.key, thread]])).get(0);
  return (
    <div
      role="status"
      data-mocha-result=""
      className="flex min-w-0 items-center gap-(--mocha-space-row) rounded-(--radius) bg-card px-(--mocha-space-plate) py-(--mocha-space-row) text-sm text-foreground"
    >
      <CheckIcon aria-hidden className="size-4 shrink-0" />
      <span className="shrink-0">{sent(entry)}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {thread === undefined
          ? null
          : outcome === "working"
            ? gt`${{ title }} is running again.`
            : outcome === "finished"
              ? gt`${{ title }} has finished.`
              : title}
      </span>
      {thread === undefined ? null : (
        <button type="button" onClick={props.onOpen} className={MOCHA_LINK}>
          {gt`Open thread`}
        </button>
      )}
    </div>
  );
}
