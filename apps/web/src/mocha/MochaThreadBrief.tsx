import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { GitBranchIcon } from "lucide-react";
import { useState, type MouseEvent } from "react";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { useEnvironmentScope } from "../state/session";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { ErrorLine } from "./MochaCardParts";
import { recordDecision } from "./mochaDecided";
import type { MochaHomeThread } from "./mochaHome.logic";
import { NeedsYouNoteForm, threadLineFamily } from "./MochaNeedsYouContext";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import { useArmedPress } from "./needsYouShared";
import { threadBrief, type ThreadAsk, type ThreadBrief } from "./threadBrief.logic";
import { useThreadMessage } from "./useThreadMessage";

// As text, so a row renders again only when what it says changes.
const briefAtom = threadLineFamily((turnItems) => {
  const brief = threadBrief(turnItems);
  return brief === null ? null : JSON.stringify(brief);
});

/** What the thread asks, whole, with one press for each safe answer and a line for any other. */
function Ask(props: {
  readonly thread: MochaHomeThread;
  readonly ask: ThreadAsk;
  /** The row's place: an answer in a row above can move this one under the pointer. */
  readonly place: number;
}) {
  const gt = useGT();
  const { thread, ask } = props;
  const message = useThreadMessage(thread);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const isArmed = useArmedPress(`${props.place} ${ask.question ?? ""}`);
  const reply = async (text: string) => {
    if (message.busy || !canOperate || text.trim() === "") return;
    if (!(await message.send(text.trim(), "auto"))) return;
    recordDecision(thread, { kind: "reply", decision: "sent" });
    setDraft("");
    setReplyOpen(false);
  };
  const holdEarlyPress = (event: MouseEvent) => {
    if (isArmed()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <p className="mt-(--mocha-space-mark) text-sm wrap-anywhere text-foreground">
        {ask.question === null ? (
          gt`${{ count: ask.count }} questions. Open the thread to read them.`
        ) : (
          <MochaBroadcastText text={ask.question} />
        )}
      </p>
      {replyOpen ? (
        <NeedsYouNoteForm
          value={draft}
          busy={message.busy}
          canSend={canOperate}
          placeholder={gt`Reply to the thread…`}
          label={gt`Reply to ${{ title: thread.title }}`}
          send={gt`Send`}
          onChange={setDraft}
          onSend={() => void reply(draft)}
          onClose={() => setReplyOpen(false)}
        />
      ) : (
        <div
          role="group"
          aria-label={gt`Reply to ${{ title: thread.title }}`}
          onClickCapture={holdEarlyPress}
          className="mt-(--mocha-space-row) flex flex-wrap items-center gap-(--mocha-space-row)"
        >
          {ask.replies.map((option) => (
            <Button
              key={option.text}
              size="xs"
              variant="outline"
              disabled={message.busy || !canOperate}
              onClick={() => void reply(option.text)}
            >
              {option.type === "yes" ? (
                <T context="a one-word answer to the agent's question">Yes</T>
              ) : option.type === "no" ? (
                <T context="a one-word answer to the agent's question">No</T>
              ) : (
                <MochaBroadcastText text={option.label} />
              )}
            </Button>
          ))}
          <button
            type="button"
            disabled={message.busy || !canOperate}
            onClick={() => setReplyOpen(true)}
            className={MOCHA_LINK}
          >
            <T>Reply</T>
          </button>
          {ask.git.length > 0 ? (
            <span className={cn(MOCHA_LABEL, "flex items-center gap-(--mocha-space-mark)")}>
              <GitBranchIcon aria-hidden className="size-3 shrink-0" />
              {ask.git.join(", ")}
            </span>
          ) : null}
        </div>
      )}
      <ErrorLine error={message.error} />
    </>
  );
}

/**
 * Under a row about a thread: what its last turn came to, then what it asks. It opens the thread's
 * detail stream, so only lists with a small cap may use it.
 */
export function MochaThreadBrief(props: {
  readonly thread: MochaHomeThread;
  readonly place: number;
}) {
  const { thread } = props;
  const text = useAtomValue(briefAtom(JSON.stringify([thread.environmentId, thread.threadId])));
  if (text === null) return null;
  const { said, ask } = JSON.parse(text) as ThreadBrief;
  return (
    <>
      {said === null ? null : (
        <p className="mt-(--mocha-space-mark) line-clamp-2 text-sm wrap-anywhere text-muted-foreground">
          <MochaBroadcastText text={said} />
        </p>
      )}
      {/* While the thread runs or waits on a card, an answer here would land in the wrong place. */}
      {ask !== null && thread.status === "ready" && !thread.planReady ? (
        <Ask key={ask.question} thread={thread} ask={ask} place={props.place} />
      ) : null}
    </>
  );
}
