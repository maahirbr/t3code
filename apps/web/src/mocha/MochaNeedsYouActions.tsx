import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type ProviderApprovalDecision,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { cn, newMessageId } from "../lib/utils";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  isTypingTarget,
  resolveNeedsYouAction,
  type NeedsYouItem,
  type NeedsYouKind,
} from "./mochaHome.logic";
import { isMochaKeybindsOpen, matchesKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";

// HEX x Sim: Opus green marks the one actionable press on the card.
export const SIM_APPROVE = { backgroundColor: "#14e900", color: "#0a0a0a" } as const;
const NO_PENDING_ATOM = Atom.make<PendingThreadRequests | null>(null);

const BUTTON =
  "cursor-pointer rounded-(--control-radius) px-(--mocha-space-row) py-(--mocha-space-mark) outline-none transition-colors duration-200 ease-out focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function failureMessage<A, E>(result: AtomCommandResult<A, E>, fallback: string): string | null {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return null;
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : fallback;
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
  const action = resolveNeedsYouAction(kind, pending);
  const canOperate = useEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** True once the decision is sent. */
  const decide = async (decision: ProviderApprovalDecision): Promise<boolean> => {
    if (action.type !== "approve" || busy || !canOperate) return false;
    setBusy(true);
    setError(null);
    const result = await respondToApproval({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, requestId: action.approval.requestId, decision },
    });
    setError(failureMessage(result, gt`Failed to submit approval decision.`));
    setBusy(false);
    return result._tag === "Success";
  };

  return { action, canOperate, busy, error, decide };
}

/**
 * The in-place answer for a Needs You card: approve or decline one live approval, or a one-line
 * reply.
 */
export function useNeedsYouActions(props: {
  readonly item: NeedsYouItem;
  readonly selected: boolean;
}): { readonly headerButton: ReactNode; readonly body: ReactNode } {
  const gt = useGT();
  const sim = useMochaLook() === "sim";
  const keybinds = useMochaKeybinds();
  const { thread, kind } = props.item;
  const approval = useNeedsYouApproval(
    { environmentId: thread.environmentId, threadId: thread.threadId },
    kind,
  );
  const { action, canOperate, decide } = approval;
  const respondToUserInput = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [replyBusy, setBusy] = useState(false);
  const [replyError, setError] = useState<string | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const replyRef = useRef<HTMLInputElement>(null);
  const canReply = action.type === "answer" || action.type === "message";
  // A card either approves or replies, so one busy flag and one error line serve both.
  const busy = approval.busy || replyBusy;
  const error = approval.error ?? replyError;

  const sendReply = async () => {
    const text = draft.trim();
    if (text === "" || busy || !canOperate) return;
    setBusy(true);
    setError(null);
    const result =
      action.type === "answer"
        ? await respondToUserInput({
            environmentId: thread.environmentId,
            input: {
              threadId: thread.threadId,
              requestId: action.requestId,
              answers: { [action.questionId]: text },
            },
          })
        : await startTurn({
            environmentId: thread.environmentId,
            input: {
              threadId: thread.threadId,
              message: { messageId: newMessageId(), role: "user", text, attachments: [] },
              runtimeMode: thread.runtimeMode,
              interactionMode: thread.interactionMode,
              createdAt: new Date().toISOString(),
            },
          });
    const failed = failureMessage(result, gt`Reply not sent.`);
    setError(failed);
    setBusy(false);
    if (result._tag === "Success") {
      setDraft("");
      setReplyOpen(false);
    }
  };

  const openReply = () => {
    setReplyOpen(true);
    // The field mounts on this render; focus it once it exists.
    requestAnimationFrame(() => replyRef.current?.focus());
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!props.selected || event.defaultPrevented || isMochaKeybindsOpen()) return;
    if (isTypingTarget(event.target) || isCommandPaletteOpen()) return;
    if (matchesKeySpec(event, keybinds.approve) && action.type === "approve") {
      event.preventDefault();
      void decide("accept");
    } else if (matchesKeySpec(event, keybinds.reply) && canReply) {
      event.preventDefault();
      openReply();
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Approve and reply are window keys, live only while this card is mounted.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const headerButton =
    canReply && !replyOpen ? (
      <button
        type="button"
        onClick={openReply}
        disabled={!canOperate}
        className={cn(MOCHA_MONO_LABEL, BUTTON, "hover:bg-accent hover:text-foreground")}
      >
        <T>Reply</T>
      </button>
    ) : null;

  const errorLine =
    error === null ? null : (
      <p role="alert" className="mt-(--mocha-space-row) truncate text-xs text-destructive">
        {error}
      </p>
    );

  if (action.type === "approve") {
    return {
      headerButton,
      body: (
        <div className="mt-(--mocha-space-body)">
          <div className="flex items-center gap-(--mocha-space-row)">
            <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
              {action.preview}
            </p>
            <button
              type="button"
              disabled={busy || !canOperate}
              onClick={() => void decide("decline")}
              className={cn(MOCHA_MONO_LABEL, BUTTON, "hover:bg-accent hover:text-foreground")}
            >
              <T context="verb, response to an approval request">Decline</T>
            </button>
            <button
              type="button"
              disabled={busy || !canOperate}
              onClick={() => void decide("accept")}
              className={cn(
                MOCHA_MONO_LABEL,
                BUTTON,
                "hover:opacity-90",
                !sim && "bg-primary text-primary-foreground",
              )}
              style={sim ? SIM_APPROVE : undefined}
            >
              <T context="verb, response to an approval request">Approve</T>
            </button>
          </div>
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
            placeholder={action.type === "answer" ? action.question : gt`Reply to the thread…`}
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
