import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  agentThreadOfHome,
  agentThreadOfShell,
  deriveAgentActivity,
  type AgentThread,
} from "./agentHeatmap.logic";
import { localDay } from "./localTime.logic";

const TODAY = "2026-12-17";
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const thread = (
  key: string,
  family: AgentThread["family"],
  ...activeAt: string[]
): AgentThread => ({ key, family, activeAt });

describe("deriveAgentActivity", () => {
  it("colours a day by the model with the most threads", () => {
    const { days } = deriveAgentActivity(
      [
        thread("a", "opus", at(14)),
        thread("b", "opus", at(14)),
        thread("c", "fable", at(14)),
        thread("d", "neon", at(15)),
      ],
      TODAY,
    );
    expect(days).toEqual([
      { date: "2026-12-14", count: 3, family: "opus" },
      { date: "2026-12-15", count: 1, family: "neon" },
    ]);
  });

  it("prefers a known model over other models on a tie", () => {
    const { days } = deriveAgentActivity(
      [thread("a", "unknown", at(14)), thread("b", "sonnet", at(14))],
      TODAY,
    );
    expect(days[0]?.family).toBe("sonnet");
  });

  it("counts a thread once per day it was active and once in the total", () => {
    const activity = deriveAgentActivity(
      [thread("a", "fable", at(14, 9), at(14, 10), at(15, 1)), thread("a", "fable", at(14, 9))],
      TODAY,
    );
    expect(activity.days.map((day) => [day.date, day.count])).toEqual([
      ["2026-12-14", 1],
      ["2026-12-15", 1],
    ]);
    expect(activity.threadCount).toBe(1);
  });

  it("uses the local day, late at night too", () => {
    const { days } = deriveAgentActivity([thread("a", "fable", at(14, 23))], TODAY);
    expect(days[0]?.date).toBe("2026-12-14");
    expect(localDay(new Date(2026, 0, 5, 0, 1).getTime())).toBe("2026-01-05");
  });

  it("leaves out days outside the grid and unreadable times", () => {
    expect(
      deriveAgentActivity(
        [thread("a", "fable", "2024-01-01T00:00:00Z", at(19), "not a date")],
        TODAY,
      ),
    ).toEqual({ days: [], threadCount: 0 });
  });
});

describe("agent threads", () => {
  it("reads a Home thread and the same older settled shell alike", () => {
    const shell = {
      id: "t1",
      modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
      providerInstanceId: "claudeAgent",
      createdAt: DateTime.makeUnsafe("2026-12-01T10:00:00.000Z"),
      latestRunStartedAt: DateTime.makeUnsafe("2026-12-02T10:00:00.000Z"),
      latestRunCompletedAt: null,
    } as unknown as OrchestrationV2ThreadShell;
    const home = agentThreadOfHome({
      key: "env:t1",
      family: "opus",
      createdAt: "2026-12-01T10:00:00.000Z",
      runStartedAt: "2026-12-02T10:00:00.000Z",
      runCompletedAt: null,
    });
    expect(agentThreadOfShell("env" as EnvironmentId, shell)).toEqual(home);
  });
});
