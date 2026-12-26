import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { T, useGT } from "gt-react";
import { GitBranchIcon } from "lucide-react";
import { useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { useEnvironmentScope } from "../state/session";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { CardButton, CardFoot, ContextRow, ErrorLine } from "./MochaCardParts";
import { recordDecision } from "./mochaDecided";
import { MochaReviewTurnButton } from "./MochaGuidedReview";
import type { MochaHomeThread } from "./mochaHome.logic";
import { matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { NeedsYouNoteForm, threadLineFamily } from "./MochaNeedsYouContext";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import { useArmedPress, useCardKeys } from "./needsYouShared";
import { threadBrief, type ThreadAsk, type ThreadBrief } from "./threadBrief.logic";
import { useThreadMessage } from "./useThreadMessage";

// As text, so a row renders again only when what it says changes.
const briefAtom = threadLineFamily((turnItems) => {
  const brief = threadBrief(turnItems);
  return brief === null ? null : JSON.stringify(brief);
});

/** Runs already answered here, so a card you leave and come back to offers no second answer. */
const answered = new Set<string>();

const OWN_KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "Enter"]);

/** What the thread asks, whole, with one press for each safe answer and a line for any other. */
function Ask(props: {
  readonly thread: MochaHomeThread;
  readonly ask: ThreadAsk;
  readonly said: string | null;
  readonly full: string | null;
  /** The row's place: an answer in a row above can move this one under the pointer. */
  readonly place: number;
  /** On the selected Needs you card, which has its own keys and more room. */
  readonly isCard?: boolean;
}) {
  const gt = useGT();
  const { thread, ask, full } = props;
  const message = useThreadMessage(thread);
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [fullOpen, setFullOpen] = useState(false);
  // Until the message reaches the thread, which removes this question: a second press sends nothing.
  const answerKey = `${thread.key} ${thread.runCompletedAt}`;
  const [sent, setSent] = useState(() => answered.has(answerKey));
  const root = useRef<HTMLDivElement>(null);
  const opened = useRef<HTMLDivElement>(null);
  const showId = useId();
  const isAllShown = ask.isWhole || fullOpen;
  const isArmed = useArmedPress(`${props.place} ${fullOpen}`, root);
  const canReply = canOperate && !message.busy && !sent;
  const reply = async (text: string) => {
    if (!canReply || text.trim() === "") return;
    if (!(await message.send(text.trim(), "auto"))) return;
    recordDecision(thread, { kind: "reply", decision: "sent" });
    setDraft("");
    setReplyOpen(false);
    answered.add(answerKey);
    setSent(true);
    // The buttons go away with the question, so focus moves to the row's own first button.
    if (root.current?.contains(document.activeElement)) {
      root.current.closest("li, article")?.querySelector("button")?.focus();
    }
  };
  /** An answer goes only to text you have seen: the first press shows the rest of the message. */
  const answer = (text: string) => {
    if (isAllShown) return void reply(text);
    flushSync(() => setFullOpen(true));
    // Off the button, so a held Enter key cannot go on to send.
    opened.current?.focus();
    root.current?.scrollIntoView({ block: "nearest" });
  };
  const keybinds = useMochaKeybinds();
  useCardKeys(props.isCard === true, null, (event) => {
    if (!canReply || replyOpen || !matchesKeySpec(event, keybinds.reply)) return;
    event.preventDefault();
    setReplyOpen(true);
  });
  const holdEarlyPress = (event: MouseEvent) => {
    // A slow double press can outlast the arm delay.
    if (isArmed() && event.detail <= 1) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div ref={root}>
      {fullOpen && full !== null ? (
        <div
          ref={opened}
          role="region"
          aria-label={thread.title}
          tabIndex={0}
          // These scroll the message. Home's own keys would move to another card or open the thread.
          onKeyDown={(event) => {
            if (OWN_KEYS.has(event.key)) event.stopPropagation();
          }}
          className="mt-(--mocha-space-row) max-h-80 overflow-y-auto rounded-(--control-radius) bg-background p-(--mocha-space-row) text-sm wrap-anywhere whitespace-pre-wrap text-foreground"
        >
          <MochaBroadcastText text={full} />
        </div>
      ) : (
        <Said text={props.said} isWhole={ask.isWhole} />
      )}
      {/* Under the open message too: the box scrolls, and the answer must stand beside its question. */}
      <p
        className={cn(
          "text-sm wrap-anywhere text-foreground",
          fullOpen ? "mt-(--mocha-space-row)" : "mt-(--mocha-space-mark)",
        )}
      >
        {ask.question === null ? (
          gt`${{ count: ask.count }} questions`
        ) : (
          <MochaBroadcastText text={ask.question} />
        )}
      </p>
      {sent ? (
        <p role="status" className={cn(MOCHA_LABEL, "mt-(--mocha-space-row)")}>
          <T>Sent</T>
        </p>
      ) : replyOpen ? (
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
          className="mt-(--mocha-space-row) flex flex-wrap items-center gap-(--mocha-space-row) pointer-coarse:[&>button]:min-h-11 pointer-coarse:[&>button]:min-w-11"
        >
          {(isAllShown || full !== null ? ask.replies : []).map((option) => (
            <Button
              key={option.text}
              size="xs-multiline"
              variant="outline"
              className="max-sm:pointer-coarse:grow"
              disabled={!canReply}
              onClick={() => answer(option.text)}
              aria-describedby={isAllShown ? undefined : showId}
            >
              {option.type === "yes" ? (
                <T context="a one-word answer to the agent's question">Yes</T>
              ) : option.type === "no" ? (
                <T context="a one-word answer to the agent's question">No</T>
              ) : (
                <MochaBroadcastText text={option.label} />
              )}
              {isAllShown ? null : "…"}
            </Button>
          ))}
          <button
            type="button"
            disabled={!canReply}
            onClick={() => setReplyOpen(true)}
            className={MOCHA_LINK}
          >
            <T>Reply</T>
          </button>
          {full === null ? null : (
            <button
              id={showId}
              type="button"
              aria-expanded={fullOpen}
              onClick={() => setFullOpen(!fullOpen)}
              className={MOCHA_LINK}
            >
              {fullOpen ? <T>Hide message</T> : <T>Show message</T>}
            </button>
          )}
          {ask.git.length > 0 ? (
            <span className={cn(MOCHA_LABEL, "flex items-center gap-(--mocha-space-mark)")}>
              <GitBranchIcon aria-hidden className="size-3 shrink-0" />
              {ask.git.join(", ")}
            </span>
          ) : null}
          {props.isCard ? (
            <span className="ml-auto flex">
              <MochaReviewTurnButton
                compact
                threadRef={{ environmentId: thread.environmentId, threadId: thread.threadId }}
                threadTitle={thread.title}
              />
            </span>
          ) : null}
        </div>
      )}
      <ErrorLine error={message.error} />
    </div>
  );
}

function Said(props: { readonly text: string | null; readonly isWhole: boolean }) {
  if (props.text === null) return null;
  return (
    <p
      className={cn(
        "mt-(--mocha-space-mark) text-sm wrap-anywhere text-muted-foreground",
        // Beside a reply it is the whole message, so nothing of it may be cut.
        props.isWhole ? "whitespace-pre-line" : "line-clamp-2",
      )}
    >
      <MochaBroadcastText text={props.text} />
    </p>
  );
}

function useThreadBrief(thread: MochaHomeThread) {
  const text = useAtomValue(briefAtom(JSON.stringify([thread.environmentId, thread.threadId])));
  const brief = text === null ? null : (JSON.parse(text) as ThreadBrief);
  // While the thread runs or waits on a card, an answer here would land in the wrong place.
  const canAnswer = thread.status === "ready" && !thread.planReady;
  return {
    text,
    said: brief?.said ?? null,
    full: brief?.full ?? null,
    ask: canAnswer ? (brief?.ask ?? null) : null,
  };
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
  const { text, said, ask, full } = useThreadBrief(thread);
  return ask !== null ? (
    // The key is all that the row shows: any other message starts closed, and with the arm delay.
    <Ask key={text} thread={thread} ask={ask} said={said} full={full} place={props.place} />
  ) : (
    <Said text={said} isWhole={false} />
  );
}

interface AskBodyProps {
  readonly thread: MochaHomeThread;
  readonly place: number;
  readonly canOperate: boolean;
  /** For a message that did not load, or no longer asks. */
  readonly openButton: ReactNode;
}

/** The answers of a finished thread that ends on a question. Only the selected card streams it. */
export function MochaAskBody(props: AskBodyProps & { readonly selected: boolean }) {
  const gt = useGT();
  if (props.selected) return <SelectedAskBody {...props} />;
  return (
    <>
      <AskLine thread={props.thread} />
      <CardFoot>
        <CardButton disabled={!props.canOperate}>{gt`Answer`}</CardButton>
      </CardFoot>
    </>
  );
}

function AskLine({ thread }: { readonly thread: MochaHomeThread }) {
  const gt = useGT();
  if (thread.ask === null) return null;
  return (
    <ContextRow label={gt`Agent asks`}>
      <p className="wrap-anywhere">
        {thread.ask.question === null ? (
          gt`${{ count: thread.ask.count }} questions`
        ) : (
          <MochaBroadcastText text={thread.ask.question} />
        )}
      </p>
    </ContextRow>
  );
}

function SelectedAskBody(props: AskBodyProps) {
  const gt = useGT();
  const { thread } = props;
  const { text, said, ask, full } = useThreadBrief(thread);
  if (ask === null) {
    return (
      <>
        <AskLine thread={thread} />
        <CardFoot>{props.openButton}</CardFoot>
      </>
    );
  }
  return (
    <ContextRow label={gt`Agent asks`}>
      <Ask
        key={text}
        isCard
        thread={thread}
        ask={ask}
        said={said}
        full={full}
        place={props.place}
      />
    </ContextRow>
  );
}
