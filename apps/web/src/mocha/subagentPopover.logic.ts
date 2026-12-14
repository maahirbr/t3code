import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import {
  resolveSimModelFamily,
  resolveSimModelHue,
  type SimModelFamily,
} from "./simThreadStatus.logic";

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
  readonly family: SimModelFamily;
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

export type SubagentFilter = "live" | "all";

const ATTENTION: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "request",
  "failed",
  "limited",
]);
const RUNNING: ReadonlySet<ThreadListStatus> = new Set(["preparing", "working", "waiting"]);
const PHASE_ORDER: Record<SubagentChildPhase, number> = { attention: 0, running: 1, settled: 2 };

export function resolveSubagentPhase(status: ThreadListStatus): SubagentChildPhase {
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
      const family = resolveSimModelFamily(...input.modelIds);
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
        hue: resolveSimModelHue(family),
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

export function filterSubagents(
  children: ReadonlyArray<SubagentChildEntry>,
  filter: SubagentFilter,
): ReadonlyArray<SubagentChildEntry> {
  return filter === "all" ? children : children.filter((child) => child.phase !== "settled");
}

/** `2/9` while some run, else the plain total. */
export function subagentCountLabel(summary: SubagentSummary): string {
  return summary.runningCount > 0
    ? `${summary.runningCount}/${summary.totalCount}`
    : String(summary.totalCount);
}

/** Compact mono age: now, 5m, 3h, 2d. */
export function compactAgeLabel(updatedAtMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - updatedAtMs) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
