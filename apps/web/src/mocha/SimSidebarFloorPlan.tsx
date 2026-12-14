import { SimFloorPlan, type SimFloorPlanSpec } from "./SimFloorPlan";

// A tall, narrow plan: a spine leaving top and bottom, two rooms off it, and one bent corridor
// leaving the right edge toward the canvas.
const SIDEBAR_PLAN: SimFloorPlanSpec = {
  rooms: [
    [0.07, 0.14, 0.6, 0.13],
    [0.07, 0.6, 0.6, 0.15],
  ],
  paths: [
    [
      [0.82, -0.05],
      [0.82, 1.05],
    ],
    [
      [0.6, 0.2],
      [0.82, 0.2],
    ],
    [
      [0.37, 0.72],
      [0.37, 0.88],
      [1.1, 0.88],
    ],
  ],
  dots: [0.07, 0.34, 0.5, 0.16],
};

/** The sidebar's static Sim floor plan; renders nothing outside the "sim" look. */
export function SimSidebarFloorPlan() {
  return (
    <SimFloorPlan
      plan={SIDEBAR_PLAN}
      ground="var(--sidebar)"
      line="color-mix(in srgb, #fff 4.5%, var(--sidebar))"
    />
  );
}
