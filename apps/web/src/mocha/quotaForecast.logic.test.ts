import { describe, expect, it } from "vite-plus/test";

import {
  forecastExhaustion,
  formatForecastGap,
  formatForecastTime,
  pickEarliestForecast,
  quotaWindowMs,
} from "./quotaForecast.logic";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const RESET = Date.parse("2026-12-17T12:00:00.000Z");
const WINDOW_START = RESET - WEEK;

function forecast(usedPercent: number, now: number, resetsAt: number | null = RESET) {
  return forecastExhaustion({ usedPercent, resetsAt, windowMs: WEEK, now });
}

describe("quotaForecast.logic", () => {
  it("maps window kinds to lengths and leaves unknown kinds out", () => {
    expect(quotaWindowMs("session")).toBe(5 * HOUR);
    expect(quotaWindowMs("weekly")).toBe(WEEK);
    expect(quotaWindowMs("monthly")).toBeNull();
    expect(quotaWindowMs("other")).toBeNull();
  });

  it("projects a linear burn from the window start", () => {
    expect(forecast(50, WINDOW_START + 2 * DAY)).toBe(WINDOW_START + 4 * DAY);
  });

  it("stays quiet when the limit lasts until the reset", () => {
    expect(forecast(50, WINDOW_START + 4 * DAY)).toBeNull();
    expect(forecast(50, WINDOW_START + 3.5 * DAY)).toBeNull();
  });

  it.each([
    ["nothing used", 0],
    ["negative usage", -5],
    ["already out", 100],
    ["not a number", Number.NaN],
  ])("returns null for %s", (_label, used) => {
    expect(forecast(used, WINDOW_START + 2 * DAY)).toBeNull();
  });

  it("returns null without a reset time or window length", () => {
    expect(forecast(50, WINDOW_START + 2 * DAY, null)).toBeNull();
    expect(
      forecastExhaustion({ usedPercent: 50, resetsAt: RESET, windowMs: null, now: RESET - DAY }),
    ).toBeNull();
  });

  it("ignores a window that just reset", () => {
    expect(forecast(10, WINDOW_START + HOUR)).toBeNull();
  });

  it("returns null when the clock sits outside the window", () => {
    expect(forecast(50, WINDOW_START - HOUR)).toBeNull();
    expect(forecast(50, RESET)).toBeNull();
    expect(forecast(50, RESET + HOUR)).toBeNull();
  });

  it("formats same-day times bare and later days with a weekday", () => {
    const now = new Date(2026, 11, 14, 9, 0).getTime();
    expect(formatForecastTime(new Date(2026, 11, 14, 14, 5).getTime(), now)).toBe("14:05");
    expect(formatForecastTime(new Date(2026, 11, 16, 14, 0).getTime(), now)).toBe("Wed 14:00");
  });

  it("formats the gap to reset in the largest whole unit", () => {
    expect(formatForecastGap(2.5 * DAY)).toBe("2d");
    expect(formatForecastGap(5.5 * HOUR)).toBe("5h");
    expect(formatForecastGap(40 * 60_000)).toBe("40m");
    expect(formatForecastGap(10_000)).toBe("1m");
  });

  it("picks the earliest forecast row", () => {
    const rows = [
      { key: "a", exhaustsAt: null, resetsAt: RESET },
      { key: "b", exhaustsAt: RESET - DAY, resetsAt: RESET },
      { key: "c", exhaustsAt: RESET - 2 * DAY, resetsAt: RESET },
    ];
    expect(pickEarliestForecast(rows)?.key).toBe("c");
    expect(pickEarliestForecast(rows.slice(0, 1))).toBeNull();
  });
});
