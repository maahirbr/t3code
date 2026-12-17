import type { AgentThread } from "./agentHeatmap.logic";
import { localDay } from "./agentHeatmap.logic";
import type { GithubFeed } from "./ambientGlance.logic";
import type { SimModelFamily } from "./simThreadStatus.logic";

export const RECEIPT_DISMISSED_STORAGE_KEY = "mocha:receipt-dismissed:v1";

/** Local Monday 00:00 of the week that holds `at`. */
function mondayOf(at: number): Date {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}

/** ISO 8601 week of `at` in local time, such as `2026-W51`. */
export function isoWeekKey(at: number): string {
  const thursday = mondayOf(at);
  thursday.setDate(thursday.getDate() + 3);
  const year = thursday.getFullYear();
  const firstThursday = mondayOf(new Date(year, 0, 4).getTime());
  firstThursday.setDate(firstThursday.getDate() + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export interface ReceiptWeek {
  /** Last week's Monday 00:00 and this week's Monday 00:00, local time. */
  readonly start: number;
  readonly end: number;
  readonly firstDay: string;
  readonly lastDay: string;
  /** Noon on last week's Sunday: a safe `now` for a seven-day usage window ending that day. */
  readonly sundayNoon: Date;
}

export function lastWeek(now: number): ReceiptWeek {
  const thisMonday = mondayOf(now);
  const start = new Date(thisMonday);
  start.setDate(start.getDate() - 7);
  const sundayNoon = new Date(thisMonday);
  sundayNoon.setDate(sundayNoon.getDate() - 1);
  sundayNoon.setHours(12);
  return {
    start: start.getTime(),
    end: thisMonday.getTime(),
    firstDay: localDay(start.getTime()),
    lastDay: localDay(sundayNoon.getTime()),
    sundayNoon,
  };
}

export interface ReceiptInput {
  /** Every known thread's settle time; a key may repeat across sources. Null while unknown. */
  readonly settled: ReadonlyArray<{
    readonly key: string;
    readonly settledAt: number | null;
  }> | null;
  /** Null while unknown. */
  readonly active: ReadonlyArray<AgentThread> | null;
  readonly github: GithubFeed | null;
  readonly cost: number | null;
}

export interface WeeklyReceipt {
  /** Null while older settled threads are still loading or failed to load. */
  readonly settled: number | null;
  /** Threads that worked last week, per model, most first; null while unknown, like `settled`. */
  readonly models: ReadonlyArray<{
    readonly family: SimModelFamily;
    readonly threads: number;
  }> | null;
  readonly cost: number | null;
  /** Null when the calendar does not reach last Sunday. */
  readonly contributions: number | null;
  /** Null when the feed holds no release from last week. */
  readonly releases: number | null;
}

/** Null when last week left nothing to report. */
export function deriveWeeklyReceipt(input: ReceiptInput, week: ReceiptWeek): WeeklyReceipt | null {
  const inWeek = (at: number) => at >= week.start && at < week.end;
  let settled: number | null = null;
  if (input.settled !== null) {
    const settledKeys = new Set<string>();
    for (const { key, settledAt } of input.settled) {
      if (settledAt !== null && inWeek(settledAt)) settledKeys.add(key);
    }
    settled = settledKeys.size;
  }
  let models: WeeklyReceipt["models"] = null;
  if (input.active !== null) {
    // Can undercount: the client knows only a thread's creation and its latest run, so a thread
    // that ran last week and again since shows only the newer run.
    const families = new Map<string, SimModelFamily>();
    for (const thread of input.active) {
      if (thread.activeAt.some((iso) => inWeek(Date.parse(iso)))) {
        families.set(thread.key, thread.family);
      }
    }
    const counts = new Map<SimModelFamily, number>();
    for (const family of families.values()) counts.set(family, (counts.get(family) ?? 0) + 1);
    models = [...counts]
      .map(([family, threads]) => ({ family, threads }))
      .toSorted((a, b) => b.threads - a.threads || a.family.localeCompare(b.family));
  }

  const days = input.github?.contributions?.days ?? [];
  // The writer leaves quiet days out, so a missing day inside the covered range counts as zero.
  const covered = days.some((day) => day.date >= week.lastDay);
  const contributions = covered
    ? days
        .filter((day) => day.date >= week.firstDay && day.date <= week.lastDay)
        .reduce((sum, day) => sum + day.count, 0)
    : null;
  const releaseCount = (input.github?.releases ?? []).filter((release) =>
    inWeek(Date.parse(release.ts)),
  ).length;

  const receipt: WeeklyReceipt = {
    settled,
    models,
    cost: input.cost,
    contributions,
    releases: releaseCount > 0 ? releaseCount : null,
  };
  const empty = !settled && !models?.length && receipt.cost === null && !contributions;
  return empty ? null : receipt;
}
