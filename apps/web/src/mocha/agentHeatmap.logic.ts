import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import { gridStart, type GridDay } from "./githubGrid.logic";
import type { MochaHomeThread } from "./mochaHome.logic";
import { resolveSimModelFamily, type SimModelFamily } from "./simThreadStatus.logic";

/** A thread as the heatmap counts it: its model, and every moment it is known to have worked. */
export interface AgentThread {
  readonly key: string;
  readonly family: SimModelFamily;
  readonly activeAt: ReadonlyArray<string>;
}

export interface AgentDay extends GridDay {
  /** The model with the most threads that day. */
  readonly family: SimModelFamily;
}

export interface AgentActivity {
  readonly days: ReadonlyArray<AgentDay>;
  /** Threads active in the grid's year; a thread active on two days counts once. */
  readonly threadCount: number;
}

const present = (value: string | null): value is string => value !== null;

export function agentThreadOfHome(
  thread: Pick<MochaHomeThread, "key" | "family" | "createdAt" | "runStartedAt" | "runCompletedAt">,
): AgentThread {
  return {
    key: thread.key,
    family: thread.family,
    activeAt: [thread.createdAt, thread.runStartedAt, thread.runCompletedAt].filter(present),
  };
}

export function agentThreadOfShell(
  environmentId: EnvironmentId,
  shell: Pick<
    OrchestrationV2ThreadShell,
    | "id"
    | "modelSelection"
    | "providerInstanceId"
    | "createdAt"
    | "latestRunStartedAt"
    | "latestRunCompletedAt"
  >,
): AgentThread {
  return {
    key: scopedThreadKey({ environmentId, threadId: shell.id }),
    family: resolveSimModelFamily(
      shell.modelSelection.model,
      shell.modelSelection.instanceId,
      shell.providerInstanceId,
    ),
    activeAt: [shell.createdAt, shell.latestRunStartedAt, shell.latestRunCompletedAt].flatMap(
      (at) => (at ? [DateTime.formatIso(at)] : []),
    ),
  };
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** The user's own calendar day, not UTC's: late-evening work belongs to that evening. */
export function localDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

const FAMILY_ORDER: ReadonlyArray<SimModelFamily> = ["fable", "neon", "sonnet", "opus", "unknown"];

/**
 * Threads per day. The client knows when a thread was created and when its latest run started and
 * ended, not every turn between, so a thread counts once on each of those days.
 */
export function deriveAgentActivity(
  threads: ReadonlyArray<AgentThread>,
  today: string,
): AgentActivity {
  const first = gridStart(today);
  const byDay = new Map<string, Map<SimModelFamily, number>>();
  const seen = new Set<string>();
  let threadCount = 0;
  for (const thread of threads) {
    if (seen.has(thread.key)) continue;
    seen.add(thread.key);
    const days = new Set(
      thread.activeAt
        .map((at) => Date.parse(at))
        .filter(Number.isFinite)
        .map(localDay)
        .filter((day) => day >= first && day <= today),
    );
    if (days.size > 0) threadCount += 1;
    for (const day of days) {
      const families = byDay.get(day) ?? new Map<SimModelFamily, number>();
      families.set(thread.family, (families.get(thread.family) ?? 0) + 1);
      byDay.set(day, families);
    }
  }
  const days = [...byDay].map(([date, families]): AgentDay => {
    const count = (family: SimModelFamily) => families.get(family) ?? 0;
    return {
      date,
      count: [...families.values()].reduce((sum, value) => sum + value, 0),
      family: FAMILY_ORDER.reduce((best, family) => (count(family) > count(best) ? family : best)),
    };
  });
  return { days, threadCount };
}
