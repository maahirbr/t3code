import { localDay } from "./agentHeatmap.logic";
import type { GlanceEvent, GlanceRelease } from "./ambientGlance.logic";
import { quotaName, type QuotaDetailRow } from "./quotaMeter.logic";

export const PLANNER_DAYS = 14;

/** `at` is null for an all-day event, which has a day but no time. */
export interface DayEntry {
  readonly kind: "event" | "release" | "reset";
  readonly id: string;
  readonly label: string;
  readonly at: number | null;
  /** Only a reset belongs to a model, so only a reset has a colour. */
  readonly hue: string | null;
}

export interface PlannerDay {
  readonly key: string;
  /** Local midnight. */
  readonly start: number;
  readonly entries: ReadonlyArray<DayEntry>;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The local day and time a feed stamp names. A bare date is that day everywhere, not UTC's. */
export function feedMoment(
  stamp: string,
): { readonly day: string; readonly at: number | null } | null {
  if (DATE_ONLY.test(stamp)) return { day: stamp, at: null };
  const at = Date.parse(stamp);
  return Number.isFinite(at) ? { day: localDay(at), at } : null;
}

/** Fourteen local days from today. Anything outside them drops off. */
export function derivePlannerDays(input: {
  readonly now: number;
  readonly events: ReadonlyArray<GlanceEvent>;
  readonly releases: ReadonlyArray<GlanceRelease>;
  readonly resets: ReadonlyArray<
    Pick<QuotaDetailRow, "key" | "model" | "sublabel" | "color" | "resetsAt">
  >;
}): ReadonlyArray<PlannerDay> {
  const today = new Date(input.now);
  const days = Array.from({ length: PLANNER_DAYS }, (_, offset) => {
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    ).getTime();
    return { key: localDay(start), start, entries: [] as DayEntry[] };
  });
  const byKey = new Map(days.map((day) => [day.key, day.entries]));
  const put = (day: string, entry: DayEntry) => byKey.get(day)?.push(entry);

  for (const event of input.events) {
    const moment = feedMoment(event.startsAt);
    if (moment === null) continue;
    const id = `event:${event.id}`;
    put(moment.day, { kind: "event", id, label: event.title, at: moment.at, hue: null });
  }
  for (const release of input.releases) {
    const moment = feedMoment(release.ts);
    if (moment === null) continue;
    const repo = release.repo.split("/").at(-1) ?? release.repo;
    put(moment.day, {
      kind: "release",
      id: `release:${release.repo}:${release.tag}`,
      label: `${repo} ${release.tag}`,
      at: moment.at,
      hue: null,
    });
  }
  for (const reset of input.resets) {
    // A five-hour window resets several times a day, which is no news for a day's square.
    if (reset.resetsAt === null || reset.sublabel === "5h") continue;
    put(localDay(reset.resetsAt), {
      kind: "reset",
      id: `reset:${reset.key}`,
      label: quotaName(reset.model, reset.sublabel),
      at: reset.resetsAt,
      hue: reset.color,
    });
  }
  return days.map((day) => ({
    ...day,
    entries: day.entries.toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id)),
  }));
}

export interface Agenda {
  /** Today's events in order; `past` once they have ended. */
  readonly today: ReadonlyArray<{ readonly event: GlanceEvent; readonly past: boolean }>;
  /** The first event after today, only when nothing is left today. */
  readonly next: { readonly event: GlanceEvent; readonly start: number } | null;
}

const ONE_HOUR = 60 * 60_000;

export function deriveAgenda(events: ReadonlyArray<GlanceEvent>, now: number): Agenda {
  const today = localDay(now);
  const rows = events
    .flatMap((event) => {
      const moment = feedMoment(event.startsAt);
      if (moment === null) return [];
      // A bare date parsed with a local time is local midnight.
      const start = moment.at ?? Date.parse(`${moment.day}T00:00`);
      const end = event.endsAt === undefined ? null : feedMoment(event.endsAt);
      const endAt = moment.at === null ? null : (end?.at ?? moment.at + ONE_HOUR);
      return [{ event, day: moment.day, start, past: endAt !== null && endAt <= now }];
    })
    .toSorted((a, b) => a.start - b.start || a.event.id.localeCompare(b.event.id));
  const todays = rows.filter((row) => row.day === today);
  const upcoming = rows.find((row) => row.day > today);
  return {
    today: todays.map(({ event, past }) => ({ event, past })),
    next:
      upcoming && todays.every((row) => row.past)
        ? { event: upcoming.event, start: upcoming.start }
        : null,
  };
}
