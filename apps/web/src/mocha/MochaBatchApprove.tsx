import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { toastManager } from "../components/ui/toast";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { deriveBatchGroups, runBatch, type BatchGroup, type BatchMember } from "./mochaBatch.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { recordDecision } from "./mochaDecided";
import type { MochaHomeThread, NeedsYouItem } from "./mochaHome.logic";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { failureMessage } from "./needsYouShared";

type PendingByThread = ReadonlyArray<{
  readonly key: string;
  readonly approvals: ReadonlyArray<ThreadPendingApproval>;
}>;

const NONE: PendingByThread = [];
const NO_THREADS_ATOM = Atom.make(NONE);

/**
 * The live approvals of the approval cards on Home, keyed by their thread keys. Those cards
 * already hold each thread's pending requests, so this opens no new stream.
 */
const pendingApprovalsAtom = Atom.family((key: string) => {
  let previous: PendingByThread = NONE;
  return Atom.make((get) => {
    const next = (JSON.parse(key) as ReadonlyArray<string>).flatMap((threadKey) => {
      const ref = parseScopedThreadKey(threadKey);
      if (ref === null) return [];
      const approvals = get(environmentThreadDetails.pendingRequestsAtom(ref))?.approvals ?? [];
      return [{ key: threadKey, approvals }];
    });
    if (
      next.length === previous.length &&
      next.every((entry, index) => {
        const old = previous[index]!;
        return (
          old.key === entry.key &&
          old.approvals.length === entry.approvals.length &&
          old.approvals.every((approval, at) => approval === entry.approvals[at])
        );
      })
    ) {
      return previous;
    }
    previous = next;
    return next;
  }).pipe(Atom.setIdleTTL(0));
});

/** Approval cards asking to run the same command in the same folder, grouped for one yes. */
export function useBatchGroups(
  needsYou: ReadonlyArray<NeedsYouItem>,
): ReadonlyArray<BatchGroup<MochaHomeThread>> {
  const approvals = needsYou.filter((item) => item.kind === "approval");
  const pending = useAtomValue(
    approvals.length < 2
      ? NO_THREADS_ATOM
      : pendingApprovalsAtom(JSON.stringify(approvals.map((item) => item.thread.key))),
  );
  const byKey = new Map(pending.map((entry) => [entry.key, entry.approvals]));
  return deriveBatchGroups(
    approvals.map((item) => ({
      thread: item.thread,
      approvals: byKey.get(item.thread.key) ?? [],
    })),
  );
}

function BatchConfirmContent(props: {
  readonly group: BatchGroup<MochaHomeThread>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { members } = props.group;
  const environmentId = members[0]!.thread.environmentId;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [settled, setSettled] = useState<ReadonlyMap<number, "sent" | "skipped">>(new Map());
  const [failure, setFailure] = useState<{ readonly title: string; readonly message: string }>();
  // Any close (Escape, X, backdrop) unmounts this; the loop checks before each send.
  const stopped = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Closing the dialog must stop a batch still sending.
  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const stillPending = (member: BatchMember<MochaHomeThread>) => {
    const pending = appAtomRegistry.get(
      environmentThreadDetails.pendingRequestsAtom({
        environmentId: member.thread.environmentId,
        threadId: member.thread.threadId,
      }),
    );
    // Unknown is left to the server; only a request seen gone is passed over.
    return (
      pending === null ||
      pending.approvals.some((approval) => approval.requestId === member.approval.requestId)
    );
  };

  // One at a time, each with the request id captured when the dialog opened; the first failure stops the rest.
  const approveAll = async () => {
    if (busy || !canOperate) return;
    setBusy(true);
    setFailure(undefined);
    let failedMessage = "";
    const run = await runBatch({
      members,
      start: done,
      stopped: () => stopped.current,
      pending: stillPending,
      send: async (member) => {
        const ref = {
          environmentId: member.thread.environmentId,
          threadId: member.thread.threadId,
        };
        const result = await respondToApproval({
          environmentId: ref.environmentId,
          input: {
            threadId: ref.threadId,
            requestId: member.approval.requestId,
            decision: "accept",
          },
        });
        if (result._tag === "Success") {
          recordDecision(ref, { kind: "approval", decision: "accept" });
          return true;
        }
        failedMessage = failureMessage(result, gt`Failed to submit approval decision.`) ?? "";
        return false;
      },
      onSettled: (index, outcome) => {
        setSettled((previous) => new Map(previous).set(index, outcome));
        setDone(index + 1);
      },
    });
    const sent = [...settled.values()].filter((outcome) => outcome === "sent").length + run.sent;
    if (run.outcome === "stopped") {
      toastManager.add({
        type: "info",
        title: gt`Batch stopped · ${{ count: sent }} of ${{ total: members.length }} approved`,
      });
      return;
    }
    setBusy(false);
    if (run.outcome === "failed") {
      setFailure({ title: members[run.failedAt!]!.thread.title, message: failedMessage });
      return;
    }
    toastManager.add({ type: "success", title: gt`Approved ${{ count: sent }} threads` });
    props.onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt`Approve the same command in ${{ count: members.length }} threads?`}</DialogTitle>
        <DialogDescription>
          <T>
            Each thread runs this command in the same folder. Read every line before you approve.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <ol className="grid gap-(--mocha-space-plate)">
          {members.map((member, index) => (
            <li key={member.thread.key} className="grid min-w-0 gap-(--mocha-space-mark)">
              <div className="flex min-w-0 items-baseline gap-(--mocha-space-row)">
                <span className="min-w-0 truncate text-sm text-foreground">
                  <MochaBroadcastText text={member.thread.title} />
                </span>
                {member.thread.branch === null ? null : (
                  <span className={MOCHA_MONO_LABEL}>
                    <MochaBroadcastText text={member.thread.branch} />
                  </span>
                )}
                {settled.get(index) === "sent" ? (
                  <span className={MOCHA_MONO_LABEL}>{gt`sent`}</span>
                ) : settled.get(index) === "skipped" ? (
                  <span className={MOCHA_MONO_LABEL}>{gt`no longer waiting`}</span>
                ) : null}
              </div>
              <pre className="max-h-32 overflow-auto rounded-(--control-radius) bg-muted p-(--mocha-space-row) font-mono text-xs whitespace-pre-wrap break-all text-muted-foreground">
                <MochaBroadcastText text={member.approval.detail ?? ""} />
              </pre>
              {member.approval.reason ? (
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  <MochaBroadcastText text={member.approval.reason} />
                </p>
              ) : null}
            </li>
          ))}
        </ol>
        {failure === undefined ? null : (
          <p role="alert" className="mt-(--mocha-space-row) text-xs text-destructive">
            {gt`Stopped at ${{ count: done + 1 }} of ${{ total: members.length }}:`}{" "}
            <MochaBroadcastText text={failure.title} /> ·{" "}
            <MochaBroadcastText text={failure.message} />
          </p>
        )}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={props.onClose}>
          <T>Cancel</T>
        </Button>
        <Button size="sm" onClick={() => void approveAll()} disabled={busy || !canOperate}>
          {busy
            ? gt`Approving ${{ count: done + 1 }} of ${{ total: members.length }}`
            : done > 0
              ? gt`Approve the rest`
              : gt`Approve all ${{ count: members.length }}`}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Confirms a batch before anything is sent. The group is the one captured when it opened. */
export function MochaBatchConfirm(props: {
  readonly group: BatchGroup<MochaHomeThread> | null;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      open={props.group !== null}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        {props.group === null ? null : (
          <BatchConfirmContent key={props.group.key} group={props.group} onClose={props.onClose} />
        )}
      </DialogPopup>
    </Dialog>
  );
}
