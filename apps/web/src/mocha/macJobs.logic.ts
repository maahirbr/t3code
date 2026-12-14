import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

// Written by scripts/mocha-mac-health.mjs into the Mocha hub.
export const MAC_HEALTH_PATH = "state/mac-health.json";
export const LOW_DISK_GB = 20;
const STALE_AFTER_MS = 6 * 60 * 60_000;

const MacHealthJob = Schema.Struct({
  label: Schema.String,
  exitCode: Schema.Number,
  running: Schema.optional(Schema.Boolean),
});

const MacHealthTailscale = Schema.Struct({
  state: Schema.String,
  version: Schema.optional(Schema.String),
  onlinePeers: Schema.optional(Schema.Number),
  totalPeers: Schema.optional(Schema.Number),
  health: Schema.optional(Schema.Array(Schema.String)),
  updateAvailable: Schema.optional(Schema.Boolean),
});

// Every probe after disk is optional, so reports from older scripts stay valid.
const MacHealth = Schema.Struct({
  updatedAt: Schema.String,
  diskFreeGb: Schema.Number,
  diskTotalGb: Schema.optional(Schema.Number),
  jobs: Schema.optional(Schema.Array(MacHealthJob)),
  vaultBackupAt: Schema.optional(Schema.NullOr(Schema.String)),
  tailscale: Schema.optional(MacHealthTailscale),
  battery: Schema.optional(Schema.Struct({ percent: Schema.Number, charging: Schema.Boolean })),
  memoryFreePercent: Schema.optional(Schema.Number),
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
  | { readonly kind: "task"; readonly label: string }
  | { readonly kind: "tailscale-down"; readonly state: string }
  | { readonly kind: "tailscale-health"; readonly message: string }
  | { readonly kind: "tailscale-update" };

export interface MacTailscaleReadout {
  readonly state: string;
  readonly running: boolean;
  readonly version: string | null;
  readonly onlinePeers: number | null;
  readonly totalPeers: number | null;
}

export interface MacJobsStatus {
  /** `fault` is the only state that takes colour (dark cockpit). */
  readonly tone: "nominal" | "fault" | "empty";
  readonly diskFreeGb: number | null;
  readonly diskLow: boolean;
  readonly jobsOk: number;
  readonly jobsTotal: number;
  readonly tailscale: MacTailscaleReadout | null;
  readonly battery: { readonly percent: number; readonly charging: boolean } | null;
  readonly memoryFreePercent: number | null;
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
  let jobsTotal = 0;
  const diskFreeGb = health === null ? null : Math.round(health.diskFreeGb);
  const diskLow = health !== null && health.diskFreeGb < LOW_DISK_GB;
  if (diskLow && diskFreeGb !== null) faults.push({ kind: "disk", freeGb: diskFreeGb });

  for (const job of health?.jobs ?? []) {
    if (!job.label.startsWith(MOCHA_JOB_PREFIX)) continue;
    jobsTotal += 1;
    if (job.exitCode === 0) jobsOk += 1;
    else faults.push({ kind: "exit", label: shortJobLabel(job.label), exitCode: job.exitCode });
  }

  let next: MacJobsStatus["next"] = null;
  for (const task of tasks) {
    if (!task.enabled) continue;
    jobsTotal += 1;
    if (task.lastRunStatus === "failed") faults.push({ kind: "task", label: task.title });
    else jobsOk += 1;
    if (task.nextRunAt !== null && (next === null || task.nextRunAt < next.at)) {
      next = { title: task.title, at: task.nextRunAt };
    }
  }

  const tailscaleReport = health?.tailscale;
  const tailscale: MacTailscaleReadout | null = tailscaleReport
    ? {
        state: tailscaleReport.state,
        running: tailscaleReport.state === "Running",
        version: tailscaleReport.version ?? null,
        onlinePeers: tailscaleReport.onlinePeers ?? null,
        totalPeers: tailscaleReport.totalPeers ?? null,
      }
    : null;
  if (tailscaleReport) {
    if (tailscale?.running === false)
      faults.push({ kind: "tailscale-down", state: tailscaleReport.state });
    for (const message of tailscaleReport.health ?? []) {
      if (/update|upgrade/i.test(message)) continue;
      faults.push({ kind: "tailscale-health", message });
    }
    if (
      tailscaleReport.updateAvailable === true ||
      (tailscaleReport.health ?? []).some((message) => /update|upgrade/i.test(message))
    ) {
      faults.push({ kind: "tailscale-update" });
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
    jobsTotal,
    tailscale,
    battery: health?.battery ?? null,
    memoryFreePercent: health?.memoryFreePercent ?? null,
    faults,
    staleHours,
    next,
  };
}
