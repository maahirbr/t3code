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
