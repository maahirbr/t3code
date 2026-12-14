import { describe, expect, it } from "vite-plus/test";

import { deriveMacJobsStatus, parseMacHealth, type ScheduledTaskInput } from "./macJobs.logic";

const NOW = Date.parse("2026-12-14T15:00:00.000Z");

const health = (overrides: Record<string, unknown> = {}) =>
  parseMacHealth(
    JSON.stringify({
      updatedAt: "2026-12-14T14:30:00.000Z",
      diskFreeGb: 42.4,
      diskTotalGb: 494,
      jobs: [
        { label: "com.mocha.vault-backup", exitCode: 0 },
        { label: "com.mocha.mac-report", exitCode: 0, running: true },
        { label: "com.apple.other", exitCode: 1 },
      ],
      ...overrides,
    }),
  );

const task = (overrides: Partial<ScheduledTaskInput> = {}): ScheduledTaskInput => ({
  title: "Morning briefing",
  enabled: true,
  lastRunStatus: "succeeded",
  nextRunAt: "2026-12-15T02:00:00.000Z",
  ...overrides,
});

describe("parseMacHealth", () => {
  it("accepts the minimal shape and rejects anything else", () => {
    expect(parseMacHealth('{"updatedAt":"x","diskFreeGb":10}')).toEqual({
      updatedAt: "x",
      diskFreeGb: 10,
    });
    expect(parseMacHealth('{"diskFreeGb":"10"}')).toBeNull();
    expect(parseMacHealth("not json")).toBeNull();
  });
});

describe("deriveMacJobsStatus", () => {
  it("stays nominal with room on disk and clean exits, counting only com.mocha jobs", () => {
    const status = deriveMacJobsStatus(health(), [task()], NOW);
    expect(status).toMatchObject({
      tone: "nominal",
      diskFreeGb: 42,
      diskLow: false,
      jobsOk: 3,
      jobsTotal: 3,
      tailscale: null,
      battery: null,
      memoryFreePercent: null,
      faults: [],
      staleHours: null,
      next: { title: "Morning briefing", at: "2026-12-15T02:00:00.000Z" },
    });
  });

  it("lights up for low disk, a non-zero exit, or a failed T3 task", () => {
    const status = deriveMacJobsStatus(
      health({
        diskFreeGb: 9.6,
        jobs: [{ label: "com.mocha.vault-backup", exitCode: 78 }],
      }),
      [
        task({ lastRunStatus: "failed", title: "Skill miner" }),
        task({ enabled: false, lastRunStatus: "failed" }),
      ],
      NOW,
    );
    expect(status.tone).toBe("fault");
    expect(status.faults).toEqual([
      { kind: "disk", freeGb: 10 },
      { kind: "exit", label: "vault-backup", exitCode: 78 },
      { kind: "task", label: "Skill miner" },
    ]);
  });

  it("keeps old reports valid and reads the newer probes when present", () => {
    const status = deriveMacJobsStatus(
      health({
        tailscale: {
          state: "Running",
          version: "1.106.3",
          onlinePeers: 1,
          totalPeers: 2,
          health: [],
          updateAvailable: false,
        },
        battery: { percent: 15, charging: false },
        memoryFreePercent: 44,
      }),
      [],
      NOW,
    );
    expect(status).toMatchObject({
      tone: "nominal",
      tailscale: { state: "Running", running: true, onlinePeers: 1, totalPeers: 2 },
      battery: { percent: 15, charging: false },
      memoryFreePercent: 44,
    });
  });

  it("flags disk under 20 GB and every Tailscale problem", () => {
    const status = deriveMacJobsStatus(
      health({
        diskFreeGb: 19.4,
        jobs: [],
        tailscale: {
          state: "Stopped",
          health: ["Tailscale is not connected", "An update is available"],
        },
      }),
      [],
      NOW,
    );
    expect(status.faults).toEqual([
      { kind: "disk", freeGb: 19 },
      { kind: "tailscale-down", state: "Stopped" },
      { kind: "tailscale-health", message: "Tailscale is not connected" },
      { kind: "tailscale-update" },
    ]);
  });

  it("notes a stale report without calling it a fault", () => {
    const status = deriveMacJobsStatus(health({ updatedAt: "2026-12-14T03:00:00.000Z" }), [], NOW);
    expect(status.tone).toBe("nominal");
    expect(status.staleHours).toBe(12);
  });

  it("is empty with neither a report nor tasks", () => {
    expect(deriveMacJobsStatus(null, [], NOW)).toMatchObject({ tone: "empty", diskFreeGb: null });
    expect(deriveMacJobsStatus(null, [task()], NOW).tone).toBe("nominal");
  });
});
