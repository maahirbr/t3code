import { useState, type PointerEvent, type ReactNode } from "react";

import { Tooltip, TooltipPopup } from "../components/ui/tooltip";
import { GRID_WEEKS, type ActivityGrid, type GridCell, type GridLevel } from "./githubGrid.logic";
import { useMochaLook } from "./mochaLook";

const PITCH = 10;
const SQUARE = 8;
const LEVEL_OPACITY: Record<GridLevel, number> = { 0: 0.07, 1: 0.35, 2: 0.55, 3: 0.78, 4: 1 };

/**
 * A year of days as one static SVG that scales to its column. One tooltip serves every square:
 * the pointer's square becomes its anchor.
 */
export function ContributionGrid(props: {
  readonly grid: ActivityGrid;
  readonly label: string;
  readonly hue: (cell: GridCell) => string;
  readonly describe: (cell: GridCell) => ReactNode;
}) {
  const { cells } = props.grid;
  const radius = useMochaLook() === "mocha" ? 1 : 2;
  const [hover, setHover] = useState<{
    readonly index: number;
    readonly anchor: Element;
    readonly open: boolean;
  } | null>(null);
  const hovered = hover ? cells[hover.index] : undefined;

  const onPointerOver = (event: PointerEvent<SVGSVGElement>) => {
    const square = event.target;
    // The gaps between squares belong to the SVG itself and keep the last square's tooltip.
    if (!(square instanceof SVGRectElement)) return;
    setHover({ index: Number(square.dataset.index), anchor: square, open: true });
  };
  const close = () => setHover((current) => (current ? { ...current, open: false } : null));

  return (
    <>
      <svg
        role="img"
        aria-label={props.label}
        viewBox={`0 0 ${GRID_WEEKS * PITCH - (PITCH - SQUARE)} ${7 * PITCH - (PITCH - SQUARE)}`}
        className="block h-auto w-full"
        onPointerOver={onPointerOver}
        onPointerLeave={close}
      >
        {cells.map((cell, index) => (
          <rect
            key={cell.date}
            data-index={index}
            x={cell.column * PITCH}
            y={cell.row * PITCH}
            width={SQUARE}
            height={SQUARE}
            rx={radius}
            fill={cell.level === 0 ? "var(--foreground)" : props.hue(cell)}
            fillOpacity={LEVEL_OPACITY[cell.level]}
          />
        ))}
      </svg>
      <Tooltip
        open={hover?.open === true}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <TooltipPopup anchor={hover?.anchor} instantPosition>
          {hovered ? props.describe(hovered) : null}
        </TooltipPopup>
      </Tooltip>
    </>
  );
}
