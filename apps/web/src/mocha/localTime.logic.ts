const pad2 = (value: number) => String(value).padStart(2, "0");

/** HH:MM on the local clock. */
export function formatClock(at: number): string {
  const date = new Date(at);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** The user's own calendar day, not UTC's: late-evening work belongs to that evening. */
export function localDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function isSameLocalDay(at: number | null, now: number): boolean {
  if (at === null) return false;
  const a = new Date(at);
  const b = new Date(now);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function parseIsoMs(iso: string | null | undefined): number | null {
  const value = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(value) ? value : null;
}

export function minutesBetween(then: number, now: number): number {
  return Math.max(0, Math.floor((now - then) / 60_000));
}

const SIX_DAYS_MS = 6 * 24 * 60 * 60_000;

/** `20:00` today, `Sun 20:00` in the coming week, else `28 Dec 20:00`. An all-day stamp has no time. */
export function formatWhen(
  at: number,
  now: number,
  locale: string | undefined,
  allDay = false,
): string {
  if (!allDay && isSameLocalDay(at, now)) return formatClock(at);
  // Not seven, so the same weekday a week ahead never reads as today's.
  const named = at > now && at - now < SIX_DAYS_MS;
  const day = new Date(at).toLocaleDateString(
    locale,
    named || allDay ? { weekday: "short" } : { day: "numeric", month: "short" },
  );
  return allDay ? day : `${day} ${formatClock(at)}`;
}
