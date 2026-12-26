import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThreadLineage,
  OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

import { resolveModelFamily, resolveModelHue, type ModelFamily } from "./threadStatusMark.logic";
import { minutesBetween } from "./localTime.logic";

export interface SubagentChildInput {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly status: ThreadListStatus;
  /** ISO timestamp of the child's last change. */
  readonly updatedAt: string;
  readonly modelIds: ReadonlyArray<string | null | undefined>;
}

export type SubagentChildPhase = "attention" | "running" | "settled";

export interface SubagentChildEntry {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly status: ThreadListStatus;
  readonly phase: SubagentChildPhase;
  readonly updatedAtMs: number;
  readonly family: ModelFamily;
  /** Short mono tag such as OPUS; null when the model family is unknown. */
  readonly modelTag: string | null;
  readonly hue: string;
}

export interface SubagentSummary {
  readonly children: ReadonlyArray<SubagentChildEntry>;
  readonly totalCount: number;
  readonly runningCount: number;
  readonly attentionCount: number;
}

/** What the inline branch shows; `hidden` children sit behind the overflow toggle. */
export interface SubagentSlice {
  readonly visible: ReadonlyArray<SubagentChildEntry>;
  readonly hiddenCount: number;
  /** `previous`: finished children behind live ones. `more`: past the all-finished cap. */
  readonly overflow: "previous" | "more" | null;
}

const ATTENTION: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);
const RUNNING: ReadonlySet<ThreadListStatus> = new Set(["preparing", "working", "waiting"]);
const PHASE_ORDER: Record<SubagentChildPhase, number> = { attention: 0, running: 1, settled: 2 };

function resolveSubagentPhase(status: ThreadListStatus): SubagentChildPhase {
  if (ATTENTION.has(status)) return "attention";
  if (RUNNING.has(status)) return "running";
  return "settled";
}

export const EMPTY_SUBAGENT_SUMMARY: SubagentSummary = {
  children: [],
  totalCount: 0,
  runningCount: 0,
  attentionCount: 0,
};

export function summarizeSubagents(inputs: ReadonlyArray<SubagentChildInput>): SubagentSummary {
  if (inputs.length === 0) return EMPTY_SUBAGENT_SUMMARY;
  const children = inputs
    .map((input): SubagentChildEntry => {
      const family = resolveModelFamily(...input.modelIds);
      const updatedAtMs = Date.parse(input.updatedAt);
      return {
        environmentId: input.environmentId,
        threadId: input.threadId,
        title: input.title,
        status: input.status,
        phase: resolveSubagentPhase(input.status),
        updatedAtMs: Number.isNaN(updatedAtMs) ? 0 : updatedAtMs,
        family,
        modelTag: family === "unknown" ? null : family.toUpperCase(),
        hue: resolveModelHue(family),
      };
    })
    .toSorted(
      (a, b) => PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] || b.updatedAtMs - a.updatedAtMs,
    );
  return {
    children,
    totalCount: children.length,
    runningCount: children.filter((child) => child.phase === "running").length,
    attentionCount: children.filter((child) => child.phase === "attention").length,
  };
}

/** All-finished branches show this many before `+ N more`. */
export const SETTLED_PREVIEW_LIMIT = 6;

/**
 * Live children (running or needing you) show at once and finished ones wait behind
 * `+ N previous`; with nothing live, the newest few show. Expects `summarizeSubagents` order.
 */
export function sliceSubagents(
  children: ReadonlyArray<SubagentChildEntry>,
  showHidden: boolean,
): SubagentSlice {
  const liveCount = children.filter((child) => child.phase !== "settled").length;
  const shown = liveCount > 0 ? liveCount : SETTLED_PREVIEW_LIMIT;
  const hiddenCount = Math.max(0, children.length - shown);
  if (hiddenCount === 0) return { visible: children, hiddenCount: 0, overflow: null };
  return {
    visible: showHidden ? children : children.slice(0, shown),
    hiddenCount,
    overflow: liveCount > 0 ? "previous" : "more",
  };
}

/** `2/9` while some run, else the plain total. */
export function subagentCountLabel(summary: SubagentSummary): string {
  return summary.runningCount > 0
    ? `${summary.runningCount}/${summary.totalCount}`
    : String(summary.totalCount);
}

/** Compact mono age: now, 5m, 3h, 2d. */
export function compactAgeLabel(updatedAtMs: number, nowMs: number): string {
  const minutes = minutesBetween(updatedAtMs, nowMs);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

interface LineageShell {
  readonly id: ThreadId;
  readonly lineage: Pick<
    OrchestrationV2AppThreadLineage,
    "parentThreadId" | "relationshipToParent"
  >;
}

/**
 * Live descendant shells plus a fetched thread family, deduplicated with live data winning, kept
 * to threads whose subagent chain reaches the parent. The family also holds the root, forks and
 * siblings, which this drops.
 */
export function mergeDescendantShells<S extends LineageShell>(
  parentThreadId: ThreadId,
  live: ReadonlyArray<S>,
  family: ReadonlyArray<S>,
): ReadonlyArray<S> {
  if (family.length === 0) return live;
  const byId = new Map<ThreadId, S>();
  for (const shell of [...live, ...family]) if (!byId.has(shell.id)) byId.set(shell.id, shell);
  const isDescendant = (shell: S) => {
    const seen = new Set<ThreadId>();
    let current: S | undefined = shell;
    while (current !== undefined && !seen.has(current.id)) {
      seen.add(current.id);
      const { parentThreadId: next, relationshipToParent } = current.lineage;
      if (relationshipToParent !== "subagent" || next === null) return false;
      if (next === parentThreadId) return true;
      current = byId.get(next);
    }
    return false;
  };
  return [...byId.values()].filter((shell) => shell.id !== parentThreadId && isDescendant(shell));
}

type ProjectionSubagent = Pick<
  OrchestrationV2Subagent,
  | "childThreadId"
  | "remoteChild"
  | "title"
  | "prompt"
  | "status"
  | "updatedAt"
  | "model"
  | "executedModel"
>;

const PROJECTION_STATUS: Record<OrchestrationV2Subagent["status"], ThreadListStatus> = {
  idle: "ready",
  pending: "preparing",
  running: "working",
  waiting: "waiting",
  completed: "ready",
  failed: "failed",
  cancelled: "ready",
  interrupted: "ready",
};

/**
 * Child threads a loaded parent projection names but no shell lists (snapshots omit idle
 * subagents). The title is empty when the record has none; the view supplies a fallback.
 */
export function omittedSubagentInputs(
  environmentId: EnvironmentId,
  subagents: ReadonlyArray<ProjectionSubagent>,
  listedThreadIds: ReadonlySet<ThreadId>,
): ReadonlyArray<SubagentChildInput> {
  const byChild = new Map<ThreadId, SubagentChildInput>();
  // Follow-ups reuse a child thread; the newest record describes it.
  for (const agent of subagents) {
    const threadId = agent.childThreadId;
    if (threadId === null || agent.remoteChild !== undefined || listedThreadIds.has(threadId)) {
      continue;
    }
    byChild.set(threadId, {
      environmentId,
      threadId,
      title: agent.title?.trim() || agent.prompt.split("\n", 1)[0]!.trim(),
      status: PROJECTION_STATUS[agent.status],
      updatedAt: DateTime.formatIso(agent.updatedAt),
      modelIds: [agent.executedModel, agent.model],
    });
  }
  return [...byChild.values()];
}
