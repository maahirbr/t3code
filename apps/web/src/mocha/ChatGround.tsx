import type { CSSProperties } from "react";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";

import { useMochaLook } from "./mochaLook";

// The left wall stands outside the timeline minimap, the right one inside the details card's clearance.
const WALL_LEFT = 28;
const WALL_RIGHT = 16;
const FLOOR = 8;
const RADIUS = 16;
const HALF_CORRIDOR = 16;
const MIN_GUTTER = 40;

/**
 * One room around the chat column, open to the header, with a corridor out of each gutter wide
 * enough to hold one: the Mocha Home plan, carried on. Outlines only, so nothing covers the chat.
 */
function roomPath(width: number, height: number, left: number, right: number): string {
  const bottom = height - FLOOR;
  const leftDoor = Math.round(height * 0.62);
  const rightDoor = Math.round(height * 0.3);
  const leftWall =
    left < MIN_GUTTER
      ? `M${left} 0V${bottom - RADIUS}`
      : `M${left} 0V${leftDoor - HALF_CORRIDOR}H0M0 ${leftDoor + HALF_CORRIDOR}H${left}V${bottom - RADIUS}`;
  const floor = `A${RADIUS} ${RADIUS} 0 0 0 ${left + RADIUS} ${bottom}H${right - RADIUS}A${RADIUS} ${RADIUS} 0 0 0 ${right} ${bottom - RADIUS}`;
  const rightWall =
    width - right < MIN_GUTTER
      ? "V0"
      : `V${rightDoor + HALF_CORRIDOR}H${width}M${width} ${rightDoor - HALF_CORRIDOR}H${right}V0`;
  return leftWall + floor + rightWall;
}

/** What the Mocha look draws behind a conversation: the room, or a skin's grid in the margins. */
export function ChatGround({ isDraft }: { readonly isDraft: boolean }) {
  const look = useMochaLook();
  const canvas = useChatCanvas();
  if (look !== "mocha" || canvas === null) return null;
  const { width, height } = canvas.container;
  const { chat, htmlPreview } = canvas.layout;
  const left = Math.round(Math.min(chat.left, htmlPreview.left) - WALL_LEFT) + 0.5;
  const right =
    Math.round(
      Math.max(chat.left + chat.width, htmlPreview.left + htmlPreview.width) + WALL_RIGHT,
    ) - 0.5;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        data-mocha-chat-margins={isDraft ? "draft" : "chat"}
        className="absolute inset-0"
        style={
          {
            "--mocha-column-start": `${left}px`,
            "--mocha-column-end": `${right}px`,
          } as CSSProperties
        }
      />
      {isDraft || left < 0 || right > width || height < 160 ? null : (
        <svg
          data-mocha-floor-plan=""
          width={width}
          height={height}
          display="block"
          className="absolute inset-0"
        >
          <path
            d={roomPath(width, height, left, right)}
            fill="none"
            stroke="var(--mocha-plan-line)"
          />
        </svg>
      )}
    </div>
  );
}
