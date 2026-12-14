import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const KIND_WINDOW_MS: Partial<Record<LimitPoolWindow["kind"], number>> = {
  session: 5 * HOUR,
  weekly: 7 * DAY,
};

// Right after a reset, a few percent of early use extrapolates to false alarms.
const MIN_ELAPSED_SHARE = 0.05;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function quotaWindowMs(kind: LimitPoolWindow["kind"]): number | null {
  return KIND_WINDOW_MS[kind] ?? null;
}

/** Linear burn from the window start. Returns the exhaustion time only when it beats the reset. */
export function forecastExhaustion(input: {
  readonly usedPercent: number;
  readonly resetsAt: number | null;
  readonly windowMs: number | null;
  readonly now: number;
}): number | null {
  const { usedPercent, resetsAt, windowMs, now } = input;
  if (resetsAt === null || windowMs === null || !Number.isFinite(usedPercent)) return null;
  if (usedPercent <= 0 || usedPercent >= 100) return null;
  const windowStart = resetsAt - windowMs;
  const elapsed = now - windowStart;
  // Out-of-range elapsed time means the clocks disagree or the reset has already passed.
  if (elapsed < windowMs * MIN_ELAPSED_SHARE || elapsed >= windowMs) return null;
  const exhaustAt = windowStart + (elapsed * 100) / usedPercent;
  return exhaustAt < resetsAt ? exhaustAt : null;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Forecasts land inside a window of at most 7 days, so a weekday is never ambiguous. */
export function formatForecastTime(at: number, now: number): string {
  const atDate = new Date(at);
  const nowDate = new Date(now);
  const time = `${pad2(atDate.getHours())}:${pad2(atDate.getMinutes())}`;
  const sameDay =
    atDate.getFullYear() === nowDate.getFullYear() &&
    atDate.getMonth() === nowDate.getMonth() &&
    atDate.getDate() === nowDate.getDate();
  return sameDay ? time : `${WEEKDAYS[atDate.getDay()]} ${time}`;
}

export function formatForecastGap(ms: number): string {
  if (ms >= DAY) return `${Math.floor(ms / DAY)}d`;
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)}h`;
  return `${Math.max(1, Math.floor(ms / MINUTE))}m`;
}

export function pickEarliestForecast<
  Row extends { readonly exhaustsAt: number | null; readonly resetsAt: number | null },
>(rows: readonly Row[]): (Row & { readonly exhaustsAt: number; readonly resetsAt: number }) | null {
  let earliest: (Row & { readonly exhaustsAt: number; readonly resetsAt: number }) | null = null;
  for (const row of rows) {
    const { exhaustsAt, resetsAt } = row;
    if (exhaustsAt === null || resetsAt === null) continue;
    if (earliest === null || exhaustsAt < earliest.exhaustsAt) {
      earliest = { ...row, exhaustsAt, resetsAt };
    }
  }
  return earliest;
}
