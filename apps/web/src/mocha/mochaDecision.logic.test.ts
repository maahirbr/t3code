import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { activeProposedPlan } from "./mochaDecision.logic";

type Plans = ThreadStructure["plans"];
type Items = ThreadStructure["turnItems"];

function plan(id: string, status: "active" | "completed", markdown: string, inItem = false) {
  return {
    id,
    threadId: "t",
    runId: null,
    nodeId: "n",
    status,
    kind: "proposed_plan",
    markdown,
    ...(inItem ? { detailInTurnItem: true } : {}),
  } as unknown as Plans[number];
}

describe("activeProposedPlan", () => {
  it("reads the latest active proposed plan", () => {
    const plans = [plan("p1", "active", "# Old"), plan("p2", "completed", "# Done")];
    expect(activeProposedPlan({ plans, turnItems: [] })).toEqual({
      planId: "p1",
      markdown: "# Old",
    });
    expect(activeProposedPlan({ plans: [plan("p2", "completed", "# Done")], turnItems: [] })).toBe(
      null,
    );
    expect(activeProposedPlan(null)).toBe(null);
  });

  it("reads a plan kept in its turn item, and waits while that item is not loaded", () => {
    const plans = [plan("p1", "active", "", true)];
    const item = { type: "proposed_plan", planId: "p1", markdown: "# From item" };
    expect(activeProposedPlan({ plans, turnItems: [item] as unknown as Items })).toEqual({
      planId: "p1",
      markdown: "# From item",
    });
    expect(activeProposedPlan({ plans, turnItems: [] })).toBe(null);
  });
});
