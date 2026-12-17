import { FloorPlan, type FloorPlanSpec } from "./FloorPlan";

// Rooms and corridors keep to the outer margins so the centred headline and composer stay clear.
const DRAFT_PLAN: FloorPlanSpec = {
  rooms: [
    [0.03, 0.05, 0.22, 0.24],
    [0.75, 0.71, 0.22, 0.24],
  ],
  paths: [
    [
      [0.2, 0.1],
      [0.94, 0.1],
      [0.94, 0.78],
    ],
    [
      [0.08, 0.24],
      [0.08, 0.9],
      [0.8, 0.9],
    ],
  ],
  dots: [0.84, 0.16, 0.12, 0.3],
  markers: [
    [0.05, 0.09, "01"],
    [0.77, 0.75, "02"],
  ],
};

/** The Sim floor plan behind the empty new-thread screen; null outside the Sim look. */
export function DraftFloorPlan() {
  return <FloorPlan plan={DRAFT_PLAN} />;
}
