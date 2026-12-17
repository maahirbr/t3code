import { useId, useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "../lib/observeResize";

import { useMochaLook } from "./mochaLook";

/**
 * Fractions of the box: rooms are [x, y, w, h], paths are polylines, dots is one [x, y, w, h] zone,
 * markers are [x, y, label] blueprint ticks.
 */
export interface SimFloorPlanSpec {
  readonly rooms: ReadonlyArray<readonly [number, number, number, number]>;
  readonly paths: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  readonly dots?: readonly [number, number, number, number];
  readonly markers?: ReadonlyArray<readonly [number, number, string]>;
}

// From wireframes/mocha-layer-v1.html: 32px corridors, room radius 16, bend inner radius 12.
const CW = 32;
const RR = 16;
const RI = 12;
const R = RI + CW / 2;

function corridor(points: ReadonlyArray<readonly [number, number]>): string {
  const [first] = points;
  if (!first) return "";
  let d = `M${first[0]} ${first[1]}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [ax, ay] = points[index - 1]!;
    const [px, py] = points[index]!;
    const [bx, by] = points[index + 1]!;
    const la = Math.hypot(px - ax, py - ay);
    const lb = Math.hypot(bx - px, by - py);
    const ux = (px - ax) / la;
    const uy = (py - ay) / la;
    const vx = (bx - px) / lb;
    const vy = (by - py) / lb;
    const sweep = ux * vy - uy * vx > 0 ? 1 : 0;
    d += ` L${px - ux * R} ${py - uy * R} A${R} ${R} 0 0 ${sweep} ${px + vx * R} ${py + vy * R}`;
  }
  const last = points[points.length - 1]!;
  return `${d} L${last[0]} ${last[1]}`;
}

function PlanLayer(props: {
  rooms: ReadonlyArray<readonly [number, number, number, number]>;
  paths: ReadonlyArray<string>;
  grow: number;
  paint: string;
}) {
  const { grow, paint } = props;
  return (
    <g fill={paint} stroke={paint}>
      {props.rooms.map(([x, y, w, h]) => (
        <rect
          key={`${x},${y},${w},${h}`}
          x={x - grow}
          y={y - grow}
          width={w + 2 * grow}
          height={h + 2 * grow}
          rx={RR + grow}
          stroke="none"
        />
      ))}
      {props.paths.map((d) => (
        <path key={d} d={d} fill="none" strokeWidth={CW + 2 * grow} />
      ))}
    </g>
  );
}

/**
 * The Sim floor plan: every room and corridor painted 1px larger in the line colour, then again in
 * the ground colour, so their union reads as one outline. Static: it redraws only on resize.
 */
export function SimFloorPlan({
  plan: planOrLayout,
  ground = "var(--background)",
  line: lineColor,
}: {
  /** A function lays the plan out for the measured box, so it can follow the content's edges. */
  readonly plan: SimFloorPlanSpec | ((w: number, h: number) => SimFloorPlanSpec);
  readonly ground?: string;
  readonly line?: string;
}) {
  const line = lineColor ?? `color-mix(in srgb, #fff 7.5%, ${ground})`;
  const look = useMochaLook();
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const patternId = `mocha-plan-${useId().replace(/[^\w-]/g, "")}`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The plan's pixel geometry follows the host box, which only ResizeObserver reports.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || look !== "sim") return;
    const measure = () => {
      const w = Math.round(host.clientWidth);
      const h = Math.round(host.clientHeight);
      setSize((current) => (current && current.w === w && current.h === h ? current : { w, h }));
    };
    measure();
    return observeResize(host, measure);
  }, [look]);

  if (look !== "sim") return null;
  const W = size?.w ?? 0;
  const H = size?.h ?? 0;
  const plan = typeof planOrLayout === "function" ? planOrLayout(W || 1, H || 1) : planOrLayout;
  const rooms = plan.rooms.map(([x, y, w, h]) => [x * W, y * H, w * W, h * H] as const);
  const paths = plan.paths.map((points) =>
    corridor(points.map(([x, y]) => [x * W, y * H] as const)),
  );
  return (
    <div
      ref={hostRef}
      aria-hidden
      data-mocha-sim-floor-plan=""
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      {size ? (
        // Block, so an unstyled host cannot grow by the inline baseline gap and loop the observer.
        <svg width={W} height={H} display="block" className="absolute inset-0 text-foreground/15">
          {plan.dots ? (
            <>
              <defs>
                <pattern id={patternId} width="8" height="8" patternUnits="userSpaceOnUse">
                  <circle cx="4" cy="4" r=".75" fill="currentColor" />
                </pattern>
              </defs>
              <rect
                x={plan.dots[0] * W}
                y={plan.dots[1] * H}
                width={plan.dots[2] * W}
                height={plan.dots[3] * H}
                fill={`url(#${patternId})`}
              />
            </>
          ) : null}
          <PlanLayer rooms={rooms} paths={paths} grow={1} paint={line} />
          <PlanLayer rooms={rooms} paths={paths} grow={0} paint={ground} />
          {plan.markers?.map(([mx, my, label]) => {
            const x = mx * W;
            const y = my * H;
            return (
              <g key={label}>
                <path d={`M${x - 3} ${y}h6M${x} ${y - 3}v6`} stroke={line} strokeWidth={1} />
                <text
                  x={x + 7}
                  y={y + 3}
                  fill="currentColor"
                  fontFamily="var(--font-mono)"
                  fontSize="9"
                  letterSpacing="0.08em"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}
