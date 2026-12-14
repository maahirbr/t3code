import { useAtomValue } from "@effect/atom-react";
import { arrayElementsEqual, threadKey } from "@t3tools/client-runtime/state/entities";
import {
  scopeThreadShell,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { GitForkIcon } from "lucide-react";
import { useState, type CSSProperties, type SyntheticEvent } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { useNowMinute } from "../hooks/useNowMinute";
import { cn } from "../lib/utils";
import { useDescendantSubagentShells, useQuietThreadProjection } from "../state/entities";
import { orchestrationEnvironment } from "../state/orchestration";
import { useEnvironmentQuery } from "../state/query";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { SIM_FAILED_HUE } from "./simThreadStatus.logic";
import {
  compactAgeLabel,
  filterSubagents,
  mergeDescendantShells,
  omittedSubagentInputs,
  subagentCountLabel,
  summarizeSubagents,
  type SubagentChildEntry,
  type SubagentFilter,
} from "./subagentPopover.logic";

// Portaled popups still bubble React events to the row, which would open the parent thread.
const stop = (event: SyntheticEvent) => event.stopPropagation();
const ROW_GUARDS = {
  onClick: stop,
  onDoubleClick: stop,
  onPointerDown: stop,
  onContextMenu: stop,
};

const EMPTY_DELEGATED: ReadonlyArray<EnvironmentThreadShell> = [];

// Tasks linked environments run for a parent, by the parent's thread key. One scan serves every row.
const delegatedChildrenByParentAtom = Atom.make((get) => {
  const byParent = new Map<string, EnvironmentThreadShell[]>();
  for (const shell of get(environmentThreadShells.quietThreadShellsAtom)) {
    if (!shell.delegatedFrom) continue;
    const key = threadKey(shell.delegatedFrom);
    byParent.set(key, [...(byParent.get(key) ?? []), shell]);
  }
  return byParent;
}).pipe(Atom.withLabel("mocha-delegated-children-by-parent"));

const delegatedChildShellsAtomFamily = Atom.family((key: string) => {
  let previous = EMPTY_DELEGATED;
  return Atom.make((get) => {
    const next = get(delegatedChildrenByParentAtom).get(key) ?? EMPTY_DELEGATED;
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`mocha-delegated-child-shells:${key}`));
});

/** Click-to-inspect chip for a sidebar row's subagent threads; renders nothing without any. */
export function SubagentThreadPopover(props: {
  parentRef: ScopedThreadRef;
  /** The shell's running count; covers provider subagents that have no child thread to list. */
  runningCount: number;
  /**
   * The parent's projection is already subscribed (its thread is on screen), so reading it here
   * opens no stream. Its subagent records name idle children the shells leave out.
   */
  projectionLoaded: boolean;
}) {
  const { environmentId, threadId } = props.parentRef;
  const liveShells = useDescendantSubagentShells(props.parentRef);
  const delegatedShells = useAtomValue(delegatedChildShellsAtomFamily(threadKey(props.parentRef)));
  const projection = useQuietThreadProjection(props.projectionLoaded ? props.parentRef : null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<SubagentFilter>("all");
  // Idle children are omitted from the shell; load the family only while the popover is open.
  const family = useEnvironmentQuery(
    open ? orchestrationEnvironment.threadFamily({ environmentId, input: { threadId } }) : null,
  );
  const navigate = useNavigate();
  const gt = useGT();
  const shells = mergeDescendantShells(threadId, liveShells, family.data?.threads ?? []);
  const omitted = omittedSubagentInputs(
    environmentId,
    projection?.projection.subagents ?? [],
    new Set(shells.map((shell) => shell.id)),
  );
  const inputs = [
    ...shells.map((shell) => ({
      environmentId,
      threadId: shell.id,
      title: shell.title,
      status: resolveThreadListStatus(scopeThreadShell(environmentId, shell)),
      updatedAt: DateTime.formatIso(shell.updatedAt),
      modelIds: [shell.modelSelection.model, shell.modelSelection.instanceId],
    })),
    ...delegatedShells.map((shell) => ({
      environmentId: shell.environmentId,
      threadId: shell.id,
      title: shell.title,
      status: resolveThreadListStatus(shell),
      updatedAt: shell.updatedAt,
      modelIds: [shell.modelSelection.model, shell.modelSelection.instanceId],
    })),
    ...omitted.map((input) => ({ ...input, title: input.title || gt`Subagent` })),
  ];
  if (inputs.length === 0) {
    if (props.runningCount === 0) return null;
    const runningLabel = gt`${{ count: props.runningCount }} subagents running`;
    return (
      <span
        role="img"
        aria-label={runningLabel}
        className="inline-flex h-4 shrink-0 items-center gap-1 px-1 font-mono text-3xs text-foreground/80 tabular-nums"
      >
        <GitForkIcon aria-hidden className="size-3 shrink-0" />
        {props.runningCount}
      </span>
    );
  }
  const summary = summarizeSubagents(inputs);
  const loadingIdle = open && family.isPending && family.data === null;
  const lead = summary.children[0];
  const live = summary.attentionCount + summary.runningCount;
  const showFilter = live > 0 && live < summary.totalCount;
  const visible = filterSubagents(summary.children, showFilter ? filter : "all");
  const label = gt`Subagents: ${{ running: summary.runningCount }} running, ${{ total: summary.totalCount }} total`;
  const header =
    summary.runningCount > 0
      ? gt`Subagents · ${{ running: summary.runningCount }} running · ${{ total: summary.totalCount }} total`
      : gt`Subagents · ${{ total: summary.totalCount }}`;

  const openChild = (child: SubagentChildEntry) => {
    setOpen(false);
    if (revealThreadPopout({ environmentId: child.environmentId, threadId: child.threadId }))
      return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: child.environmentId, threadId: child.threadId },
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={label}
            data-testid="mocha-subagent-chip"
            {...ROW_GUARDS}
            className={cn(
              "inline-flex h-4 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1 font-mono text-3xs tabular-nums outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              live > 0 ? "text-foreground/80" : "text-muted-foreground/75",
            )}
          />
        }
      >
        {lead !== undefined && lead.phase !== "settled" ? (
          <span
            aria-hidden
            className={cn("size-1.5 shrink-0", lead.phase === "running" && "rounded-full")}
            style={{ background: lead.status === "failed" ? SIM_FAILED_HUE : lead.hue }}
          />
        ) : null}
        <GitForkIcon aria-hidden className="size-3 shrink-0" />
        {subagentCountLabel(summary)}
      </PopoverTrigger>
      <PopoverPopup side="right" align="start" width="md" padding="compact" {...ROW_GUARDS}>
        <div className="flex items-center gap-2 pb-1.5">
          <span className="min-w-0 flex-1 truncate font-mono text-3xs text-muted-foreground uppercase tabular-nums tracking-wide">
            [ {header} ]
          </span>
          {showFilter ? (
            <span className="flex shrink-0 gap-0.5">
              {(
                [
                  ["live", gt({ context: "subagent filter: running or needs you" })`Live`],
                  ["all", gt({ context: "subagent filter: every subagent" })`All`],
                ] as const
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    "cursor-pointer rounded-sm px-1.5 font-mono text-3xs uppercase outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    filter === value
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {text}
                </button>
              ))}
            </span>
          ) : null}
        </div>
        <ul className="-mx-1 max-h-72 overflow-y-auto">
          {visible.map((child) => (
            <li key={child.threadId}>
              <button
                type="button"
                onClick={() => openChild(child)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-1 py-1 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <SubagentStatusSquare child={child} />
                <span className="min-w-0 flex-1 truncate">{child.title}</span>
                {child.modelTag === null ? null : (
                  <span className="shrink-0 font-mono text-3xs text-muted-foreground/75">
                    {child.modelTag}
                  </span>
                )}
                <span className="w-14 shrink-0 text-right font-mono text-3xs text-muted-foreground tabular-nums">
                  <SubagentStateLabel child={child} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        {loadingIdle ? (
          <p className="px-1 pt-1 font-mono text-3xs text-muted-foreground/75 uppercase tracking-wide">
            {gt`Loading idle subagents…`}
          </p>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}

/** The Sim mark: solid needs you, solid working, outline done, red failed. */
function SubagentStatusSquare(props: { child: SubagentChildEntry }) {
  const { child } = props;
  const form =
    child.phase === "attention" ? "need" : child.phase === "running" ? "working" : "done";
  const hue = child.status === "failed" ? SIM_FAILED_HUE : child.hue;
  return (
    <span
      aria-hidden
      data-mocha-sim-status={form}
      style={{ "--mocha-sim-hue": hue } as CSSProperties}
    >
      <span data-mocha-sim-dot="" />
    </span>
  );
}

function SubagentStateLabel(props: { child: SubagentChildEntry }) {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const labels: Partial<Record<ThreadListStatus, string>> = {
    approval: gt({ context: "thread status: needs approval" })`Approval`,
    input: gt({ context: "thread status: needs user input" })`Input`,
    request: gt({ context: "thread status: guest request" })`Request`,
    failed: gt({ context: "thread status" })`Failed`,
    limited: gt({ context: "thread status: usage limited" })`Limited`,
    preparing: gt({ context: "thread status" })`Preparing`,
    working: gt({ context: "thread status" })`Working`,
    waiting: gt({ context: "thread status" })`Waiting`,
  };
  return (
    labels[props.child.status] ??
    compactAgeLabel(props.child.updatedAtMs, Date.parse(`${nowMinute}:00.000Z`))
  );
}
