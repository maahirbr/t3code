import { ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";

import { randomUUID } from "../lib/utils";

/** Providers roll a window over a little after the reset time they report. */
const RUN_AT_RESET_DELAY_MS = 2 * 60_000;

// The id marks a task as queued here, so every client of the environment can list and cancel it.
const TASK_ID_PREFIX = "mocha-run-at-reset:";

export const newRunAtResetTaskId = (): ScheduledTaskId =>
  ScheduledTaskId.make(`${TASK_ID_PREFIX}${randomUUID()}`);

export function runAtResetSchedule(resetsAt: number) {
  return { type: "once", runAt: new Date(resetsAt + RUN_AT_RESET_DELAY_MS).toISOString() } as const;
}

export type QueuedLaunch = ScheduledTask & { readonly nextRunAt: string };

/** Launches still waiting for their reset, soonest first. A run that fired has no next run. */
export function queuedLaunches(tasks: ReadonlyArray<ScheduledTask>): ReadonlyArray<QueuedLaunch> {
  return tasks
    .filter(
      (task): task is QueuedLaunch =>
        task.id.startsWith(TASK_ID_PREFIX) &&
        task.schedule.type === "once" &&
        task.enabled &&
        task.nextRunAt !== null,
    )
    .toSorted((left, right) => left.nextRunAt.localeCompare(right.nextRunAt));
}
