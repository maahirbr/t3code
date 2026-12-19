import { useAtomValue } from "@effect/atom-react";
import type {
  ApprovalResponder,
  PendingThreadRequests,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type ProviderApprovalDecision,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { useRef, useState, type ReactNode } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { cn, newMessageId } from "../lib/utils";
import { questionAttachmentDraftId } from "../questionAttachments";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { recordDecision } from "./mochaDecided";
import {
  digitOf,
  resolveNeedsYouAction,
  type NeedsYouItem,
  type NeedsYouKind,
} from "./mochaHome.logic";
import { matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { ErrorLine, MochaPlanBody, MochaQuestionBody } from "./MochaNeedsYouBodies";
import { ApprovalContext, FailedRecovery, LimitRecoveryButton } from "./MochaNeedsYouContext";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import {
  failureMessage,
  NEEDS_YOU_BUTTON,
  NEEDS_YOU_QUIET,
  APPROVE_STYLE,
  useCardKeys,
} from "./needsYouShared";

const NO_PENDING_ATOM = Atom.make<PendingThreadRequests | null>(null);

/** True while a question's composer draft holds images or files: only the thread can send those. */
function useQuestionDraftHasAttachments(
  ref: ScopedThreadRef,
  pending: PendingThreadRequests | null,
) {
  const input = pending?.userInputs.length === 1 ? pending.userInputs[0] : undefined;
  const questionId = input?.questions.length === 1 ? input.questions[0]?.id : undefined;
  return useComposerDraftStore((store) => {
    if (input === undefined || questionId === undefined) return false;
    const draft = store.getComposerDraft(
      questionAttachmentDraftId(ref.environmentId, ref.threadId, input.requestId, questionId),
    );
    return (draft?.images.length ?? 0) + (draft?.files.length ?? 0) > 0;
  });
}

/**
 * What a thread that needs you can do in place, and the approve or decline for one live approval.
 * Only approvals and questions read the thread's pending requests. Mocha's interrupt toasts share it.
 */
export function useNeedsYouApproval(ref: ScopedThreadRef, kind: NeedsYouKind) {
  const gt = useGT();
  const pending = useAtomValue(
    kind === "approval" || kind === "input"
      ? environmentThreadDetails.pendingRequestsAtom(ref)
      : NO_PENDING_ATOM,
  );
  const hasAttachments = useQuestionDraftHasAttachments(ref, pending);
  const action = resolveNeedsYouAction(kind, pending, hasAttachments);
  const canOperate = useEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const respond: ApprovalResponder = async (requestId, decision, feedback) => {
    if (action.type !== "approve" || busy || !canOperate) return undefined;
    setBusy(true);
    setError(null);
    const result = await respondToApproval({
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        requestId,
        decision,
        ...(feedback === undefined ? {} : { feedback }),
      },
    });
    setError(failureMessage(result, gt`Failed to submit approval decision.`));
    setBusy(false);
    if (result._tag === "Success") recordDecision(ref, { kind: "approval", decision });
    return result;
  };

  /** True once the decision is sent. */
  const decide = async (decision: ProviderApprovalDecision): Promise<boolean> => {
    if (action.type !== "approve") return false;
    return (await respond(action.approval.requestId, decision))?._tag === "Success";
  };

  return { action, canOperate, busy, error, decide, respond };
}

/**
 * The in-place answer for a Needs You card: approve or decline one live approval, answer one
 * question, decide a ready plan, or a one-line reply.
 */
export function useNeedsYouActions(props: {
  readonly item: NeedsYouItem;
  readonly selected: boolean;
  readonly onOpen: () => void;
  readonly now: number;
}): { readonly headerButton: ReactNode; readonly body: ReactNode } {
  const gt = useGT();
  const isMochaLook = useMochaLook() === "mocha";
  const keybinds = useMochaKeybinds();
  const { thread, kind } = props.item;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const approval = useNeedsYouApproval(ref, kind);
  const { action, canOperate, decide } = approval;
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [replyBusy, setBusy] = useState(false);
  const [replyError, setError] = useState<string | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState<{ readonly requestId: string; readonly index: number }>();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const replyRef = useRef<HTMLInputElement>(null);
  const canReply = action.type === "message";
  // A card either approves or replies, so one busy flag and one error line serve both.
  const busy = approval.busy || replyBusy;
  const error = approval.error ?? replyError;

  const options = action.type === "approve" ? (action.approval.options ?? []) : [];
  const pickedIndex =
    action.type === "approve" && picked?.requestId === action.approval.requestId
      ? picked.index
      : options.findIndex((option) => option.decision === "accept");
  const pickedOption = options[pickedIndex];
  // Selecting the card again must not reopen the form: it takes focus, and Enter would decline.
  if (!props.selected && reasonFor !== null) setReasonFor(null);
  const reasonOpen =
    props.selected && action.type === "approve" && reasonFor === action.approval.requestId;

  const sendMessage = async (text: string, dispatchMode: "auto" | "steer"): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode,
        createdAt: new Date().toISOString(),
      },
    });
    setError(failureMessage(result, gt`Reply not sent.`));
    setBusy(false);
    return result._tag === "Success";
  };

  const sendReply = async () => {
    const text = draft.trim();
    if (text === "" || busy || !canOperate) return;
    if (await sendMessage(text, "auto")) {
      recordDecision(ref, { kind: "reply", decision: "sent" });
      setDraft("");
      setReplyOpen(false);
    }
  };

  const openReply = () => {
    setReplyOpen(true);
    // The field mounts on this render; focus it once it exists.
    requestAnimationFrame(() => replyRef.current?.focus());
  };

  const armKey = action.type === "approve" ? action.approval.requestId : null;
  // Closing the reason re-arms the delay, so keys typed into it cannot approve.
  useCardKeys(props.selected, reasonOpen ? null : armKey, (event, armed) => {
    if (action.type === "approve") {
      if (reasonOpen) return;
      const digit = digitOf(event.key);
      if (digit !== null && !event.metaKey && !event.ctrlKey && !event.altKey) {
        // Digits pick a provider option; they never send it.
        if (options[digit - 1] === undefined) return;
        event.preventDefault();
        setPicked({ requestId: action.approval.requestId, index: digit - 1 });
      } else if (matchesKeySpec(event, keybinds.approve)) {
        event.preventDefault();
        if (armed) void decide(pickedOption?.decision ?? "accept");
      } else if (matchesKeySpec(event, keybinds.decline)) {
        event.preventDefault();
        if (armed) void decide("decline");
      }
    } else if (canReply && matchesKeySpec(event, keybinds.reply)) {
      event.preventDefault();
      openReply();
    }
  });

  const headerButton = (
    <>
      {kind === "limited" ? (
        <LimitRecoveryButton thread={thread} now={props.now} canOperate={canOperate} />
      ) : null}
      {kind === "failed" && props.selected ? (
        <FailedRecovery thread={thread} canOperate={canOperate} />
      ) : null}
      {canReply && !replyOpen ? (
        <button
          type="button"
          onClick={openReply}
          disabled={!canOperate}
          className={NEEDS_YOU_QUIET}
        >
          <T>Reply</T>
        </button>
      ) : null}
    </>
  );

  const errorLine = error === null ? null : <ErrorLine error={error} />;

  if (kind === "plan") {
    return {
      headerButton: null,
      body: props.selected ? (
        <MochaPlanBody thread={thread} canOperate={canOperate} onOpen={props.onOpen} />
      ) : null,
    };
  }

  if (action.type === "question") {
    return {
      headerButton: null,
      body: (
        <MochaQuestionBody
          key={action.input.requestId}
          thread={thread}
          input={action.input}
          question={action.question}
          selected={props.selected}
          canOperate={canOperate}
        />
      ),
    };
  }

  if (action.type === "approve") {
    return {
      headerButton,
      body: (
        <div className="mt-(--mocha-space-body)">
          {props.selected ? (
            <ApprovalContext
              key={action.approval.requestId}
              thread={thread}
              approval={action.approval}
              picked={pickedOption ?? null}
              canOperate={canOperate}
              respond={approval.respond}
              steer={(text) => sendMessage(text, "steer")}
              reasonOpen={reasonOpen}
              onReasonOpenChange={(open) => {
                // A slow decline can close its form after the next request opened one of its own.
                const { requestId } = action.approval;
                setReasonFor((current) =>
                  open ? requestId : current === requestId ? null : current,
                );
              }}
            />
          ) : null}
          {reasonOpen ? null : (
            <div className="mt-(--mocha-space-row) flex items-center justify-end gap-(--mocha-space-row) max-sm:flex-wrap">
              <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground max-sm:basis-full max-sm:empty:hidden max-sm:wrap-anywhere max-sm:whitespace-normal">
                {props.selected ? null : <MochaBroadcastText text={action.preview} />}
              </p>
              <button
                type="button"
                disabled={busy || !canOperate}
                onClick={() => void decide("decline")}
                data-mocha-key=""
                className={NEEDS_YOU_QUIET}
              >
                <T context="verb, response to an approval request">Decline</T>
              </button>
              <button
                type="button"
                disabled={busy || !canOperate}
                onClick={() => void decide(pickedOption?.decision ?? "accept")}
                className={cn(
                  MOCHA_MONO_LABEL,
                  NEEDS_YOU_BUTTON,
                  "hover:opacity-90",
                  !isMochaLook && "bg-primary text-primary-foreground",
                )}
                data-mocha-approve=""
                aria-busy={approval.busy || undefined}
                style={isMochaLook ? APPROVE_STYLE : undefined}
              >
                {pickedOption ? (
                  <MochaBroadcastText text={pickedOption.label} />
                ) : (
                  <T context="verb, response to an approval request">Approve</T>
                )}
              </button>
            </div>
          )}
          {options.length > 0 && !reasonOpen ? (
            <div
              role="radiogroup"
              aria-label={gt`Approval options`}
              className="mt-(--mocha-space-mark) flex flex-wrap gap-(--mocha-space-mark)"
            >
              {options.map((option, index) => (
                <button
                  key={option.decision}
                  type="button"
                  role="radio"
                  aria-checked={index === pickedIndex}
                  aria-description={option.warning}
                  disabled={busy || !canOperate}
                  onClick={() => setPicked({ requestId: action.approval.requestId, index })}
                  className={cn(
                    MOCHA_MONO_LABEL,
                    NEEDS_YOU_BUTTON,
                    "ring-1 ring-inset ring-border hover:text-foreground",
                    index === pickedIndex && "text-foreground ring-foreground/40",
                  )}
                >
                  {index < 9 ? `${index + 1} ` : ""}
                  <MochaBroadcastText text={option.label} />
                  {option.warning ? " !" : ""}
                </button>
              ))}
            </div>
          ) : null}
          {pickedOption?.warning && !props.selected ? (
            <p className="mt-(--mocha-space-mark) text-xs text-warning">
              <MochaBroadcastText text={pickedOption.warning} />
            </p>
          ) : null}
          {errorLine}
        </div>
      ),
    };
  }

  if (!canReply || !replyOpen) {
    return { headerButton, body: errorLine === null ? null : <div>{errorLine}</div> };
  }

  return {
    headerButton,
    body: (
      <div className="mt-(--mocha-space-body)">
        <form
          className="flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) bg-background px-(--mocha-space-body) focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70"
          onSubmit={(event) => {
            event.preventDefault();
            void sendReply();
          }}
        >
          <input
            ref={replyRef}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              setReplyOpen(false);
            }}
            placeholder={gt`Reply to the thread…`}
            aria-label={gt`Reply to ${{ title: thread.title }}`}
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-placeholder"
          />
          <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>{busy ? gt`Sending` : "↵"}</span>
        </form>
        {errorLine}
      </div>
    ),
  };
}
