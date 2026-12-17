import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { PlanId } from "@t3tools/contracts";

export interface ActiveProposedPlan {
  readonly planId: PlanId;
  readonly markdown: string;
}

/**
 * The plan a plan-ready thread waits on: the latest active proposed plan. A plan whose text lives
 * in its turn item reads it there; null while that item is outside the loaded window.
 */
export function activeProposedPlan(
  projection: Pick<ThreadStructure, "plans" | "turnItems"> | null,
): ActiveProposedPlan | null {
  if (projection === null) return null;
  const plan = projection.plans.findLast(
    (candidate) => candidate.kind === "proposed_plan" && candidate.status === "active",
  );
  if (plan === undefined || plan.kind !== "proposed_plan") return null;
  if (plan.detailInTurnItem !== true) {
    return plan.markdown.trim() === "" ? null : { planId: plan.id, markdown: plan.markdown };
  }
  const item = projection.turnItems.findLast(
    (candidate) => candidate.type === "proposed_plan" && candidate.planId === plan.id,
  );
  return item?.type === "proposed_plan" && item.markdown.trim() !== ""
    ? { planId: plan.id, markdown: item.markdown }
    : null;
}
