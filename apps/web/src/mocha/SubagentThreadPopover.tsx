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
import { useNavigate, useParams } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { ChevronRightIcon, GitForkIcon } from "lucide-react";
import { useId, useState, type CSSProperties, type SyntheticEvent } from "react";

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
  mergeDescendantShells,
  omittedSubagentInputs,
  sliceSubagents,
  subagentCountLabel,
  summarizeSubagents,
  type SubagentChildEntry,
  type SubagentSummary,
} from "./subagentPopover.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";

// The chip sits inside the row button and the branch inside the sortable row item: without
// these, a click opens the parent thread and a press starts a row drag.
const stop = (event: SyntheticEvent) => event.stopPropagation();
const ROW_GUARDS = {
  onClick: stop,
  onDoubleClick: stop,
  onPointerDown: stop,
  onContextMenu: stop,
  onKeyDown: stop,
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

interface SubagentRowProps {
  readonly parentRef: ScopedThreadRef;
  /** The shell's running count; covers provider subagents that have no child thread to list. */
  readonly runningCount: number;
  /**
   * The parent's projection is already subscribed (its thread is on screen), so reading it here
   * opens no stream. Its subagent records name idle children the shells leave out.
   */
  readonly projectionLoaded: boolean;
}

/**
 * A sidebar row's subagents: `trigger` is the count chip for the row's metadata line and
 * `branch` the inline list the chip opens, rendered under the row button.
 */
export function useSubagentRowDropdown(props: SubagentRowProps) {
  const [open, setOpen] = useState(false);
  const branchId = useId();
  return {
    trigger: (
      <SubagentRowTrigger
        {...props}
        open={open}
        branchId={branchId}
        onToggle={() => setOpen((value) => !value)}
      />
    ),
    branch: open ? <SubagentRowBranch {...props} id={branchId} /> : null,
  };
}

/** Child entries for a parent; null when it has no listable child thread. */
function useSubagentSummary(
  props: SubagentRowProps,
  loadFamily: boolean,
): {
  summary: SubagentSummary | null;
  loadingIdle: boolean;
} {
  const { environmentId, threadId } = props.parentRef;
  const liveShells = useDescendantSubagentShells(props.parentRef);
  const delegatedShells = useAtomValue(delegatedChildShellsAtomFamily(threadKey(props.parentRef)));
  const projection = useQuietThreadProjection(props.projectionLoaded ? props.parentRef : null);
  // Idle children are omitted from the shell; load the family only while the branch is open.
  const family = useEnvironmentQuery(
    loadFamily
      ? orchestrationEnvironment.threadFamily({ environmentId, input: { threadId } })
      : null,
  );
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
  return {
    summary: inputs.length === 0 ? null : summarizeSubagents(inputs),
    loadingIdle: loadFamily && family.isPending && family.data === null,
  };
}

function SubagentRowTrigger(
  props: SubagentRowProps & { open: boolean; branchId: string; onToggle: () => void },
) {
  const { summary } = useSubagentSummary(props, props.open);
  const gt = useGT();
  if (summary === null) {
    if (props.runningCount === 0) return null;
    const runningLabel = gt`${{ count: props.runningCount }} subagents running`;
    return (
      <span
        role="img"
        aria-label={runningLabel}
        className="inline-flex h-4 shrink-0 items-center gap-(--mocha-space-mark) px-(--mocha-space-mark) font-mono text-3xs text-foreground/80 tabular-nums"
      >
        <GitForkIcon aria-hidden className="size-3 shrink-0" />
        {props.runningCount}
      </span>
    );
  }
  const lead = summary.children[0];
  const live = summary.attentionCount + summary.runningCount;
  const label = gt`Subagents: ${{ running: summary.runningCount }} running, ${{ total: summary.totalCount }} total`;
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={props.open}
      aria-controls={props.open ? props.branchId : undefined}
      data-testid="mocha-subagent-chip"
      {...ROW_GUARDS}
      onClick={(event) => {
        event.stopPropagation();
        props.onToggle();
      }}
      className={cn(
        "inline-flex h-4 shrink-0 cursor-pointer items-center gap-(--mocha-space-mark) rounded-sm px-(--mocha-space-mark) font-mono text-3xs tabular-nums outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        live > 0 || props.open ? "text-foreground/80" : "text-muted-foreground/75",
      )}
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
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-2.5 shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none",
          props.open && "rotate-90",
        )}
      />
    </button>
  );
}

function SubagentRowBranch(props: SubagentRowProps & { id: string }) {
  const { summary, loadingIdle } = useSubagentSummary(props, true);
  const [showHidden, setShowHidden] = useState(false);
  const activeThreadId = useParams({ strict: false }).threadId ?? null;
  const navigate = useNavigate();
  const gt = useGT();
  if (summary === null) return null;
  const slice = sliceSubagents(summary.children, showHidden);

  const openChild = (child: SubagentChildEntry) => {
    if (revealThreadPopout({ environmentId: child.environmentId, threadId: child.threadId }))
      return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: child.environmentId, threadId: child.threadId },
    });
  };
  const overflowLabel =
    slice.overflow === "previous"
      ? showHidden
        ? gt({ context: "subagent list: hide finished subagents" })`Hide previous`
        : gt({
            context: "subagent list: finished subagents",
          })`+ ${{ count: slice.hiddenCount }} previous`
      : showHidden
        ? gt({ context: "subagent list: collapse" })`Show less`
        : gt({ context: "subagent list: more subagents" })`+ ${{ count: slice.hiddenCount }} more`;

  return (
    <div
      id={props.id}
      {...ROW_GUARDS}
      className="ml-(--mocha-space-body) flex flex-col gap-0.5 border-l border-border/80 py-(--mocha-space-mark) pl-(--mocha-space-row)"
    >
      {slice.visible.map((child) => {
        const active =
          child.environmentId === props.parentRef.environmentId &&
          child.threadId === activeThreadId;
        return (
          <button
            key={child.threadId}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => openChild(child)}
            className={cn(
              "grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_2.75rem_3.5rem] items-center gap-x-(--mocha-space-row) rounded px-(--mocha-space-row) py-(--mocha-space-mark) text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active ? "bg-accent text-foreground" : "text-foreground/85",
            )}
          >
            <SubagentStatusSquare child={child} />
            <span className="min-w-0 truncate">
              <MochaBroadcastText text={child.title} />
            </span>
            <span className="truncate text-right font-mono text-3xs text-muted-foreground/75">
              {child.modelTag ?? ""}
            </span>
            <span className="whitespace-nowrap text-right font-mono text-3xs text-muted-foreground tabular-nums">
              <SubagentStateLabel child={child} />
            </span>
          </button>
        );
      })}
      {slice.overflow === null ? null : (
        <button
          type="button"
          aria-expanded={showHidden}
          onClick={() => setShowHidden((value) => !value)}
          className="w-fit cursor-pointer rounded px-(--mocha-space-row) py-0.5 text-left font-mono text-3xs text-muted-foreground tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {overflowLabel}
        </button>
      )}
      {loadingIdle ? (
        <p className="px-(--mocha-space-row) font-mono text-3xs text-muted-foreground/75">
          {gt`Loading idle subagents…`}
        </p>
      ) : null}
    </div>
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
