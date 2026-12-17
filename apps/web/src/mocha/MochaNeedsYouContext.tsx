import { useAtomValue } from "@effect/atom-react";
import { deriveResumableRunId } from "@t3tools/client-runtime/state/thread-execution";
import {
  fullAccessOverrideExplanation,
  sendApprovalFeedback,
  type ApprovalResponder,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type {
  EnvironmentId,
  OrchestrationV2TurnItem,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useGT, useMessages } from "gt-react";
import { useState, type ReactNode } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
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
  limitToggle,
  type LimitToggle,
} from "./mochaDecision.logic";
import type { MochaHomeThread, NeedsYouKind } from "./mochaHome.logic";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { failureMessage, NEEDS_YOU_BUTTON } from "./needsYouShared";

const QUIET = cn(MOCHA_MONO_LABEL, NEEDS_YOU_BUTTON, "hover:bg-accent hover:text-foreground");
// Agent-facing, so it stays English.
const RETRY_PROMPT = "The last step failed. Please retry it.";

// The full thread only re-renders the card when the agent's last line changes.
const lastLineAtom = Atom.family((key: string) => {
  const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
  return Atom.make((get) => {
    const thread = get(environmentThreadDetails.threadAtom({ environmentId, threadId }));
    return thread === null ? null : lastAssistantLine(thread.projection.turnItems);
  }).pipe(Atom.setIdleTTL(0));
});

function ContextRow(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-(--mocha-space-row)">
      <span className={cn(MOCHA_MONO_LABEL, "w-12 shrink-0")}>{props.label}</span>
      <div className="min-w-0 flex-1 text-xs text-muted-foreground">{props.children}</div>
    </div>
  );
}

/** The agent's last line, read only where the card already holds the thread's detail. */
function AgentLastLine(props: { readonly thread: MochaHomeThread }) {
  const gt = useGT();
  const line = useAtomValue(
    lastLineAtom(JSON.stringify([props.thread.environmentId, props.thread.threadId])),
  );
  if (line === null) return null;
  return (
    <ContextRow label={gt`Doing`}>
      <p className="truncate">
        <MochaBroadcastText text={line} />
      </p>
    </ContextRow>
  );
}

/**
 * Doing: what the agent last said, or the error a failed run left. Approvals and questions
 * already hold the thread's detail; a failure reads the error from the shell, so no card opens
 * a stream for this line.
 */
export function NeedsYouDoing(props: {
  readonly thread: MochaHomeThread;
  readonly kind: NeedsYouKind;
}) {
  const gt = useGT();
  if (props.kind === "approval" || props.kind === "input") {
    return <AgentLastLine thread={props.thread} />;
  }
  if ((props.kind === "failed" || props.kind === "limited") && props.thread.lastError !== null) {
    return (
      <ContextRow label={gt`Doing`}>
        <p className="truncate text-destructive">
          <MochaBroadcastText text={props.thread.lastError} />
        </p>
      </ContextRow>
    );
  }
  return null;
}

type RequestKind = ThreadPendingApproval["requestKind"];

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
      <div className="flex min-w-0 items-baseline gap-(--mocha-space-row) font-mono">
        <span className="min-w-0 truncate text-foreground">{name}</span>
        {props.item.additions !== undefined ? (
          <span className="text-success">+{props.item.additions}</span>
        ) : null}
        {props.item.deletions !== undefined ? (
          <span className="text-destructive">−{props.item.deletions}</span>
        ) : null}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={QUIET}>
          {open ? gt`Hide patch` : gt`Show patch`}
        </button>
      </div>
      {open ? (
        <div data-mocha-broadcast-cover="">
          <pre className="mt-(--mocha-space-mark) max-h-60 overflow-auto rounded-(--control-radius) bg-background p-(--mocha-space-row) font-mono text-2xs">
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
  return (
    <ApprovalText
      text={text}
      {...(props.approval.requestKind === "command" ? {} : { className: "font-sans" })}
    />
  );
}

/**
 * Exact and the two outcomes, for the selected approval card. Provider options speak for
 * themselves; without them each request kind has fixed copy.
 */
export function ApprovalContext(props: {
  readonly thread: MochaHomeThread;
  readonly approval: ThreadPendingApproval;
  readonly picked: { readonly label: string; readonly warning?: string | undefined } | null;
  readonly canOperate: boolean;
  readonly respond: ApprovalResponder;
}) {
  const gt = useGT();
  const outcome = useOutcomeCopy()(props.approval.requestKind);
  const options = props.approval.options ?? [];
  const decline = options.find((option) => option.decision === "decline");
  const [reasonOpen, setReasonOpen] = useState(false);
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
    setBusy(true);
    const sent = await sendApprovalFeedback(props.approval, reason, props.respond);
    setBusy(false);
    if (sent) {
      setReason("");
      setReasonOpen(false);
    }
  };

  return (
    <div className="mt-(--mocha-space-body) grid gap-(--mocha-space-mark)">
      <ContextRow label={gt`Exact`}>
        {appName ? (
          <p className="truncate text-foreground">
            <MochaBroadcastText text={appName} />
          </p>
        ) : null}
        <ApprovalExact thread={props.thread} approval={props.approval} />
        {askReason ? (
          <p className="mt-(--mocha-space-mark) wrap-anywhere">
            <MochaBroadcastText text={askReason} />
          </p>
        ) : null}
        {fullAccessOverride ? (
          <p className="mt-(--mocha-space-mark) text-warning">
            {fullAccessOverrideExplanation(fullAccessOverride, m)}
          </p>
        ) : null}
      </ContextRow>
      <ContextRow label={gt`On yes`}>
        <p className="truncate">{yes}</p>
      </ContextRow>
      <ContextRow label={gt`On no`}>
        <p className="truncate">{no}</p>
      </ContextRow>
      {props.approval.supportsFeedback === true ? (
        reasonOpen ? (
          <form
            className="flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) bg-background px-(--mocha-space-body) focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70"
            onSubmit={(event) => {
              event.preventDefault();
              void sendReason();
            }}
          >
            <input
              autoFocus
              value={reason}
              disabled={busy}
              onChange={(event) => setReason(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                setReasonOpen(false);
              }}
              placeholder={gt`Why not? The agent reads this…`}
              aria-label={gt`Reason for declining`}
              className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-placeholder"
            />
            <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>{busy ? gt`Sending` : "↵"}</span>
          </form>
        ) : (
          <div>
            <button
              type="button"
              disabled={!props.canOperate}
              onClick={() => setReasonOpen(true)}
              className={cn(QUIET, "-ml-(--mocha-space-row)")}
            >
              {gt`Decline with reason`}
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}

/** Resume at reset, or now once the reset passed, or cancel a resume already set. */
export function LimitRecoveryButton(props: {
  readonly thread: MochaHomeThread;
  readonly now: number;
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
      <button
        type="button"
        disabled={busy || !props.canOperate}
        onClick={() => void flip()}
        className={QUIET}
      >
        {busy
          ? gt`Saving...`
          : toggle.scheduled
            ? gt`Cancel auto-resume`
            : toggle.resetPassed
              ? gt`Resume now`
              : gt`Resume at reset`}
      </button>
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
      <button
        type="button"
        disabled={busy || !props.canOperate}
        onClick={() => void send()}
        className={QUIET}
      >
        {busy ? gt`Sending` : runId === null ? gt`Ask to retry · sends a message` : gt`Resume`}
      </button>
      {error === null ? null : (
        <span role="alert" className="truncate text-xs text-destructive">
          <MochaBroadcastText text={error} />
        </span>
      )}
    </>
  );
}
