import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

// Written by scripts/mocha-mac-health.mjs into the Mocha hub.
export const MAC_HEALTH_PATH = "state/mac-health.json";
export const LOW_DISK_GB = 15;
const STALE_AFTER_MS = 6 * 60 * 60_000;

const MacHealthJob = Schema.Struct({
  label: Schema.String,
  exitCode: Schema.Number,
  running: Schema.optional(Schema.Boolean),
});

const MacHealth = Schema.Struct({
  updatedAt: Schema.String,
  diskFreeGb: Schema.Number,
  diskTotalGb: Schema.optional(Schema.Number),
  jobs: Schema.optional(Schema.Array(MacHealthJob)),
  vaultBackupAt: Schema.optional(Schema.NullOr(Schema.String)),
});
export type MacHealth = typeof MacHealth.Type;

const decodeMacHealth = Schema.decodeUnknownOption(Schema.fromJsonString(MacHealth));

/** Null when the contents are not a mac-health report. */
export function parseMacHealth(contents: string): MacHealth | null {
  return Option.getOrNull(decodeMacHealth(contents));
}

/** The fields of a T3 scheduled task this panel reads. */
export interface ScheduledTaskInput {
  readonly title: string;
  readonly enabled: boolean;
  readonly lastRunStatus: "never" | "running" | "succeeded" | "failed";
  readonly nextRunAt: string | null;
}

/** Data only; the panel words it. */
export type MacJobFault =
  | { readonly kind: "disk"; readonly freeGb: number }
  | { readonly kind: "exit"; readonly label: string; readonly exitCode: number }
  | { readonly kind: "task"; readonly label: string };

export interface MacJobsStatus {
  /** `fault` is the only state that takes colour (dark cockpit). */
  readonly tone: "nominal" | "fault" | "empty";
  readonly diskFreeGb: number | null;
  readonly diskLow: boolean;
  readonly jobsOk: number;
  readonly faults: ReadonlyArray<MacJobFault>;
  readonly staleHours: number | null;
  readonly next: { readonly title: string; readonly at: string } | null;
}

const MOCHA_JOB_PREFIX = "com.mocha.";

export function shortJobLabel(label: string): string {
  return label.startsWith(MOCHA_JOB_PREFIX) ? label.slice(MOCHA_JOB_PREFIX.length) : label;
}

export function deriveMacJobsStatus(
  health: MacHealth | null,
  tasks: ReadonlyArray<ScheduledTaskInput>,
  now: number,
): MacJobsStatus {
  const faults: MacJobFault[] = [];
  let jobsOk = 0;
  const diskFreeGb = health === null ? null : Math.round(health.diskFreeGb);
  const diskLow = health !== null && health.diskFreeGb < LOW_DISK_GB;
  if (diskLow && diskFreeGb !== null) faults.push({ kind: "disk", freeGb: diskFreeGb });

  for (const job of health?.jobs ?? []) {
    if (!job.label.startsWith(MOCHA_JOB_PREFIX)) continue;
    if (job.exitCode === 0) jobsOk += 1;
    else faults.push({ kind: "exit", label: shortJobLabel(job.label), exitCode: job.exitCode });
  }

  let next: MacJobsStatus["next"] = null;
  for (const task of tasks) {
    if (!task.enabled) continue;
    if (task.lastRunStatus === "failed") faults.push({ kind: "task", label: task.title });
    else jobsOk += 1;
    if (task.nextRunAt !== null && (next === null || task.nextRunAt < next.at)) {
      next = { title: task.title, at: task.nextRunAt };
    }
  }

  const updatedAt = health === null ? Number.NaN : Date.parse(health.updatedAt);
  const staleHours =
    Number.isFinite(updatedAt) && now - updatedAt > STALE_AFTER_MS
      ? Math.floor((now - updatedAt) / 3_600_000)
      : null;

  return {
    tone: faults.length > 0 ? "fault" : health === null && tasks.length === 0 ? "empty" : "nominal",
    diskFreeGb,
    diskLow,
    jobsOk,
    faults,
    staleHours,
    next,
  };
}
