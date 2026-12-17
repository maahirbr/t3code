import { describe, expect, it } from "vite-plus/test";

import { buildActivityGrid, GRID_WEEKS, githubGrid, gridStart } from "./githubGrid.logic";

// A Thursday, so the last column holds five squares.
const LAST = "2026-12-17";

describe("buildActivityGrid", () => {
  it("draws 52 whole weeks and the current one, Sunday first", () => {
    const { cells } = buildActivityGrid([], LAST);
    expect(gridStart(LAST)).toBe("2025-12-14");
    expect(cells).toHaveLength((GRID_WEEKS - 1) * 7 + 5);
    expect(cells[0]).toMatchObject({ date: "2025-12-14", column: 0, row: 0, count: 0, level: 0 });
    expect(cells.at(-1)).toMatchObject({ date: LAST, column: 52, row: 4 });
  });

  it("starts a new column when the last day is a Sunday", () => {
    const { cells } = buildActivityGrid([], "2026-12-20");
    expect(cells).toHaveLength((GRID_WEEKS - 1) * 7 + 1);
    expect(cells.at(-1)).toMatchObject({ column: 52, row: 0 });
  });

  it("keeps small days apart when one day is huge", () => {
    const counts = [1, 2, 3, 90];
    const { cells } = buildActivityGrid(
      counts.map((count, index) => ({ date: `2026-12-1${index}`, count })),
      LAST,
    );
    expect(cells.filter((cell) => cell.count > 0).map((cell) => cell.level)).toEqual([1, 2, 3, 4]);
  });

  it("gives equal days one level", () => {
    const { cells } = buildActivityGrid(
      [
        { date: "2026-12-15", count: 2 },
        { date: "2026-12-17", count: 2 },
      ],
      LAST,
    );
    expect(cells.filter((cell) => cell.level > 0).map((cell) => cell.level)).toEqual([1, 1]);
  });

  it("totals the squares it shows and finds the longest streak across weeks", () => {
    const { total, longestStreak } = buildActivityGrid(
      [
        { date: "2020-01-01", count: 50 },
        { date: "2026-12-04", count: 1 },
        { date: "2026-12-05", count: 4 },
        { date: "2026-12-06", count: 2 },
        { date: "2026-12-16", count: 3 },
        { date: "2026-12-17", count: 1 },
      ],
      LAST,
    );
    expect(total).toBe(11);
    expect(longestStreak).toBe(3);
  });
});

describe("githubGrid", () => {
  it("ends on the calendar's newest day, in any order", () => {
    const grid = githubGrid([
      { date: "2026-12-16", count: 1 },
      { date: "2026-12-15", count: 0 },
    ]);
    expect(grid?.cells.at(-1)?.date).toBe("2026-12-16");
  });

  it("is null without days", () => {
    expect(githubGrid([])).toBeNull();
  });
});
