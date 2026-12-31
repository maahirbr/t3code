import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { toastManager } from "../components/ui/toast";
import { useThreadActions } from "../hooks/useThreadActions";
import { cn } from "../lib/utils";
import { readThreadShell } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { mochaBroadcastText } from "./mochaBroadcast";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { markDecisionUndone, useDecidedLog } from "./mochaDecided";
import {
  decidedOutcomes,
  undoReadiness,
  type DecidedEntry,
  type DecidedOutcome,
  type DecidedUndo,
} from "./mochaDecided.logic";
import { resultLine } from "./mochaDecision.logic";
import { formatWaiting, type MochaHomeThread } from "./mochaHome.logic";
import { threadLineFamily } from "./MochaNeedsYouContext";
import { MOCHA_LABEL, MOCHA_LINK, MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { clearThreadMute, readThreadMute, setThreadMute } from "./threadMute";
import { minutesBetween } from "./localTime.logic";

/**
 * Takes a Home decision back. The thread must still show what the decision did; when something
 * newer moved it, the undo stops so it never fights that change.
 */
export function useDecidedUndo() {
  const gt = useGT();
  const { runUndoPlan } = useThreadActions();
  const updateMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  return async (entry: DecidedEntry) => {
    const undo = entry.undoPlan;
    const ref = parseScopedThreadKey(entry.threadKey);
    if (undo === undefined || ref === null) return;
    const shell = readThreadShell(ref);
    const readiness = undoReadiness(
      entry,
      shell === null
        ? null
        : {
            settledAt: shell.settledAt,
            muteLevel: readThreadMute(ref),
            limitRecovery: shell.limitRecovery ?? null,
          },
    );
    if (readiness !== "ready") {
      markDecisionUndone(entry, "changed");
      toastManager.add({ type: "info", title: gt`Changed since, so nothing was undone` });
      return;
    }
    let ok = true;
    switch (undo.type) {
      case "thread": {
        // The settle toast's own Undo would now replay a stale plan.
        ThreadUndo.invalidate("settle", entry.threadKey);
        ok = (await runUndoPlan(ref, undo.plan))._tag === "Success";
        break;
      }
      case "unmute":
        clearThreadMute(ref);
        break;
      case "mute":
        setThreadMute(ref, undo.level);
        break;
      case "limit": {
        const result = await updateMetadata({
          environmentId: ref.environmentId,
          input: {
            threadId: ref.threadId,
            limitRecovery: {
              runId: RunId.make(undo.runId),
              resetAt: undo.resetAt,
              autoResume: undo.autoResume,
            },
          },
        });
        ok = result._tag === "Success";
        break;
      }
    }
    if (!ok) {
      toastManager.add({ type: "error", title: gt`Could not undo` });
      return;
    }
    markDecisionUndone(entry);
    const titles: Record<DecidedUndo["type"], string> = {
      thread: gt`Settle undone`,
      unmute: gt`Mute undone`,
      mute: gt`Unmute undone`,
      limit: gt`Auto-resume change undone`,
    };
    toastManager.add({
      type: "success",
      title: titles[undo.type],
      description: shell === null ? undefined : mochaBroadcastText(shell.title),
    });
  };
}

function useDecidedLabel() {
  const gt = useGT();
  return (entry: DecidedEntry): string => {
    switch (entry.kind) {
      case "approval":
        return entry.decision === "decline"
          ? gt`Declined`
          : entry.decision === "cancel"
            ? gt`Cancelled`
            : entry.decision === "accept"
              ? gt`Approved`
              : gt`Approved for longer`;
      case "answer":
        return entry.decision === "wrong" ? gt`Asked for a better question` : gt`Answered`;
      case "plan":
        return entry.decision === "refine" ? gt`Asked for a plan change` : gt`Implemented plan`;
      case "reply":
        return gt`Replied`;
      case "retry":
        return gt`Asked to retry`;
      case "resume":
        return gt`Resumed`;
      case "settle":
        return gt`Settled`;
      case "mute":
        return entry.decision === "unmuted" ? gt`Unmuted` : gt`Muted`;
      case "limit":
        return entry.decision === "off" ? gt`Auto-resume off` : gt`Auto-resume on`;
    }
  };
}

const resultAtom = threadLineFamily(resultLine);
/** Each result holds a thread's detail stream open, so only the newest few read one. */
const RESULT_MAX = 3;

function ResultText(props: { readonly thread: MochaHomeThread }) {
  const gt = useGT();
  const line = useAtomValue(
    resultAtom(JSON.stringify([props.thread.environmentId, props.thread.threadId])),
  );
  return line === null ? gt`Finished` : <MochaBroadcastText text={markdownPlainText(line)} />;
}

/** What came of a sent decision, under its thread's title. */
function Outcome(props: {
  readonly outcome: DecidedOutcome;
  readonly thread: MochaHomeThread;
  readonly reads: boolean;
}) {
  const gt = useGT();
  const text = {
    working: gt`Working`,
    asks: gt`Needs you again`,
    failed: gt`Stopped before it finished`,
    finished: props.reads ? <ResultText thread={props.thread} /> : gt`Finished`,
  }[props.outcome];
  return (
    <span
      data-mocha-decided-result=""
      className="col-span-3 col-start-2 -mt-(--mocha-space-mark) truncate text-xs text-muted-foreground"
    >
      {text}
    </span>
  );
}

/**
 * The last ten Home decisions. Sent ones are final; settle, mute and auto-resume can go back.
 * @public Nothing renders it; the tag keeps Knip from flagging it.
 */
export function MochaDecidedLog(props: {
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly now: number;
  readonly onUndo: (entry: DecidedEntry) => void;
}) {
  const gt = useGT();
  const log = useDecidedLog();
  const label = useDecidedLabel();
  if (log.length === 0) return null;
  const threads = new Map(props.threads.map((thread) => [thread.key, thread]));
  const outcomes = decidedOutcomes(log, threads);
  const reads = new Set(
    [...outcomes]
      .filter(([, outcome]) => outcome === "finished")
      .slice(0, RESULT_MAX)
      .map(([index]) => index),
  );
  return (
    <section aria-labelledby="mocha-decided" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-decided">{gt`Decided · ${{ count: log.length }}`}</MochaSectionLabel>
      <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] whitespace-nowrap rounded-(--radius) bg-card px-(--mocha-space-plate) py-(--mocha-space-body) items-baseline gap-x-(--mocha-space-body) gap-y-(--mocha-space-row)">
        {log.map((entry, index) => {
          const thread = threads.get(entry.threadKey);
          const outcome = outcomes.get(index);
          const minutes = minutesBetween(Date.parse(entry.at), props.now);
          return (
            <li key={`${entry.at}:${entry.threadKey}:${entry.kind}`} className="contents">
              <span className={cn(MOCHA_LABEL, "text-right")}>{formatWaiting(minutes)}</span>
              <span className="min-w-0 truncate text-sm text-foreground">
                {thread === undefined ? (
                  <span className="text-muted-foreground">{gt`A thread no longer listed`}</span>
                ) : (
                  <MochaBroadcastText text={markdownPlainText(thread.title)} />
                )}
              </span>
              <span className={MOCHA_LABEL}>{label(entry)}</span>
              {entry.undoPlan !== undefined ? (
                <button type="button" onClick={() => props.onUndo(entry)} className={MOCHA_LINK}>
                  {gt`Undo`}
                </button>
              ) : (
                <span className={MOCHA_LABEL}>
                  {entry.undone === true
                    ? gt`undone`
                    : entry.changed === true
                      ? gt`changed since`
                      : gt`sent`}
                </span>
              )}
              {thread !== undefined && outcome !== undefined ? (
                <Outcome outcome={outcome} thread={thread} reads={reads.has(index)} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
