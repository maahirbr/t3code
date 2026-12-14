import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { SIM_MODEL_HUES, SIM_NEUTRAL_HUE } from "./simThreadStatus.logic";
import {
  compactAgeLabel,
  EMPTY_SUBAGENT_SUMMARY,
  filterSubagents,
  subagentCountLabel,
  summarizeSubagents,
  type SubagentChildInput,
} from "./subagentPopover.logic";

const child = (
  id: string,
  status: SubagentChildInput["status"],
  updatedAt: string,
  model = "claude-opus-5-5",
): SubagentChildInput => ({
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make(id),
  title: id,
  status,
  updatedAt,
  modelIds: [model],
});

describe("summarizeSubagents", () => {
  it("returns the empty summary for no children", () => {
    const summary = summarizeSubagents([]);
    expect(summary).toBe(EMPTY_SUBAGENT_SUMMARY);
    expect(summary.totalCount).toBe(0);
  });

  it("sorts needs-attention, then running, then most recent finished", () => {
    const summary = summarizeSubagents([
      child("old-done", "ready", "2026-12-14T10:00:00Z"),
      child("working", "working", "2026-12-14T09:00:00Z"),
      child("new-done", "ready", "2026-12-14T11:00:00Z"),
      child("failed", "failed", "2026-12-14T08:00:00Z"),
      child("approval", "approval", "2026-12-14T12:00:00Z"),
      child("preparing", "preparing", "2026-12-14T12:30:00Z"),
    ]);
    expect(summary.children.map((entry) => entry.threadId)).toEqual([
      "approval",
      "failed",
      "preparing",
      "working",
      "new-done",
      "old-done",
    ]);
    expect(summary.totalCount).toBe(6);
    expect(summary.runningCount).toBe(2);
    expect(summary.attentionCount).toBe(2);
  });

  it("resolves model tag and hue, staying neutral for unknown models", () => {
    const [fable, unknown] = summarizeSubagents([
      child("a", "working", "2026-12-14T12:00:00Z", "claude-fable-5-2"),
      child("b", "ready", "2026-12-14T11:00:00Z", "gpt-6"),
    ]).children;
    expect(fable).toMatchObject({ modelTag: "FABLE", hue: SIM_MODEL_HUES.fable });
    expect(unknown).toMatchObject({ modelTag: null, hue: SIM_NEUTRAL_HUE });
  });
});

describe("filterSubagents", () => {
  const summary = summarizeSubagents([
    child("done", "ready", "2026-12-14T10:00:00Z"),
    child("run", "working", "2026-12-14T10:00:00Z"),
    child("ask", "input", "2026-12-14T10:00:00Z"),
  ]);

  it("live keeps running and needs-attention children", () => {
    expect(filterSubagents(summary.children, "live").map((entry) => entry.threadId)).toEqual([
      "ask",
      "run",
    ]);
  });

  it("all keeps every child", () => {
    expect(filterSubagents(summary.children, "all")).toHaveLength(3);
  });
});

describe("labels", () => {
  it("counts running over total only while some run", () => {
    expect(
      subagentCountLabel(summarizeSubagents([child("a", "working", "2026-12-14T10:00:00Z")])),
    ).toBe("1/1");
    expect(
      subagentCountLabel(summarizeSubagents([child("a", "ready", "2026-12-14T10:00:00Z")])),
    ).toBe("1");
  });

  it.each([
    [30_000, "now"],
    [5 * 60_000, "5m"],
    [3 * 3_600_000, "3h"],
    [50 * 3_600_000, "2d"],
  ])("%i ms ago reads %s", (ago, label) => {
    expect(compactAgeLabel(1_000_000_000 - ago, 1_000_000_000)).toBe(label);
  });
});
