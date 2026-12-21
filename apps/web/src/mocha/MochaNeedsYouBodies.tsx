import { useAtomValue } from "@effect/atom-react";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  seedUserInputDraftAnswers,
  userInputDraftKey,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import ChatMarkdown from "../components/ChatMarkdown";
import { toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { cn, newMessageId, randomUUID } from "../lib/utils";
import {
  buildCollapsedProposedPlanPreviewMarkdown,
  buildProposedPlanMarkdownFilename,
  PLAN_IMPLEMENTATION_PROMPT_PREFIX,
} from "../proposedPlan";
import { usePendingUserInputAnswers } from "../questionAttachments";
import { buildFileReviewComment } from "../reviewCommentContext";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { mochaBroadcastText, useMochaBroadcastText } from "./mochaBroadcast";
import { recordDecision } from "./mochaDecided";
import { activeProposedPlan, wrongQuestionAnswer } from "./mochaDecision.logic";
import { digitOf, questionOptionValue, type MochaHomeThread } from "./mochaHome.logic";
import { matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { NeedsYouNoteForm } from "./MochaNeedsYouContext";
import { CardButton, CardChoice, CardFoot, ContextRow, ErrorLine } from "./MochaCardParts";
import { MOCHA_FIELD, MOCHA_INPUT, MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import { failureMessage, useCardKeys } from "./needsYouShared";

type Question = ThreadPendingUserInput["questions"][number];

const EMPTY_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};

/**
 * One question answered on the card. The draft lives in the composer's question store, so a
 * choice made here is still there when the thread opens, and the other way round.
 */
export function MochaQuestionBody(props: {
  readonly thread: MochaHomeThread;
  readonly input: ThreadPendingUserInput;
  readonly question: Question;
  readonly selected: boolean;
  readonly canOperate: boolean;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const { thread, input, question } = props;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const draftKey = userInputDraftKey(thread.environmentId, thread.threadId, input.requestId);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? EMPTY_DRAFTS);
  const drafts = seedUserInputDraftAnswers([question], stored);
  const draft = drafts[question.id];
  const answers = buildPendingUserInputAnswers([question], drafts);
  const respondToUserInput = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const customRef = useRef<HTMLInputElement>(null);
  const questionText = useMochaBroadcastText(question.question);
  const allowsCustom = question.allowCustomAnswer !== false;

  const write = (next: PendingUserInputDraftAnswer) =>
    usePendingUserInputAnswers.setState((existing) => ({
      ...existing,
      [draftKey]: { ...existing[draftKey], [question.id]: next },
    }));
  const toggle = (value: string) =>
    write(togglePendingUserInputOptionSelection(question, draft, value));

  // Only a choice the agent offered can be the wrong one. A bare text field may be a form value.
  const wrongAnswers = (text: string) =>
    question.options.length === 0
      ? null
      : buildPendingUserInputAnswers([question], {
          [question.id]: setPendingUserInputCustomAnswer(question, undefined, text),
        });
  const canSayWrong = allowsCustom && wrongAnswers(wrongQuestionAnswer("")) !== null;
  const [wrongOpen, setWrongOpen] = useState(false);
  const [note, setNote] = useState("");

  const submit = async (
    sent: ReturnType<typeof buildPendingUserInputAnswers> = answers,
    decision: "sent" | "wrong" = "sent",
  ) => {
    if (sent === null || busy || !props.canOperate) return;
    setBusy(true);
    setError(null);
    const result = await respondToUserInput({
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, requestId: input.requestId, answers: sent },
    });
    setError(failureMessage(result, gt`Failed to submit user input.`));
    setBusy(false);
    if (result._tag === "Success") recordDecision(thread, { kind: "answer", decision });
  };

  useCardKeys(props.selected, input.requestId, (event, armed) => {
    const digit = digitOf(event.key);
    if (digit !== null && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Digits choose; only the approve key sends.
      const value = questionOptionValue(question, digit);
      if (value === null) return;
      event.preventDefault();
      toggle(value);
    } else if (wrongOpen) {
      // The note replaces the answer row, so the keys for that row must not send an answer.
      return;
    } else if (matchesKeySpec(event, keybinds.approve)) {
      event.preventDefault();
      if (armed) void submit();
    } else if (allowsCustom && matchesKeySpec(event, keybinds.reply)) {
      event.preventDefault();
      customRef.current?.focus();
    }
  });

  return (
    <>
      <ContextRow label={gt`Agent asks`}>
        <p className="wrap-anywhere">{questionText}</p>
      </ContextRow>
      {question.options.length > 0 ? (
        <div
          role={question.multiSelect ? "group" : "radiogroup"}
          aria-label={questionText}
          className="mt-(--mocha-space-body) grid gap-(--mocha-space-mark)"
        >
          {question.options.map((option, index) => {
            const value = option.value ?? option.label;
            return (
              <div key={value}>
                <CardChoice
                  multi={question.multiSelect === true}
                  checked={isPendingUserInputOptionSelected(question, draft, value)}
                  disabled={busy || !props.canOperate}
                  digit={index + 1}
                  label={option.label}
                  onPick={() => toggle(value)}
                />
                {props.selected && option.preview ? (
                  <div data-mocha-broadcast-cover="" className="ps-7 pt-1">
                    <ChatMarkdown
                      text={option.preview}
                      cwd={thread.worktreePath ?? thread.projectRoot ?? undefined}
                      threadRef={ref}
                      lineBreaks
                      className="pb-1 text-xs text-muted-foreground"
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {wrongOpen ? (
        <>
          <p className="mt-(--mocha-space-body) text-xs text-muted-foreground">
            {gt`The agent restates your goal, lists what it assumed and asks again.`}
          </p>
          <NeedsYouNoteForm
            optional
            value={note}
            busy={busy}
            canSend={props.canOperate}
            placeholder={gt`What did it miss? Optional…`}
            label={gt`What the question missed`}
            send={gt`Ask it to rephrase`}
            onChange={setNote}
            onSend={() => void submit(wrongAnswers(wrongQuestionAnswer(note)), "wrong")}
            onClose={() => setWrongOpen(false)}
          />
        </>
      ) : props.selected ? (
        <>
          {allowsCustom ? (
            <form
              className={cn(MOCHA_FIELD, "mt-(--mocha-space-row)")}
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <input
                ref={customRef}
                data-mocha-sensitive=""
                value={draft?.customAnswer ?? ""}
                readOnly={busy}
                onChange={(event) =>
                  write(setPendingUserInputCustomAnswer(question, draft, event.currentTarget.value))
                }
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  event.currentTarget.blur();
                }}
                placeholder={question.options.length > 0 ? gt`Or type an answer…` : gt`Answer…`}
                aria-label={gt`Answer the question`}
                className={MOCHA_INPUT}
              />
            </form>
          ) : null}
          <CardFoot
            link={
              canSayWrong ? (
                <button
                  type="button"
                  disabled={busy || !props.canOperate}
                  onClick={() => setWrongOpen(true)}
                  className={MOCHA_LINK}
                >
                  {gt`Ask it to rephrase`}
                </button>
              ) : null
            }
          >
            <CardButton
              filled
              goes
              disabled={answers === null || busy || !props.canOperate}
              aria-busy={busy || undefined}
              onClick={() => void submit()}
            >
              {busy ? gt`Sending` : gt`Send answer`}
            </CardButton>
          </CardFoot>
        </>
      ) : question.options.length === 0 ? (
        <CardFoot>
          <CardButton disabled={!props.canOperate}>{gt`Answer`}</CardButton>
        </CardFoot>
      ) : null}
      <ErrorLine error={error} />
    </>
  );
}

/**
 * A ready plan, decided on the card: implement it, edit it in the composer, ask for a change, or
 * hold a comment for the next message. Mounted only on the selected card, so only one plan-mode
 * thread's detail streams at a time.
 */
export function MochaPlanBody(props: {
  readonly thread: MochaHomeThread;
  readonly canOperate: boolean;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const { thread } = props;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const structure = useAtomValue(environmentThreadDetails.quietThreadAtom(ref));
  const plan = activeProposedPlan(structure?.projection ?? null);
  const setInteractionMode = useOrchestrationCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [expanded, setExpanded] = useState(false);
  const [comment, setComment] = useState("");
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commentRef = useRef<HTMLInputElement>(null);

  const send = async (text: string, mode: "default" | "plan") => {
    if (plan === null || busy || !props.canOperate) return false;
    setBusy(true);
    setError(null);
    const switching = mode !== thread.interactionMode;
    if (switching) {
      const switched = await setInteractionMode({
        environmentId: thread.environmentId,
        input: { threadId: thread.threadId, interactionMode: mode },
      });
      const failed = failureMessage(switched, gt`Message not sent.`);
      if (switched._tag !== "Success") {
        setError(failed);
        setBusy(false);
        return false;
      }
    }
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: mode,
        ...(mode === "default"
          ? { sourceProposedPlan: { threadId: thread.threadId, planId: plan.planId } }
          : {}),
        createdAt: new Date().toISOString(),
      },
    });
    const failed = failureMessage(result, gt`Message not sent.`);
    setError(failed);
    setBusy(false);
    if (result._tag !== "Success") {
      if (switching) {
        // The switch alone can move the card off Home, so the error goes to a toast too.
        await setInteractionMode({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId, interactionMode: thread.interactionMode },
        });
        toastManager.add({
          type: "error",
          title: mochaBroadcastText(failed ?? gt`Message not sent.`),
          description: mochaBroadcastText(thread.title),
        });
      }
      return false;
    }
    recordDecision(ref, { kind: "plan", decision: mode === "plan" ? "refine" : "implement" });
    return true;
  };

  const implement = () => {
    if (plan !== null) void send(`${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${plan.markdown}`, "default");
  };
  const edit = () => {
    if (plan === null) return;
    const store = useComposerDraftStore.getState();
    const current = store.getComposerDraft(ref)?.prompt ?? "";
    const text = `${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${plan.markdown}`;
    store.setPrompt(ref, current.trim() === "" ? text : `${current}\n\n${text}`);
    // The plan goes out as an implementation, so the composer leaves plan mode.
    store.setInteractionMode(ref, "default");
    props.onOpen();
  };
  const refine = async () => {
    const text = comment.trim();
    if (text === "") return;
    if (await send(text, "plan")) setComment("");
  };
  const hold = () => {
    const text = comment.trim();
    if (plan === null || text === "") return;
    useComposerDraftStore.getState().addReviewComment(
      ref,
      buildFileReviewComment({
        id: randomUUID(),
        filePath: buildProposedPlanMarkdownFilename(plan.markdown),
        startLine: 1,
        endLine: 1,
        text,
        contents: plan.markdown,
      }),
      { insertAtCaret: false },
    );
    setComment("");
    setHeld(true);
  };

  useCardKeys(true, plan?.planId ?? null, (event, armed) => {
    if (matchesKeySpec(event, keybinds.approve)) {
      event.preventDefault();
      if (armed) implement();
    } else if (matchesKeySpec(event, keybinds.editPlan)) {
      event.preventDefault();
      edit();
    } else if (matchesKeySpec(event, keybinds.reply)) {
      event.preventDefault();
      commentRef.current?.focus();
    }
  });

  if (plan === null) {
    return (
      <>
        <p className={cn(MOCHA_LABEL, "mt-(--mocha-space-body)")}>
          {structure === null ? gt`Loading the plan…` : gt`Open the thread to read this plan.`}
        </p>
        {structure === null ? null : (
          <CardFoot>
            <CardButton filled onClick={props.onOpen}>{gt`Open thread`}</CardButton>
          </CardFoot>
        )}
      </>
    );
  }

  return (
    <>
      <div
        data-mocha-broadcast-cover=""
        className="mt-(--mocha-space-body) max-h-80 min-w-0 overflow-y-auto"
      >
        <ChatMarkdown
          text={
            expanded
              ? plan.markdown
              : buildCollapsedProposedPlanPreviewMarkdown(plan.markdown, { maxLines: 6 })
          }
          cwd={thread.worktreePath ?? thread.projectRoot ?? undefined}
          threadRef={ref}
          className="text-sm"
        />
      </div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className={cn(MOCHA_LINK, "mt-(--mocha-space-mark)")}
      >
        {expanded ? gt`Show less` : gt`Show the whole plan`}
      </button>
      <form
        className={cn(MOCHA_FIELD, "mt-(--mocha-space-row)")}
        onSubmit={(event) => {
          event.preventDefault();
          void refine();
        }}
      >
        <input
          ref={commentRef}
          value={comment}
          readOnly={busy}
          onChange={(event) => {
            setComment(event.currentTarget.value);
            setHeld(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
          placeholder={gt`Ask for a change to the plan…`}
          aria-label={gt`Comment on the plan`}
          className={MOCHA_INPUT}
        />
        {comment.trim() === "" ? null : (
          <>
            <button type="button" onClick={hold} className={MOCHA_LINK}>
              {gt`Hold for next message`}
            </button>
            <button type="submit" disabled={busy || !props.canOperate} className={MOCHA_LINK}>
              {gt`Send`}
            </button>
          </>
        )}
      </form>
      {held ? (
        <p role="status" className={cn(MOCHA_LABEL, "mt-(--mocha-space-mark)")}>
          {gt`Held for the next message.`}
        </p>
      ) : null}
      <CardFoot>
        <CardButton disabled={busy} onClick={edit}>{gt`Edit in composer`}</CardButton>
        <CardButton
          filled
          goes
          disabled={busy || !props.canOperate}
          aria-busy={busy || undefined}
          onClick={implement}
        >
          {busy ? gt`Sending` : gt`Implement`}
        </CardButton>
      </CardFoot>
      <ErrorLine error={error} />
    </>
  );
}
