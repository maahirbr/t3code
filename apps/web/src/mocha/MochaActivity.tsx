import * as Schema from "effect/Schema";
import { part, plural, T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { NEUTRAL_HUE, type GithubContributions } from "./ambientGlance.logic";
import { ContributionGrid } from "./ContributionGrid";
import {
  buildActivityGrid,
  githubGrid,
  type ActivityGrid,
  type GridCell,
} from "./githubGrid.logic";
import { modelLabel } from "./mochaHome.logic";
import {
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { resolveSimModelHue, type SimModelFamily } from "./simThreadStatus.logic";
import { useAgentActivity } from "./useAgentActivity";

const VIEWS = ["github", "agents"] as const;
type ActivityView = (typeof VIEWS)[number];
const VIEW_STORAGE_KEY = "mocha:activity-view:v1";
const ActivityViewSchema = Schema.Literals(VIEWS);

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const formatDay = (date: string) => dateFormatter.format(Date.parse(date));

// GitHub work has no model, so its squares stay neutral: colour belongs to models.
const githubHue = () => "var(--foreground)";

interface PanelProps {
  readonly id: string;
  readonly toggle: ReactNode;
  /** The Glance popover has room for the total only. */
  readonly compact: boolean;
}

function ActivityPanel(
  props: PanelProps & {
    readonly grid: ActivityGrid;
    readonly total: string;
    readonly account?: string;
    readonly hue: (cell: GridCell) => string;
    readonly describe: (cell: GridCell) => string;
  },
) {
  const gt = useGT();
  const { longestStreak } = props.grid;
  const streak = gt`${plural(
    { count: longestStreak },
    {
      one: part`longest streak ${{ count: longestStreak }} day`,
      other: part`longest streak ${{ count: longestStreak }} days`,
    },
  )}`;
  return (
    <section aria-labelledby={props.id} className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id={props.id} className="min-w-0 truncate">
          {props.compact ? props.total : `${props.total} · ${streak}`}
        </MochaSectionLabel>
        {props.toggle}
      </div>
      <div className="max-w-3xl">
        <ContributionGrid
          grid={props.grid}
          label={[props.account, props.total, streak].filter(Boolean).join(" · ")}
          hue={props.hue}
          describe={props.describe}
        />
      </div>
    </section>
  );
}

function GithubPanel({
  contributions,
  ...panel
}: PanelProps & { readonly contributions: GithubContributions }) {
  const gt = useGT();
  const grid = githubGrid(contributions.days);
  if (!grid) return null;
  const total = (count: number) =>
    gt`${plural(
      { count },
      {
        one: part`${{ count }} contribution`,
        other: part`${{ count }} contributions`,
      },
    )}`;
  return (
    <ActivityPanel
      {...panel}
      grid={grid}
      total={total(grid.total)}
      account={contributions.login}
      hue={githubHue}
      describe={(cell) => `${formatDay(cell.date)} · ${total(cell.count)}`}
    />
  );
}

/** Mounted only while it shows, because it reads older threads from the server. */
function AgentPanel(panel: PanelProps) {
  const gt = useGT();
  const { today, activity } = useAgentActivity();
  if (panel.toggle === null && activity.threadCount === 0) return null;
  const families = new Map(activity.days.map((day) => [day.date, day.family]));
  const familyOf = (cell: GridCell): SimModelFamily => families.get(cell.date) ?? "unknown";
  const total = (count: number) =>
    gt`${plural(
      { count },
      {
        one: part`${{ count }} thread`,
        other: part`${{ count }} threads`,
      },
    )}`;
  return (
    <ActivityPanel
      {...panel}
      grid={buildActivityGrid(activity.days, today)}
      total={total(activity.threadCount)}
      hue={(cell) => {
        const family = familyOf(cell);
        return family === "unknown" ? NEUTRAL_HUE : resolveSimModelHue(family);
      }}
      describe={(cell) =>
        [
          formatDay(cell.date),
          total(cell.count),
          cell.count > 0
            ? modelLabel({ family: familyOf(cell), model: gt`mostly other models` })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      }
    />
  );
}

function ViewToggle(props: {
  readonly view: ActivityView;
  readonly onView: (view: ActivityView) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="radiogroup"
      aria-label={gt`Activity grid`}
      className={cn(MOCHA_MONO_LABEL, "flex shrink-0 items-center gap-(--mocha-space-row)")}
    >
      {VIEWS.map((view, index) => (
        <span key={view} className="flex items-center gap-(--mocha-space-row)">
          {index > 0 ? <span aria-hidden>·</span> : null}
          <button
            type="button"
            role="radio"
            aria-checked={props.view === view}
            onClick={() => props.onView(view)}
            className={cn(
              "cursor-pointer rounded-sm uppercase outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
              props.view === view && "text-foreground",
            )}
          >
            {view === "github" ? <T>GitHub</T> : <T>Agents</T>}
          </button>
        </span>
      ))}
    </div>
  );
}

/**
 * The year in squares: GitHub contributions, or T3 threads coloured by the day's main model.
 * Without a contribution calendar in the feed only the agents' year is left, with no toggle.
 */
export function MochaActivity(props: {
  readonly id: string;
  readonly contributions: GithubContributions | null;
  readonly compact?: boolean;
}) {
  const [view, setView] = useLocalStorage(VIEW_STORAGE_KEY, "github", ActivityViewSchema);
  const { id, contributions, compact = false } = props;
  if (!contributions) return <AgentPanel id={id} compact={compact} toggle={null} />;
  const panel = { id, compact, toggle: <ViewToggle view={view} onView={setView} /> };
  return view === "github" ? (
    <GithubPanel {...panel} contributions={contributions} />
  ) : (
    <AgentPanel {...panel} />
  );
}
