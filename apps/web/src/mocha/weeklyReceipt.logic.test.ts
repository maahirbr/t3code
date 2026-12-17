import { describe, expect, it } from "vite-plus/test";

import type { GithubFeed } from "./ambientGlance.logic";
import { deriveWeeklyReceipt, isoWeekKey, lastWeek } from "./weeklyReceipt.logic";

// Wednesday 16 Dec 2026, local time. Last week runs Mon 7 to Sun 13 Dec.
const NOW = new Date(2026, 11, 16, 9, 30).getTime();
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
const iso = (day: number, hour = 12) => new Date(at(day, hour)).toISOString();
const week = lastWeek(NOW);

const feed = (overrides: Partial<GithubFeed> = {}): GithubFeed => ({
  pushes: [],
  ci: [],
  releases: [],
  contributions: null,
  ...overrides,
});

describe("isoWeekKey", () => {
  it("names the ISO week, including weeks that cross a year", () => {
    expect(isoWeekKey(NOW)).toBe("2026-W51");
    expect(isoWeekKey(new Date(2026, 11, 14, 0, 5).getTime())).toBe("2026-W51");
    expect(isoWeekKey(new Date(2026, 11, 13, 23, 55).getTime())).toBe("2026-W50");
    expect(isoWeekKey(new Date(2027, 0, 1).getTime())).toBe("2026-W53");
    expect(isoWeekKey(new Date(2025, 11, 29).getTime())).toBe("2026-W01");
  });
});

describe("lastWeek", () => {
  it("runs Monday to Sunday in local time", () => {
    expect(week.firstDay).toBe("2026-12-07");
    expect(week.lastDay).toBe("2026-12-13");
    expect(week.start).toBe(new Date(2026, 11, 7).getTime());
    expect(week.end).toBe(new Date(2026, 11, 14).getTime());
  });
});

describe("deriveWeeklyReceipt", () => {
  it("counts settles, threads per model, contributions and releases inside the week", () => {
    const receipt = deriveWeeklyReceipt(
      {
        settled: [
          { key: "a", settledAt: at(7, 0) },
          { key: "a", settledAt: at(7, 0) },
          { key: "b", settledAt: at(13, 23) },
          { key: "c", settledAt: at(14, 0) },
          { key: "d", settledAt: at(6, 23) },
          { key: "e", settledAt: null },
        ],
        active: [
          { key: "a", family: "fable", activeAt: [iso(8), iso(9)] },
          { key: "b", family: "opus", activeAt: [iso(10)] },
          { key: "c", family: "opus", activeAt: [iso(12)] },
          { key: "d", family: "fable", activeAt: [iso(15)] },
        ],
        github: feed({
          releases: [
            { repo: "r", tag: "v1", ts: iso(9) },
            { repo: "r", tag: "v0", ts: iso(2) },
          ],
          contributions: {
            login: "me",
            days: [
              { date: "2026-12-06", count: 9 },
              { date: "2026-12-07", count: 3 },
              { date: "2026-12-13", count: 4 },
              { date: "2026-12-15", count: 1 },
            ],
          },
        }),
        cost: 41.5,
      },
      week,
    );
    expect(receipt).toEqual({
      settled: 2,
      models: [
        { family: "opus", threads: 2 },
        { family: "fable", threads: 1 },
      ],
      cost: 41.5,
      contributions: 7,
      releases: 1,
    });
  });

  it("leaves out contributions when the calendar stops before Sunday, and empty releases", () => {
    const receipt = deriveWeeklyReceipt(
      {
        settled: [{ key: "a", settledAt: at(8) }],
        active: [],
        github: feed({
          contributions: { login: "me", days: [{ date: "2026-12-10", count: 5 }] },
        }),
        cost: null,
      },
      week,
    );
    expect(receipt).toEqual({
      settled: 1,
      models: [],
      cost: null,
      contributions: null,
      releases: null,
    });
  });

  it("leaves settles and models unknown while older threads load, not zero", () => {
    expect(
      deriveWeeklyReceipt({ settled: null, active: null, github: null, cost: 12 }, week),
    ).toEqual({ settled: null, models: null, cost: 12, contributions: null, releases: null });
    expect(
      deriveWeeklyReceipt({ settled: null, active: null, github: null, cost: null }, week),
    ).toBe(null);
  });

  it("is null when the week left nothing", () => {
    expect(deriveWeeklyReceipt({ settled: [], active: [], github: null, cost: null }, week)).toBe(
      null,
    );
  });
});
