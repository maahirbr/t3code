import { part, plural, useGT } from "gt-react";

import type { GithubContributions } from "./ambientGlance.logic";
import { ContributionGrid } from "./ContributionGrid";
import { githubGrid, type GridCell } from "./githubGrid.logic";
import { MOCHA_SECTION, MOCHA_SECTION_HEADER, MochaSectionLabel } from "./MochaSectionLabel";

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const formatDay = (date: string) => dateFormatter.format(Date.parse(date));

// GitHub work has no model, so its squares stay neutral: colour belongs to models.
const githubHue = () => "var(--foreground)";

/** The year's GitHub contributions; nothing when the feed carries no calendar. */
export function MochaActivity(props: {
  readonly id: string;
  readonly contributions: GithubContributions | null;
  /** The Glance popover has room for the total only. */
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const grid = props.contributions && githubGrid(props.contributions.days);
  if (!grid) return null;
  const contributions = (count: number) =>
    gt`${plural(
      { count },
      {
        one: part`${{ count }} contribution`,
        other: part`${{ count }} contributions`,
      },
    )}`;
  const streak = gt`${plural(
    { count: grid.longestStreak },
    {
      one: part`longest streak ${{ count: grid.longestStreak }} day`,
      other: part`longest streak ${{ count: grid.longestStreak }} days`,
    },
  )}`;
  const summary = [contributions(grid.total), streak];
  return (
    <section aria-labelledby={props.id} className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id={props.id} className="min-w-0 truncate">
          {(props.compact ? summary.slice(0, 1) : summary).join(" · ")}
        </MochaSectionLabel>
      </div>
      <div className="max-w-3xl">
        <ContributionGrid
          grid={grid}
          label={[props.contributions?.login, ...summary].join(" · ")}
          hue={githubHue}
          describe={(cell: GridCell) => `${formatDay(cell.date)} · ${contributions(cell.count)}`}
        />
      </div>
    </section>
  );
}
