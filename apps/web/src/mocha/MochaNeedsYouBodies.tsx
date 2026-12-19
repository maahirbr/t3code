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
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { mochaBroadcastText, useMochaBroadcastText } from "./mochaBroadcast";
import { recordDecision } from "./mochaDecided";
import { activeProposedPlan, wrongQuestionAnswer } from "./mochaDecision.logic";
import { digitOf, questionOptionValue, type MochaHomeThread } from "./mochaHome.logic";
import { matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { NeedsYouNoteForm } from "./MochaNeedsYouContext";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import {
  failureMessage,
  NEEDS_YOU_BUTTON,
  NEEDS_YOU_FIELD,
  NEEDS_YOU_INPUT,
  NEEDS_YOU_QUIET,
  APPROVE_STYLE,
  useCardKeys,
} from "./needsYouShared";

type Question = ThreadPendingUserInput["questions"][number];

const EMPTY_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};

function PrimaryButton(props: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        MOCHA_MONO_LABEL,
        NEEDS_YOU_BUTTON,
        "hover:opacity-90",
        !isMochaLook && "bg-primary text-primary-foreground",
      )}
      data-mocha-approve=""
      style={isMochaLook ? APPROVE_STYLE : undefined}
    >
      {props.label}
    </button>
  );
}

export function ErrorLine({ error }: { readonly error: string | null }) {
  if (error === null) return null;
  return (
    <p role="alert" className="mt-(--mocha-space-row) truncate text-xs text-destructive">
      <MochaBroadcastText text={error} />
    </p>
  );
}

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
    <div className="mt-(--mocha-space-body) grid gap-(--mocha-space-mark)">
      <p className="text-xs text-foreground">{questionText}</p>
      {question.options.length > 0 ? (
        <div
          role={question.multiSelect ? "group" : "radiogroup"}
          aria-label={questionText}
          className="grid gap-(--mocha-space-mark)"
        >
          {question.options.map((option, index) => {
            const value = option.value ?? option.label;
            const checked = isPendingUserInputOptionSelected(question, draft, value);
            return (
              <div key={value}>
                <button
                  type="button"
                  role={question.multiSelect ? "checkbox" : "radio"}
                  aria-checked={checked}
                  disabled={busy || !props.canOperate}
                  onClick={() => toggle(value)}
                  className={cn(
                    NEEDS_YOU_BUTTON,
                    "flex w-full items-center gap-(--mocha-space-row) text-left text-xs hover:bg-accent",
                    checked ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <i
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 ring-1 ring-current",
                      question.multiSelect ? "rounded-xs" : "rounded-full",
                      checked && "bg-current",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <MochaBroadcastText text={option.label} />
                  </span>
                  {index < 9 ? <span className={MOCHA_MONO_LABEL}>{index + 1}</span> : null}
                </button>
                {props.selected && option.preview ? (
                  <div data-mocha-broadcast-cover="" className="ps-5">
                    <ChatMarkdown
                      text={option.preview}
                      cwd={thread.worktreePath ?? thread.projectRoot ?? undefined}
                      threadRef={ref}
                      lineBreaks
                      className="pb-1 text-xs text-foreground/70"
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
          <p className="text-xs text-muted-foreground">
            {gt`The agent restates your goal, lists what it assumed and asks again.`}
          </p>
          <NeedsYouNoteForm
            value={note}
            busy={busy}
            placeholder={gt`What did it miss? Optional…`}
            label={gt`What the question missed`}
            onChange={setNote}
            onSend={() => void submit(wrongAnswers(wrongQuestionAnswer(note)), "wrong")}
            onClose={() => setWrongOpen(false)}
          />
        </>
      ) : (
        <>
          <div className="flex items-center gap-(--mocha-space-row)">
            {allowsCustom ? (
              <form
                className={cn(NEEDS_YOU_FIELD, "min-w-0 flex-1")}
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
                    write(
                      setPendingUserInputCustomAnswer(question, draft, event.currentTarget.value),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.currentTarget.blur();
                  }}
                  placeholder={question.options.length > 0 ? gt`Or type an answer…` : gt`Answer…`}
                  aria-label={gt`Answer the question`}
                  className={NEEDS_YOU_INPUT}
                />
              </form>
            ) : (
              <div className="flex-1" />
            )}
            <PrimaryButton
              label={busy ? gt`Sending` : gt`Submit`}
              disabled={answers === null || busy || !props.canOperate}
              onClick={() => void submit()}
            />
          </div>
          {canSayWrong ? (
            <div>
              <button
                type="button"
                disabled={busy || !props.canOperate}
                onClick={() => setWrongOpen(true)}
                className={cn(NEEDS_YOU_QUIET, "-ml-(--mocha-space-row)")}
              >
                {gt`Wrong question`}
              </button>
            </div>
          ) : null}
        </>
      )}
      <ErrorLine error={error} />
    </div>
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
      <p className={cn(MOCHA_MONO_LABEL, "mt-(--mocha-space-body)")}>
        {structure === null ? gt`Loading the plan…` : gt`Open the thread to read this plan.`}
      </p>
    );
  }

  return (
    <div className="mt-(--mocha-space-body) grid gap-(--mocha-space-mark)">
      <div data-mocha-broadcast-cover="" className="max-h-80 min-w-0 overflow-y-auto">
        <ChatMarkdown
          text={
            expanded
              ? plan.markdown
              : buildCollapsedProposedPlanPreviewMarkdown(plan.markdown, { maxLines: 6 })
          }
          cwd={thread.worktreePath ?? thread.projectRoot ?? undefined}
          threadRef={ref}
          className="text-xs"
        />
      </div>
      <div className="flex flex-wrap items-center gap-(--mocha-space-row)">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={NEEDS_YOU_QUIET}
        >
          {expanded ? gt`Show less` : gt`Show the whole plan`}
        </button>
        <div className="flex-1" />
        <button type="button" disabled={busy} onClick={edit} className={NEEDS_YOU_QUIET}>
          {gt`Edit in composer`}
        </button>
        <PrimaryButton
          label={busy ? gt`Sending` : gt`Implement · sends a message`}
          disabled={busy || !props.canOperate}
          onClick={implement}
        />
      </div>
      <form
        className={NEEDS_YOU_FIELD}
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
          className={NEEDS_YOU_INPUT}
        />
        <button
          type="button"
          disabled={comment.trim() === ""}
          onClick={hold}
          className={cn(MOCHA_MONO_LABEL, "shrink-0 cursor-pointer hover:text-foreground")}
        >
          {gt`Hold plan comment`}
        </button>
        <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>↵</span>
      </form>
      {held ? <p className={MOCHA_MONO_LABEL}>{gt`Held for the next message.`}</p> : null}
      <ErrorLine error={error} />
    </div>
  );
}
