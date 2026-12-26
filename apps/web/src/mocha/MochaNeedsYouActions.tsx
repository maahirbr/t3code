import { useAtomValue } from "@effect/atom-react";
import type {
  ApprovalResponder,
  PendingThreadRequests,
} from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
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
import { canApproveFromPreview, previewShowsWhole } from "./mochaNotify.logic";
import { CardButton, CardChoice, CardFoot, ErrorLine } from "./MochaCardParts";
import { MochaPlanBody, MochaQuestionBody, QuestionLine } from "./MochaNeedsYouBodies";
import {
  ApprovalContext,
  ApprovalPreview,
  FailedRecovery,
  LimitRecoveryButton,
  NeedsYouNoteForm,
} from "./MochaNeedsYouContext";
import { MOCHA_LINK } from "./MochaSectionLabel";
import { MochaAskBody } from "./MochaThreadBrief";
import { failureMessage, useCardKeys } from "./needsYouShared";
import { useThreadMessage } from "./useThreadMessage";

const NO_PENDING_ATOM = Atom.make<PendingThreadRequests | null>(null);

/** True while a question's composer draft holds images, files or thread links: only the thread can send those. */
function useQuestionDraftHasAttachments(
  ref: ScopedThreadRef,
  pending: PendingThreadRequests | null,
) {
  const input = pending?.userInputs.length === 1 ? pending.userInputs[0] : undefined;
  return useComposerDraftStore(
    (store) =>
      input !== undefined &&
      input.questions.some((question) => {
        const draft = store.getComposerDraft(
          questionAttachmentDraftId(ref.environmentId, ref.threadId, input.requestId, question.id),
        );
        return (
          (draft?.images.length ?? 0) +
            (draft?.files.length ?? 0) +
            (draft?.threadContexts.length ?? 0) >
          0
        );
      }),
  );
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

  /** What the agent asks, also when only the thread can answer it. */
  const questions = kind === "input" ? (pending?.userInputs[0]?.questions ?? []) : [];

  return { action, canOperate, busy, error, decide, respond, questions };
}

interface NeedsYouActionsProps {
  readonly item: NeedsYouItem;
  readonly selected: boolean;
  readonly onOpen: () => void;
  readonly now: number;
  readonly place: number;
}

/**
 * The in-place answer for a Needs You card: approve or decline one live approval, answer its
 * questions, decide a ready plan, or a one-line reply. A click on an unselected card's button also
 * selects the card, so a button that only opens more of it needs no handler of its own.
 */
export function useNeedsYouActions(props: NeedsYouActionsProps): {
  /** Names the request these buttons answer, so a press meant for the last one can be held. */
  readonly requestKey: string;
  readonly actions: ReactNode;
} {
  const ref = {
    environmentId: props.item.thread.environmentId,
    threadId: props.item.thread.threadId,
  };
  const approval = useNeedsYouApproval(ref, props.item.kind);
  const { action } = approval;
  const requestKey =
    action.type === "approve"
      ? action.approval.requestId
      : action.type === "question"
        ? action.input.requestId
        : props.item.thread.waitingSince;
  return { requestKey, actions: useActionsNode(props, approval) };
}

function useActionsNode(
  props: NeedsYouActionsProps,
  approval: ReturnType<typeof useNeedsYouApproval>,
): ReactNode {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const { thread, kind } = props.item;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const { action, canOperate, decide } = approval;
  const message = useThreadMessage(thread);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState<{ readonly requestId: string; readonly index: number }>();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const canReply = action.type === "message";
  // A card either approves or replies, so one busy flag and one error line serve both.
  const busy = approval.busy || message.busy;
  const error = approval.error ?? message.error;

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

  const sendReply = async () => {
    const text = draft.trim();
    if (text === "" || busy || !canOperate) return;
    if (await message.send(text, "auto")) {
      recordDecision(ref, { kind: "reply", decision: "sent" });
      setDraft("");
      setReplyOpen(false);
    }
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
      setReplyOpen(true);
    }
  });

  const errorLine = <ErrorLine error={error} />;
  const openButton = (
    <CardButton filled={props.selected} onClick={props.onOpen}>
      <T>Open thread</T>
    </CardButton>
  );

  if (kind === "plan") {
    if (props.selected) {
      return <MochaPlanBody thread={thread} canOperate={canOperate} onOpen={props.onOpen} />;
    }
    return (
      <CardFoot>
        <CardButton>
          <T>Show plan</T>
        </CardButton>
      </CardFoot>
    );
  }

  if (kind === "ask") {
    return (
      <MochaAskBody
        thread={thread}
        selected={props.selected}
        place={props.place}
        canOperate={canOperate}
        openButton={openButton}
      />
    );
  }

  if (action.type === "question") {
    return (
      <MochaQuestionBody
        key={action.input.requestId}
        thread={thread}
        input={action.input}
        selected={props.selected}
        canOperate={canOperate}
      />
    );
  }

  if (action.type === "approve") {
    const { requestId } = action.approval;
    if (!props.selected && !canApproveFromPreview(action.approval, action.preview)) {
      return (
        <>
          <ApprovalPreview
            approval={action.approval}
            preview={action.preview}
            isWhole={previewShowsWhole(
              action.approval.detail || action.approval.requestKind,
              action.preview,
            )}
          />
          <CardFoot>
            <CardButton>
              <T context="verb, opens the full request before you approve it">Review</T>
            </CardButton>
          </CardFoot>
          {errorLine}
        </>
      );
    }
    return (
      <>
        {props.selected ? (
          <ApprovalContext
            key={requestId}
            thread={thread}
            approval={action.approval}
            picked={pickedOption ?? null}
            canOperate={canOperate}
            respond={approval.respond}
            steer={(text) => message.send(text, "steer")}
            reasonOpen={reasonOpen}
            onReasonOpenChange={(open) =>
              // A slow decline can close its form after the next request opened one of its own.
              setReasonFor((current) => (open ? requestId : current === requestId ? null : current))
            }
          />
        ) : (
          <ApprovalPreview approval={action.approval} preview={action.preview} isWhole />
        )}
        {props.selected && options.length > 0 && !reasonOpen ? (
          <div
            role="radiogroup"
            aria-label={gt`Approval options`}
            className="mt-(--mocha-space-body) grid gap-(--mocha-space-mark)"
          >
            {options.map((option, index) => (
              <CardChoice
                key={option.decision}
                multi={false}
                checked={index === pickedIndex}
                disabled={busy || !canOperate}
                digit={index + 1}
                label={option.label}
                description={option.warning}
                onPick={() => setPicked({ requestId, index })}
              />
            ))}
          </div>
        ) : null}
        {pickedOption?.warning && !props.selected ? (
          <p className="mt-(--mocha-space-row) text-xs text-warning-foreground">
            <MochaBroadcastText text={pickedOption.warning} />
          </p>
        ) : null}
        {reasonOpen ? null : (
          <CardFoot
            link={
              props.selected ? (
                <button
                  type="button"
                  disabled={busy || !canOperate}
                  onClick={() => setReasonFor(requestId)}
                  className={MOCHA_LINK}
                >
                  <T>Decline with a reason</T>
                </button>
              ) : null
            }
          >
            <CardButton disabled={busy || !canOperate} onClick={() => void decide("decline")}>
              <T context="verb, response to an approval request">Decline</T>
            </CardButton>
            <CardButton
              filled={props.selected}
              goes
              disabled={busy || !canOperate}
              aria-busy={approval.busy || undefined}
              onClick={() => void decide(pickedOption?.decision ?? "accept")}
            >
              {pickedOption ? (
                <MochaBroadcastText text={pickedOption.label} />
              ) : (
                <T context="verb, response to an approval request">Approve</T>
              )}
            </CardButton>
          </CardFoot>
        )}
        {errorLine}
      </>
    );
  }

  if (!canReply) {
    return (
      <>
        {approval.questions.length > 0 ? (
          <QuestionLine questions={approval.questions} index={0} />
        ) : null}
        <CardFoot>{openButton}</CardFoot>
      </>
    );
  }

  if (replyOpen) {
    return (
      <>
        <NeedsYouNoteForm
          value={draft}
          busy={busy}
          canSend={canOperate}
          placeholder={gt`Reply to the thread…`}
          label={gt`Reply to ${{ title: thread.title }}`}
          send={gt`Send`}
          onChange={setDraft}
          onSend={() => void sendReply()}
          onClose={() => setReplyOpen(false)}
        />
        {errorLine}
      </>
    );
  }

  return (
    <>
      <CardFoot>
        <CardButton disabled={!canOperate} onClick={() => setReplyOpen(true)}>
          <T>Reply</T>
        </CardButton>
        {kind === "limited" ? (
          <LimitRecoveryButton
            thread={thread}
            now={props.now}
            selected={props.selected}
            canOperate={canOperate}
          />
        ) : null}
        {kind === "failed" && props.selected ? (
          <FailedRecovery thread={thread} canOperate={canOperate} />
        ) : null}
      </CardFoot>
      {errorLine}
    </>
  );
}
