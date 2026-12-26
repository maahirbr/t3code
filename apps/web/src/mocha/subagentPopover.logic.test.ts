import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { MODEL_HUES, MODEL_NEUTRAL_HUE } from "./threadStatusMark.logic";
import {
  compactAgeLabel,
  EMPTY_SUBAGENT_SUMMARY,
  mergeDescendantShells,
  omittedSubagentInputs,
  SETTLED_PREVIEW_LIMIT,
  sliceSubagents,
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
    expect(fable).toMatchObject({ modelTag: "FABLE", hue: MODEL_HUES.fable });
    expect(unknown).toMatchObject({ modelTag: null, hue: MODEL_NEUTRAL_HUE });
  });
});

describe("sliceSubagents", () => {
  const ids = (entries: ReadonlyArray<{ threadId: string }>) =>
    entries.map((entry) => entry.threadId);

  it("shows live children first and hides finished ones behind previous", () => {
    const { children } = summarizeSubagents([
      child("done-a", "ready", "2026-12-14T10:00:00Z"),
      child("run-a", "working", "2026-12-14T10:00:00Z"),
      child("done-b", "ready", "2026-12-14T11:00:00Z"),
      child("ask", "input", "2026-12-14T10:00:00Z"),
      child("run-b", "preparing", "2026-12-14T10:00:00Z"),
    ]);
    const collapsed = sliceSubagents(children, false);
    expect(ids(collapsed.visible)).toEqual(["ask", "run-a", "run-b"]);
    expect(collapsed).toMatchObject({ hiddenCount: 2, overflow: "previous" });
    const expanded = sliceSubagents(children, true);
    expect(ids(expanded.visible)).toEqual(["ask", "run-a", "run-b", "done-b", "done-a"]);
    expect(expanded).toMatchObject({ hiddenCount: 2, overflow: "previous" });
  });

  it("caps an all-finished branch at the newest six with a more count", () => {
    const { children } = summarizeSubagents(
      Array.from({ length: 9 }, (_, index) =>
        child(`done-${index}`, "ready", `2026-12-14T1${index}:00:00Z`),
      ),
    );
    const collapsed = sliceSubagents(children, false);
    expect(collapsed.visible).toHaveLength(SETTLED_PREVIEW_LIMIT);
    expect(collapsed.visible[0]?.threadId).toBe("done-8");
    expect(collapsed).toMatchObject({ hiddenCount: 3, overflow: "more" });
    expect(sliceSubagents(children, true).visible).toHaveLength(9);
  });

  it("has no overflow when everything fits", () => {
    const allLive = summarizeSubagents([
      child("a", "working", "2026-12-14T10:00:00Z"),
      child("b", "working", "2026-12-14T10:00:00Z"),
    ]).children;
    expect(sliceSubagents(allLive, false)).toEqual({
      visible: allLive,
      hiddenCount: 0,
      overflow: null,
    });
    const fewDone = summarizeSubagents([child("a", "ready", "2026-12-14T10:00:00Z")]).children;
    expect(sliceSubagents(fewDone, false)).toMatchObject({ hiddenCount: 0, overflow: null });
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

const shell = (
  id: string,
  parent: string | null,
  relationshipToParent: "fork" | "subagent" | null = "subagent",
  source = "live",
) => ({
  id: ThreadId.make(id),
  source,
  lineage: {
    parentThreadId: parent === null ? null : ThreadId.make(parent),
    relationshipToParent,
  },
});

describe("mergeDescendantShells", () => {
  const parent = ThreadId.make("parent");

  it("returns the live shells untouched without a family", () => {
    const live = [shell("a", "parent")];
    expect(mergeDescendantShells(parent, live, [])).toBe(live);
  });

  it("adds idle family children and nested ones, keeping live data on duplicates", () => {
    const merged = mergeDescendantShells(
      parent,
      [shell("a", "parent")],
      [
        shell("root", null, null, "family"),
        shell("parent", "root", "subagent", "family"),
        shell("a", "parent", "subagent", "family"),
        shell("b", "parent", "subagent", "family"),
        shell("b-child", "b", "subagent", "family"),
        shell("sibling", "root", "subagent", "family"),
        shell("fork", "parent", "fork", "family"),
        shell("fork-child", "fork", "subagent", "family"),
      ],
    );
    expect(merged.map((entry) => [entry.id, entry.source])).toEqual([
      ["a", "live"],
      ["b", "family"],
      ["b-child", "family"],
    ]);
  });
});

describe("omittedSubagentInputs", () => {
  const environmentId = EnvironmentId.make("env");
  const agent = (
    childThreadId: string | null,
    overrides: Partial<Parameters<typeof omittedSubagentInputs>[1][number]> = {},
  ): Parameters<typeof omittedSubagentInputs>[1][number] => ({
    childThreadId: childThreadId === null ? null : ThreadId.make(childThreadId),
    title: null,
    prompt: "Review the diff\nwith care",
    status: "completed",
    updatedAt: DateTime.makeUnsafe("2026-12-14T10:00:00Z"),
    model: "claude-opus-5-5",
    ...overrides,
  });

  it("lists children the shells omit, newest record per child, as cached fallback rows", () => {
    const inputs = omittedSubagentInputs(
      environmentId,
      [
        agent("idle", { title: "First pass", status: "running" }),
        agent("idle", { title: "Follow-up", status: "completed" }),
        agent("listed"),
        agent(null, { status: "running" }),
        agent("failed", { status: "failed" }),
      ],
      new Set([ThreadId.make("listed")]),
    );
    expect(inputs.map((input) => [input.threadId, input.title, input.status])).toEqual([
      ["idle", "Follow-up", "ready"],
      ["failed", "Review the diff", "failed"],
    ]);
    expect(summarizeSubagents(inputs).totalCount).toBe(2);
    expect(subagentCountLabel(summarizeSubagents(inputs))).toBe("2");
  });

  it("skips tasks delegated to a linked environment", () => {
    const remoteChild = {
      environmentId: EnvironmentId.make("other"),
      threadId: ThreadId.make("remote"),
    } as unknown as NonNullable<Parameters<typeof omittedSubagentInputs>[1][number]["remoteChild"]>;
    expect(
      omittedSubagentInputs(environmentId, [agent("remote", { remoteChild })], new Set()),
    ).toEqual([]);
  });
});
