/** One square's data. `date` is a calendar day, `YYYY-MM-DD`, with no time zone. */
export interface GridDay {
  readonly date: string;
  readonly count: number;
}

export type GridLevel = 0 | 1 | 2 | 3 | 4;

export interface GridCell extends GridDay {
  /** Week, oldest first. */
  readonly column: number;
  /** Weekday, Sunday first, as on GitHub. */
  readonly row: number;
  readonly level: GridLevel;
}

export interface ActivityGrid {
  readonly cells: ReadonlyArray<GridCell>;
  readonly total: number;
  readonly longestStreak: number;
}

/** 52 whole weeks and the current one. */
export const GRID_WEEKS = 53;
const DAY_MS = 86_400_000;

const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The Sunday the grid starts on when its last square is `lastDate`. */
export function gridStart(lastDate: string): string {
  const last = dayMs(lastDate);
  return toDate(last - (new Date(last).getUTCDay() + (GRID_WEEKS - 1) * 7) * DAY_MS);
}

/**
 * Levels split the active days into quarters, as GitHub does, so one huge day does not push every
 * other day down to the faintest square.
 */
function levelOf(counts: ReadonlyArray<number>): (count: number) => GridLevel {
  const active = counts.filter((count) => count > 0).toSorted((a, b) => a - b);
  const quartile = (share: number) => active[Math.ceil(active.length * share) - 1] ?? 0;
  const [low, middle, high] = [quartile(0.25), quartile(0.5), quartile(0.75)];
  return (count) => {
    if (count <= 0) return 0;
    if (count <= low) return 1;
    if (count <= middle) return 2;
    return count <= high ? 3 : 4;
  };
}

/** Squares for every day from `gridStart` to `lastDate`; a day with no entry is an empty square. */
export function buildActivityGrid(days: ReadonlyArray<GridDay>, lastDate: string): ActivityGrid {
  const counts = new Map(days.map((day) => [day.date, Math.max(0, day.count)]));
  const start = dayMs(gridStart(lastDate));
  const squares = Array.from({ length: (dayMs(lastDate) - start) / DAY_MS + 1 }, (_, index) => {
    const date = toDate(start + index * DAY_MS);
    return { date, count: counts.get(date) ?? 0, column: Math.floor(index / 7), row: index % 7 };
  });
  const level = levelOf(squares.map((square) => square.count));
  let total = 0;
  let streak = 0;
  let longestStreak = 0;
  for (const { count } of squares) {
    total += count;
    streak = count > 0 ? streak + 1 : 0;
    longestStreak = Math.max(longestStreak, streak);
  }
  return {
    cells: squares.map((square) => ({ ...square, level: level(square.count) })),
    total,
    longestStreak,
  };
}

/** The GitHub calendar as a grid that ends on its own newest day; null when it has no days. */
export function githubGrid(days: ReadonlyArray<GridDay>): ActivityGrid | null {
  const last = days.reduce((newest, day) => (day.date > newest ? day.date : newest), "");
  return last === "" ? null : buildActivityGrid(days, last);
}
