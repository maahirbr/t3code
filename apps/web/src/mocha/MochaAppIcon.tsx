import { AppWindowIcon, ArrowUpRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { resolveAppIconKind, type AppIconKind, type AppTile } from "./mochaAppDeck.logic";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const dots = (points: ReadonlyArray<readonly [number, number]>, r = 1, opacity?: number) =>
  points.map(([cx, cy]) => (
    <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" opacity={opacity} />
  ));

/** Monochrome 16-unit marks: geometric nods to each app, drawn in the text colour. */
const MARKS: Record<Exclude<AppIconKind, "app" | "url">, ReactNode> = {
  bitwig: dots([
    [4, 4.5],
    [6.67, 4.5],
    [9.33, 4.5],
    [12, 4.5],
    [2.67, 8],
    [5.33, 8],
    [8, 8],
    [10.67, 8],
    [13.33, 8],
    [4, 11.5],
    [6.67, 11.5],
    [9.33, 11.5],
    [12, 11.5],
  ]),
  scansion: (
    <g {...STROKE}>
      <path d="M5 2.5v11" />
      <path d="M8 5h4.5M8 10h3" />
      <path d="M8 7.5h1.5" opacity={0.5} />
    </g>
  ),
  obsidian: (
    <g {...STROKE}>
      <path d="M8 1.75 12.75 6 10.5 14.25h-5L3.25 6Z" />
      <path d="M8 1.75 6.5 8l-1 6.25M6.5 8l6.25-2M6.5 8 3.25 6" />
    </g>
  ),
  figma: (
    <g fill="currentColor">
      <rect x="4.5" y="1.5" width="3.5" height="4.33" rx="1.75" />
      <rect x="8" y="1.5" width="3.5" height="4.33" rx="1.75" opacity={0.6} />
      <rect x="4.5" y="5.83" width="3.5" height="4.33" rx="1.75" opacity={0.8} />
      <circle cx="9.75" cy="8" r="1.75" opacity={0.6} />
      <path d="M4.5 12.33a1.75 2.17 0 0 1 1.75-2.16H8v2.16a1.75 2.17 0 0 1-3.5 0Z" opacity={0.8} />
    </g>
  ),
  tailscale: (
    <>
      {dots(
        [
          [3.5, 8],
          [8, 8],
          [12.5, 8],
          [8, 12.5],
        ],
        1.6,
      )}
      {dots(
        [
          [3.5, 3.5],
          [8, 3.5],
          [12.5, 3.5],
          [3.5, 12.5],
          [12.5, 12.5],
        ],
        1.6,
        0.35,
      )}
    </>
  ),
  comet: (
    <>
      <circle cx="11" cy="5" r="2.25" fill="currentColor" />
      <g {...STROKE}>
        <path d="M9.25 6.75 3 13" />
        <path d="M8.25 4.25 4.5 8" opacity={0.6} />
        <path d="M11.75 7.75 8 11.5" opacity={0.6} />
      </g>
    </>
  ),
  brave: (
    <g {...STROKE}>
      <path d="M5 2h6l1.5 1.75L13.5 6l-1.25 5L8 14.25 3.75 11 2.5 6l1-2.25Z" />
      <path d="M5.75 7.25 8 8.5l2.25-1.25M8 8.5v2.25M6.75 11.25 8 10.75l1.25.5" />
    </g>
  ),
  nailr: (
    <g {...STROKE}>
      <circle cx="8" cy="8" r="4.75" />
      <path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" />
      <circle cx="8" cy="8" r="0.75" fill="currentColor" stroke="none" />
    </g>
  ),
  cursor: (
    <g {...STROKE}>
      <path d="M8 1.75 13.5 4.9v6.2L8 14.25 2.5 11.1V4.9Z" />
      <path d="M2.5 4.9 8 8l5.5-3.1M8 8v6.25" opacity={0.5} />
    </g>
  ),
  vscode: (
    <g {...STROKE}>
      <path d="M11.5 2 13.75 3v10L11.5 14 4.5 7.5 2.25 9.25" />
      <path d="M11.5 2v12M11.5 14 4.5 8.5 2.25 6.75" />
    </g>
  ),
  chrome: (
    <g {...STROKE}>
      <circle cx="8" cy="8" r="6.25" />
      <circle cx="8" cy="8" r="2.5" />
      <path d="M8 5.5h5.75M5.83 9.25 2.95 4.25M10.17 9.25 7.3 14.2" />
    </g>
  ),
  arc: (
    <g {...STROKE}>
      <path d="M3 13.5 8 2.5l5 11" />
      <path d="M2.5 10.5c3.5-2 7.5-2 11 0" />
    </g>
  ),
  safari: (
    <g {...STROKE}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="m10.75 5.25-1.5 4-4 1.5 1.5-4Z" />
    </g>
  ),
  discord: (
    <g {...STROKE}>
      <path d="M4.25 4c1.25-.6 2.5-.9 3.75-.9s2.5.3 3.75.9c1.25 1.9 1.9 4 1.75 6.5-1 .9-2.1 1.4-3.25 1.7l-.75-1.2M4.25 4C3 5.9 2.35 8 2.5 10.5c1 .9 2.1 1.4 3.25 1.7l.75-1.2" />
      <circle cx="6" cy="8" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="10" cy="8" r="0.6" fill="currentColor" stroke="none" />
    </g>
  ),
  spotify: (
    <g {...STROKE}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M4.75 6.25c2.25-.75 4.5-.5 6.5.5M5.25 8.5c1.75-.5 3.5-.3 5 .5M5.75 10.6c1.25-.35 2.5-.2 3.5.35" />
    </g>
  ),
  slack: (
    <g {...STROKE} strokeWidth={1.75}>
      <path d="M6.5 2.75v4M9.5 9.25v4M2.75 9.5h4M9.25 6.5h4" />
    </g>
  ),
  linear: (
    <g {...STROKE}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M2.75 9.25 6.75 13.25M2.25 6.5l7.25 7.25M3.5 4.25l8.25 8.25" />
    </g>
  ),
  notion: (
    <g {...STROKE}>
      <path d="M3 3.25 10.75 2.5 13 4v9.25L5.25 14 3 12.25Z" />
      <path d="M6 6v5.5M6 6l4 5.5V6" />
    </g>
  ),
  terminal: (
    <g {...STROKE}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
      <path d="m4.5 6.25 2 1.75-2 1.75M8 10.25h3" />
    </g>
  ),
  finder: (
    <g {...STROKE}>
      <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="2.25" />
      <path d="M8.75 1.75C7.5 4.5 7 7 7.25 9.5H8.5c-.25 1.75 0 3.25.5 4.75" />
      <path d="M4.75 5.5v1M11.25 5.5v1M4.75 10.5c2 1.25 4.5 1.25 6.5 0" />
    </g>
  ),
  achudio: (
    <g {...STROKE}>
      <path d="M3 6.5v3M5.5 4.5v7M8 2.5v11M10.5 5v6M13 7v2" />
    </g>
  ),
  music: (
    <g {...STROKE}>
      <path d="M6 12V4.5l6.5-1.5v7.5" />
      <circle cx="4.5" cy="12" r="1.5" />
      <circle cx="11" cy="10.5" r="1.5" />
    </g>
  ),
};

export function MochaAppIcon(props: { readonly tile: AppTile }) {
  const kind = resolveAppIconKind(props.tile);
  if (kind === "app") return <AppWindowIcon aria-hidden className="size-3.5 shrink-0" />;
  if (kind === "url") return <ArrowUpRightIcon aria-hidden className="size-3.5 shrink-0" />;
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 shrink-0">
      {MARKS[kind]}
    </svg>
  );
}
