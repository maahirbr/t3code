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
import { activeProposedPlan } from "./mochaDecision.logic";
import { digitOf, questionOptionValue, type MochaHomeThread } from "./mochaHome.logic";
import { matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { failureMessage, NEEDS_YOU_BUTTON, SIM_APPROVE, useCardKeys } from "./needsYouShared";

type Question = ThreadPendingUserInput["questions"][number];

const EMPTY_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};
const FIELD =
  "flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) bg-background px-(--mocha-space-body) focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70";
const INPUT =
  "min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-placeholder";
const QUIET = cn(MOCHA_MONO_LABEL, NEEDS_YOU_BUTTON, "hover:bg-accent hover:text-foreground");

function PrimaryButton(props: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const sim = useMochaLook() === "sim";
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        MOCHA_MONO_LABEL,
        NEEDS_YOU_BUTTON,
        "hover:opacity-90",
        !sim && "bg-primary text-primary-foreground",
      )}
      style={sim ? SIM_APPROVE : undefined}
    >
      {props.label}
    </button>
  );
}

function ErrorLine({ error }: { readonly error: string | null }) {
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

  const submit = async () => {
    if (answers === null || busy || !props.canOperate) return;
    setBusy(true);
    setError(null);
    const result = await respondToUserInput({
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, requestId: input.requestId, answers },
    });
    setError(failureMessage(result, gt`Failed to submit user input.`));
    setBusy(false);
    if (result._tag === "Success") recordDecision(thread, { kind: "answer", decision: "sent" });
  };

  useCardKeys(props.selected, input.requestId, (event, armed) => {
    const digit = digitOf(event.key);
    if (digit !== null && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Digits choose; only the approve key sends.
      const value = questionOptionValue(question, digit);
      if (value === null) return;
      event.preventDefault();
      toggle(value);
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
      <div className="flex items-center gap-(--mocha-space-row)">
        {allowsCustom ? (
          <form
            className={cn(FIELD, "min-w-0 flex-1")}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <input
              ref={customRef}
              data-mocha-sensitive=""
              value={draft?.customAnswer ?? ""}
              disabled={busy}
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
              className={INPUT}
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
    // Keep what was already typed: the plan goes after it.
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
          className={QUIET}
        >
          {expanded ? gt`Show less` : gt`Show the whole plan`}
        </button>
        <div className="flex-1" />
        <button type="button" disabled={busy} onClick={edit} className={QUIET}>
          {gt`Edit in composer`}
        </button>
        <PrimaryButton
          label={busy ? gt`Sending` : gt`Implement · sends a message`}
          disabled={busy || !props.canOperate}
          onClick={implement}
        />
      </div>
      <form
        className={FIELD}
        onSubmit={(event) => {
          event.preventDefault();
          void refine();
        }}
      >
        <input
          ref={commentRef}
          value={comment}
          disabled={busy}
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
          className={INPUT}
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
