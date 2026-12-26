import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import {
  turnItemDetailRevision,
  turnItemNeedsDetailFetch,
} from "@t3tools/client-runtime/work-log/item-detail";
import { ChevronDownIcon } from "lucide-react";
import { part, plural, T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import { cn } from "../lib/utils";
import { useTurnItemDetail } from "../state/queries";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import {
  checkOutputSnippet,
  checkVerdict,
  deferredRunWork,
  reviewChecks,
  type CheckVerdict,
  type ReviewCheck,
} from "./guidedReviewChecks.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";

function VerdictText({ verdict }: { readonly verdict: CheckVerdict }) {
  switch (verdict) {
    case "passed":
      return (
        <span className="text-success-foreground">
          <T>Passed</T>
        </span>
      );
    case "failed":
      return (
        <span className="text-destructive">
          <T>Failed</T>
        </span>
      );
    case "running":
      return <T>Still running</T>;
    case "stopped":
      return <T>Stopped</T>;
    case "unclear":
      return <T>Result unclear</T>;
  }
}

/** Mounted only while the row is open, so a closed row never loads command output. */
function CheckRow(props: { readonly threadRef: ScopedThreadRef; readonly check: ReviewCheck }) {
  const gt = useGT();
  const { row, item: wireItem, label } = props.check;
  const detail = useTurnItemDetail(
    turnItemNeedsDetailFetch(wireItem)
      ? {
          environmentId: props.threadRef.environmentId,
          threadId: row.sourceThreadId,
          itemId: row.sourceItemId,
          revision: turnItemDetailRevision(wireItem),
        }
      : null,
  );
  const fetched = detail.data?.item;
  const item = fetched?.type === "command_execution" ? fetched : wireItem;
  const loading = item === wireItem && detail.isPending;
  const snippet = checkOutputSnippet(item);
  return (
    <li className="grid grid-cols-1 gap-(--mocha-space-mark)">
      <div className="flex items-baseline justify-between gap-(--mocha-space-row)">
        <span className="line-clamp-2 min-w-0 font-mono text-xs wrap-anywhere text-foreground">
          <MochaBroadcastText text={label} />
        </span>
        <span className={cn(MOCHA_LABEL, "shrink-0")}>
          {loading ? <T>Loading…</T> : <VerdictText verdict={checkVerdict(item, props.check)} />}
        </span>
      </div>
      {snippet === "" ? (
        item === wireItem && detail.error !== null ? (
          <div className="flex items-center justify-between gap-(--mocha-space-row)">
            <span className={MOCHA_LABEL}>
              <T>Couldn't load the output.</T>
            </span>
            <button type="button" className={MOCHA_LINK} onClick={detail.refresh}>
              <T>Retry</T>
            </button>
          </div>
        ) : null
      ) : (
        <div data-mocha-broadcast-cover="">
          <pre
            tabIndex={0}
            role="region"
            aria-label={gt`Output`}
            className="rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring max-h-24 overflow-y-auto font-mono text-2xs whitespace-pre-wrap wrap-anywhere text-muted-foreground"
          >
            <MochaBroadcastText text={snippet} />
          </pre>
        </div>
      )}
    </li>
  );
}

/** Each open row loads its command's output, so a turn with many checks starts with the latest. */
const FIRST_CHECKS = 20;

/** The turn's test, check and build commands. Shows nothing when the turn ran none. */
export function MochaGuidedReviewChecks(props: {
  readonly threadRef: ScopedThreadRef;
  readonly runId: RunId;
  readonly rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
}) {
  const gt = useGT();
  const { environmentId, threadId } = props.threadRef;
  const loadWork = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  const deferred = deferredRunWork(props.rows, props.runId);
  const deferredKey = deferred.map((work) => `${work.anchorId} ${work.cursor}`).join("\n");
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const load = () => {
    void Promise.all(
      deferred.map((work) =>
        loadWork({ environmentId, input: { threadId, workAnchorId: work.anchorId } }),
      ),
    ).then((results) => {
      const failed = results.some(
        (result) => result._tag === "Failure" || result.value._tag === "error",
      );
      setFailedKey(failed ? deferredKey : null);
    });
  };
  // Loads when the dialog opens: until these commands arrive, nothing tells whether checks ran.
  const loadDeferred = useEffectEvent(load);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loads the commands the server left out of a long turn, one page per cursor.
  useEffect(() => {
    if (deferredKey !== "") loadDeferred();
  }, [deferredKey]);

  const checks = reviewChecks(props.rows, props.runId);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? checks : checks.slice(-FIRST_CHECKS);
  const earlier = checks.length - shown.length;
  const loadFailed = deferredKey !== "" && failedKey === deferredKey;

  return (
    <>
      {loadFailed ? (
        <div className="flex items-center justify-between gap-(--mocha-space-row) px-2">
          <span className={MOCHA_LABEL}>
            <T>Couldn't load this turn's checks</T>
          </span>
          <button type="button" className={MOCHA_LINK} onClick={load}>
            <T>Retry</T>
          </button>
        </div>
      ) : null}
      {checks.length === 0 ? null : (
        <Collapsible>
          <CollapsibleTrigger className="group/checks flex min-h-8 w-full items-center gap-(--mocha-space-row) rounded-sm px-2 text-left outline-none transition-colors duration-200 hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
            <span className="text-sm text-foreground">
              <T>Checks</T>
            </span>
            <span className={MOCHA_LABEL}>{checks.length}</span>
            <ChevronDownIcon
              aria-hidden
              className="ml-auto size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-200 group-data-panel-open/checks:rotate-0 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ul
              aria-label={gt`Checks`}
              className="grid max-h-[28vh] grid-cols-1 gap-(--mocha-space-body) overflow-y-auto px-2 py-(--mocha-space-row)"
            >
              {earlier === 0 ? null : (
                <li>
                  <button type="button" className={MOCHA_LINK} onClick={() => setShowAll(true)}>
                    {gt`${plural(
                      { count: earlier },
                      {
                        one: part`Show ${{ count: earlier }} earlier check`,
                        other: part`Show ${{ count: earlier }} earlier checks`,
                      },
                    )}`}
                  </button>
                </li>
              )}
              {shown.map((check) => (
                <CheckRow key={check.row.sourceItemId} threadRef={props.threadRef} check={check} />
              ))}
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      )}
    </>
  );
}
