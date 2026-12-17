import { describe, expect, it } from "vite-plus/test";

import { derivePlannerDays, PLANNER_DAYS } from "./mochaPlanner.logic";

const NOW = new Date(2026, 11, 17, 21, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
const event = (id: string, startsAt: string) => ({ id, title: id, startsAt });
const reset = (key: string, sublabel: string | null, when: Date) =>
  ({ key, model: "fable", sublabel, color: "#fb58e2", resetsAt: when.getTime() }) as const;

describe("derivePlannerDays", () => {
  it("puts each item on its local day and drops what falls outside", () => {
    const days = derivePlannerDays({
      now: NOW,
      events: [
        event("late", at(18, 23).toISOString()),
        event("early", at(18, 9).toISOString()),
        event("yesterday", at(16, 9).toISOString()),
        event("after", at(31, 9).toISOString()),
        event("broken", "soon"),
      ],
      releases: [{ repo: "me/mocha", tag: "v2.4", ts: at(17, 8).toISOString() }],
      resets: [reset("weekly", "weekly", at(24, 13)), reset("session", "5h", at(17, 23))],
    });
    expect(days).toHaveLength(PLANNER_DAYS);
    expect(days[0]?.key).toBe("2026-12-17");
    expect(days.at(-1)?.key).toBe("2026-12-30");
    expect(days.flatMap((day) => day.entries.map((entry) => `${day.key} ${entry.label}`))).toEqual([
      "2026-12-17 mocha v2.4",
      "2026-12-18 early",
      "2026-12-18 late",
      "2026-12-24 Fable 7d",
    ]);
  });

  it("keeps an all-day event on its own date in every time zone", () => {
    const days = derivePlannerDays({
      now: NOW,
      events: [event("holiday", "2026-12-25")],
      releases: [],
      resets: [],
    });
    expect(days.find((day) => day.entries.length > 0)).toMatchObject({
      key: "2026-12-25",
      entries: [{ at: null }],
    });
  });
});
