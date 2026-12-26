import { useAtomValue } from "@effect/atom-react";
import { deriveResumableRunId } from "@t3tools/client-runtime/state/thread-execution";
import {
  fullAccessOverrideExplanation,
  sendApprovalFeedback,
  type ApprovalResponder,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { cn, newMessageId } from "../lib/utils";
import { useTurnItemDetail } from "../state/queries";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { recordDecision } from "./mochaDecided";
import { useMochaBroadcastText } from "./mochaBroadcast";
import {
  approvalFileChanges,
  lastAssistantLine,
  lastUserReply,
  lastUserRequest,
  limitToggle,
  RETRY_PROMPT,
  type LimitToggle,
} from "./mochaDecision.logic";
import type { MochaHomeThread, NeedsYouKind } from "./mochaHome.logic";
import { CardButton, ContextRow } from "./MochaCardParts";
import { MOCHA_FIELD, MOCHA_INPUT, MOCHA_LINK } from "./MochaSectionLabel";
import { failureMessage } from "./needsYouShared";

// The full thread only re-renders the card when the line read from it changes.
export const threadLineFamily = (
  read: (turnItems: ReadonlyArray<OrchestrationV2TurnItem>) => string | null,
) =>
  Atom.family((key: string) => {
    const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
    return Atom.make((get) => {
      const thread = get(environmentThreadDetails.threadAtom({ environmentId, threadId }));
      return thread === null ? null : read(thread.projection.turnItems);
    }).pipe(Atom.setIdleTTL(0));
  });
const lastLineAtom = threadLineFamily(lastAssistantLine);
const lastRequestAtom = threadLineFamily(lastUserRequest);
const lastReplyAtom = threadLineFamily(lastUserReply);

interface LineProps {
  readonly thread: MochaHomeThread;
  /** The selected card has room for the whole text. */
  readonly selected: boolean;
}

/** The request the thread works on, so a question is read next to the goal it serves. */
function YouAsked(props: LineProps) {
  const gt = useGT();
  const text = useAtomValue(
    lastRequestAtom(JSON.stringify([props.thread.environmentId, props.thread.threadId])),
  );
  if (text === null || text === props.thread.title) return null;
  return (
    <ContextRow label={gt`You asked`}>
      <p className={cn("wrap-anywhere", props.selected ? "line-clamp-6" : "line-clamp-2")}>
        <MochaBroadcastText text={text} />
      </p>
    </ContextRow>
  );
}

/** The person's last word since the request, so a second ask does not look like the first. */
function YouSaid(props: LineProps) {
  const gt = useGT();
  const text = useAtomValue(
    lastReplyAtom(JSON.stringify([props.thread.environmentId, props.thread.threadId])),
  );
  if (text === null) return null;
  return (
    <ContextRow label={gt`You said`}>
      <p className={cn("wrap-anywhere", props.selected ? "line-clamp-6" : "line-clamp-2")}>
        <MochaBroadcastText text={text} />
      </p>
    </ContextRow>
  );
}

/** The agent's last line, read only where the card already holds the thread's detail. */
function AgentLastLine(props: LineProps) {
  const gt = useGT();
  const line = useAtomValue(
    lastLineAtom(JSON.stringify([props.thread.environmentId, props.thread.threadId])),
  );
  if (line === null) return null;
  return (
    <ContextRow label={gt`Agent said`}>
      <p className={cn("wrap-anywhere", props.selected ? "line-clamp-6" : "line-clamp-2")}>
        <MochaBroadcastText text={line} />
      </p>
    </ContextRow>
  );
}

/**
 * What you asked, what you said since, then what the agent last said, or the error a failed run
 * left. Approvals, questions and waits already hold the thread's detail. The other kinds read the request only on
 * the selected card, so at most one card opens a stream for it.
 */
export function NeedsYouLines(props: {
  readonly thread: MochaHomeThread;
  readonly kind: NeedsYouKind;
  readonly selected: boolean;
}) {
  if (props.kind === "approval" || props.kind === "input" || props.kind === "action") {
    return (
      <>
        <YouAsked thread={props.thread} selected={props.selected} />
        <YouSaid thread={props.thread} selected={props.selected} />
        <AgentLastLine thread={props.thread} selected={props.selected} />
      </>
    );
  }
  return (
    <>
      {props.selected ? <YouAsked thread={props.thread} selected /> : null}
      {props.selected && props.kind === "ask" ? <YouSaid thread={props.thread} selected /> : null}
      <FailureLine thread={props.thread} kind={props.kind} />
    </>
  );
}

function FailureLine(props: { readonly thread: MochaHomeThread; readonly kind: NeedsYouKind }) {
  const gt = useGT();
  if ((props.kind === "failed" || props.kind === "limited") && props.thread.lastError !== null) {
    return (
      <ContextRow label={gt`Error`}>
        <p className="line-clamp-3 wrap-anywhere">
          <MochaBroadcastText text={props.thread.lastError} />
        </p>
      </ContextRow>
    );
  }
  return null;
}

type RequestKind = ThreadPendingApproval["requestKind"];

/** What a request wants, as the label of the exact command, file or access it names. */
function useWants() {
  const gt = useGT();
  return (kind: RequestKind): string => {
    switch (kind) {
      case "command":
        return gt`Wants to run`;
      case "file-change":
        return gt`Wants to change`;
      case "file-read":
        return gt`Wants to read`;
      case "permission":
      case "mcp-elicitation":
        return gt`Wants access`;
    }
  };
}

function useOutcomeCopy() {
  const gt = useGT();
  return (kind: RequestKind): { readonly yes: string; readonly no: string } => {
    switch (kind) {
      case "command":
        return { yes: gt`Runs the command`, no: gt`The agent is told no and tries another way` };
      case "file-change":
        return { yes: gt`Writes the change`, no: gt`The file stays as it is` };
      case "file-read":
        return { yes: gt`Lets the agent read the file`, no: gt`The file stays unread` };
      case "permission":
      case "mcp-elicitation":
        return { yes: gt`Grants the access`, no: gt`Refuses the access` };
    }
  };
}

/** A file-change approval names its files with counts; the patch loads only when asked for. */
function FileChangeExact(props: {
  readonly environmentId: EnvironmentId;
  readonly item: OrchestrationV2TurnItem & { readonly type: "file_change" };
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const name = useMochaBroadcastText(props.item.fileName);
  const detail = useTurnItemDetail(
    open
      ? {
          environmentId: props.environmentId,
          threadId: props.item.threadId,
          itemId: props.item.id as TurnItemId,
          revision: turnItemDetailRevision(props.item),
        }
      : null,
  );
  const full = detail.data?.item;
  const patch =
    full?.type === "file_change"
      ? (full.diffStr ?? full.newStr ?? null)
      : (props.item.diffStr ?? null);
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-baseline gap-(--mocha-space-row) font-mono text-xs">
        <span className="min-w-0 truncate">{name}</span>
        {props.item.additions !== undefined ? (
          <span className="text-success-foreground">+{props.item.additions}</span>
        ) : null}
        {props.item.deletions !== undefined ? (
          <span className="text-destructive">−{props.item.deletions}</span>
        ) : null}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(MOCHA_LINK, "font-sans")}
        >
          {open ? gt`Hide patch` : gt`Show patch`}
        </button>
      </div>
      {open ? (
        <div data-mocha-broadcast-cover="">
          <pre className="mt-(--mocha-space-mark) max-h-60 overflow-auto rounded-(--control-radius) bg-background p-(--mocha-space-row) font-mono text-xs">
            {patch ?? (detail.isPending ? gt`Loading…` : gt`No patch to show.`)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

function ApprovalExact(props: {
  readonly thread: MochaHomeThread;
  readonly approval: ThreadPendingApproval;
}) {
  const ref = { environmentId: props.thread.environmentId, threadId: props.thread.threadId };
  const structure = useAtomValue(environmentThreadDetails.quietThreadAtom(ref));
  const text = useMochaBroadcastText(props.approval.detail || props.approval.requestKind);
  const files =
    props.approval.requestKind === "file-change" && structure !== null
      ? approvalFileChanges(structure.projection.turnItems, props.approval.requestId).flatMap(
          (item) => (item.type === "file_change" ? [item] : []),
        )
      : [];
  if (files.length > 0) {
    return (
      <div className="grid min-w-0 gap-(--mocha-space-mark)">
        {files.map((item) => (
          <FileChangeExact key={item.id} environmentId={ref.environmentId} item={item} />
        ))}
      </div>
    );
  }
  if (props.approval.requestKind !== "command") {
    return <ApprovalText text={text} className="font-sans" />;
  }
  return (
    <div className="rounded-(--control-radius) bg-background px-2 py-1">
      <ApprovalText text={text} />
    </div>
  );
}

/** The request on a card that is not selected: its kind and its first line. */
export function ApprovalPreview(props: {
  readonly approval: ThreadPendingApproval;
  readonly preview: string;
  readonly isWhole: boolean;
}) {
  const wants = useWants();
  return (
    <ContextRow label={wants(props.approval.requestKind)}>
      <p
        className={cn(
          "wrap-anywhere",
          props.approval.requestKind === "command" && "font-mono text-xs leading-5",
        )}
      >
        <MochaBroadcastText
          text={props.isWhole || props.preview.endsWith("…") ? props.preview : `${props.preview} …`}
        />
      </p>
    </ContextRow>
  );
}

/**
 * The one-line field a card's link opens: Enter sends, Escape closes it. Its buttons stand at the
 * start, because the card's own buttons come back at the end, under a second click.
 */
export function NeedsYouNoteForm(props: {
  readonly value: string;
  readonly busy: boolean;
  readonly placeholder: string;
  readonly label: string;
  readonly send: string;
  /** The note may be empty: the press alone says enough. */
  readonly optional?: boolean;
  readonly canSend: boolean;
  readonly onChange: (value: string) => void;
  readonly onSend: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const ready = props.canSend && (props.optional === true || props.value.trim() !== "");
  return (
    <form
      className="mt-(--mocha-space-body) grid gap-(--mocha-space-row)"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !props.busy) props.onSend();
      }}
    >
      <div className={MOCHA_FIELD}>
        <input
          autoFocus
          data-mocha-sensitive=""
          value={props.value}
          // Not disabled: that drops the focus, and after a failed send Enter would open the thread.
          readOnly={props.busy}
          onChange={(event) => props.onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || props.busy) return;
            event.preventDefault();
            props.onClose();
          }}
          placeholder={props.placeholder}
          aria-label={props.label}
          className={MOCHA_INPUT}
        />
      </div>
      <div className="flex items-center gap-(--mocha-space-body)">
        <Button size="sm" variant="outline" type="submit" disabled={props.busy || !ready}>
          {props.busy ? gt`Sending` : props.send}
        </Button>
        <button type="button" disabled={props.busy} onClick={props.onClose} className={MOCHA_LINK}>
          <T>Cancel</T>
        </button>
      </div>
    </form>
  );
}

/**
 * What it wants and the two outcomes, for the selected approval card. Provider options speak for
 * themselves; without them each request kind has fixed copy.
 */
export function ApprovalContext(props: {
  readonly thread: MochaHomeThread;
  readonly approval: ThreadPendingApproval;
  readonly picked: { readonly label: string; readonly warning?: string | undefined } | null;
  readonly canOperate: boolean;
  readonly respond: ApprovalResponder;
  /** Steers the thread with a message; true once sent. */
  readonly steer: (text: string) => Promise<boolean>;
  /** While the reason is open, the card hides its own buttons and keys, so only this form decides. */
  readonly reasonOpen: boolean;
  readonly onReasonOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const wants = useWants();
  const outcome = useOutcomeCopy()(props.approval.requestKind);
  const options = props.approval.options ?? [];
  const decline = options.find((option) => option.decision === "decline");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const m = useMessages();
  const { appName, reason: askReason, fullAccessOverride } = props.approval;
  // Provider-authored labels and warnings are masked in Broadcast; the fixed copy is not.
  const yes = props.picked ? (
    <MochaBroadcastText
      text={`${props.picked.label}${props.picked.warning ? ` · ${props.picked.warning}` : ""}`}
    />
  ) : (
    outcome.yes
  );
  const no = decline ? (
    <MochaBroadcastText
      text={`${decline.label}${decline.warning ? ` · ${decline.warning}` : ""}`}
    />
  ) : (
    outcome.no
  );

  const sendReason = async () => {
    const text = reason.trim();
    if (text === "" || busy) return;
    setBusy(true);
    const sent =
      props.approval.supportsFeedback === true
        ? await sendApprovalFeedback(props.approval, text, props.respond)
        : await declineThenTell(text);
    setBusy(false);
    if (sent) {
      setReason("");
      props.onReasonOpenChange(false);
    }
  };

  // Most providers take no reason with a decline, so it follows as a message. The card is gone by
  // then: a message that fails goes to the composer, so the reason is not lost.
  const declineThenTell = async (text: string) => {
    const declined = await props.respond(props.approval.requestId, "decline");
    if (declined?._tag !== "Success") return false;
    if (!(await props.steer(text))) {
      const ref = { environmentId: props.thread.environmentId, threadId: props.thread.threadId };
      const store = useComposerDraftStore.getState();
      const current = store.getComposerDraft(ref)?.prompt ?? "";
      store.setPrompt(ref, current.trim() === "" ? text : `${current}\n\n${text}`);
      toastManager.add({
        type: "error",
        title: gt`Declined, but the reason was not sent`,
        description: gt`It is in the thread's composer.`,
      });
    }
    return true;
  };

  return (
    <>
      <ContextRow label={wants(props.approval.requestKind)}>
        {appName ? (
          <p className="truncate">
            <MochaBroadcastText text={appName} />
          </p>
        ) : null}
        <ApprovalExact thread={props.thread} approval={props.approval} />
        {askReason ? (
          <p className="mt-(--mocha-space-mark) wrap-anywhere text-muted-foreground">
            <MochaBroadcastText text={askReason} />
          </p>
        ) : null}
        {fullAccessOverride ? (
          <p className="mt-(--mocha-space-mark) text-warning-foreground">
            {fullAccessOverrideExplanation(fullAccessOverride, m)}
          </p>
        ) : null}
      </ContextRow>
      <ContextRow label={gt`If you approve`}>{yes}</ContextRow>
      <ContextRow label={gt`If you decline`}>{no}</ContextRow>
      {props.reasonOpen ? (
        <NeedsYouNoteForm
          value={reason}
          busy={busy}
          canSend={props.canOperate}
          placeholder={gt`Why not? The agent reads this…`}
          label={gt`Reason for declining`}
          send={gt({ context: "verb, response to an approval request" })`Decline`}
          onChange={setReason}
          onSend={() => void sendReason()}
          onClose={() => props.onReasonOpenChange(false)}
        />
      ) : null}
    </>
  );
}

/** Resume at reset, or now once the reset passed, or cancel a resume already set. */
export function LimitRecoveryButton(props: {
  readonly thread: MochaHomeThread;
  readonly now: number;
  readonly selected: boolean;
  readonly canOperate: boolean;
}) {
  const gt = useGT();
  const updateMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { limit } = props.thread;
  const toggle: LimitToggle | null = limitToggle(limit, props.thread.settledAt !== null, props.now);
  if (limit === null || toggle === null || limit.resetAt === null) return null;
  const resetAt = limit.resetAt;
  const flip = async () => {
    setBusy(true);
    setError(null);
    const result = await updateMetadata({
      environmentId: props.thread.environmentId,
      input: {
        threadId: props.thread.threadId,
        limitRecovery: { runId: limit.runId, resetAt, autoResume: !toggle.scheduled },
      },
    });
    setError(failureMessage(result, gt`Could not change auto-resume`));
    setBusy(false);
    if (result._tag === "Success") {
      recordDecision(props.thread, {
        kind: "limit",
        decision: toggle.scheduled ? "off" : "on",
        undoPlan: { type: "limit", runId: limit.runId, resetAt, autoResume: toggle.scheduled },
      });
    }
  };
  return (
    <>
      <CardButton
        filled={props.selected && !toggle.scheduled}
        goes
        disabled={busy || !props.canOperate}
        onClick={() => void flip()}
      >
        {busy
          ? gt`Saving...`
          : toggle.scheduled
            ? gt`Cancel auto-resume`
            : toggle.resetPassed
              ? gt`Resume now`
              : gt`Resume at reset`}
      </CardButton>
      {error === null ? null : (
        <span role="alert" className="truncate text-xs text-destructive">
          <MochaBroadcastText text={error} />
        </span>
      )}
    </>
  );
}

/**
 * A failed run's way back: Resume when the provider can pick the run up again, otherwise a fixed
 * retry message the button names. Mounted only on the selected card, the one place it streams.
 */
export function FailedRecovery(props: {
  readonly thread: MochaHomeThread;
  readonly canOperate: boolean;
}) {
  const gt = useGT();
  const { thread } = props;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const structure = useAtomValue(environmentThreadDetails.quietThreadAtom(ref));
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (structure === null) return null;
  const runId = deriveResumableRunId(structure.projection, {
    lastErrorClass: thread.limit === null ? null : "usage_limit",
  });
  const send = async () => {
    setBusy(true);
    setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        ...(runId === null ? {} : { manualContinuationOfRunId: runId }),
        message: {
          messageId: newMessageId(),
          role: "user",
          text: runId === null ? RETRY_PROMPT : "",
          attachments: [],
        },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        ...(runId === null ? {} : { dispatchMode: "start" as const }),
        createdAt: new Date().toISOString(),
      },
    });
    setError(failureMessage(result, gt`Message not sent.`));
    setBusy(false);
    if (result._tag === "Success") {
      recordDecision(ref, { kind: runId === null ? "retry" : "resume", decision: "sent" });
    }
  };
  return (
    <>
      <CardButton filled goes disabled={busy || !props.canOperate} onClick={() => void send()}>
        {busy ? gt`Sending` : runId === null ? gt`Ask to retry` : gt`Resume`}
      </CardButton>
      {error === null ? null : (
        <span role="alert" className="truncate text-xs text-destructive">
          <MochaBroadcastText text={error} />
        </span>
      )}
    </>
  );
}
