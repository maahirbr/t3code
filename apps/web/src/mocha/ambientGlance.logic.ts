import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

// Fork-only: scheduled feed writers drop these into the Mocha hub (scripts/mocha-github-feed.mjs).
export const GITHUB_FEED_PATH = "state/github-feed.json";
export const WORKSPACE_FEED_PATH = "state/workspace-feed.json";
export const GLANCE_SEEN_STORAGE_KEY = "mocha:glance-seen:v1";
export const MEETING_SOON_MS = 10 * 60_000;

const Push = Schema.Struct({
  id: Schema.String,
  repo: Schema.String,
  branch: Schema.String,
  commits: Schema.Number,
  summary: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  ts: Schema.String,
  url: Schema.optional(Schema.String),
});
export type GlancePush = typeof Push.Type;

const Ci = Schema.Struct({
  id: Schema.String,
  repo: Schema.String,
  workflow: Schema.String,
  status: Schema.Literals(["passed", "failed", "running"]),
  ts: Schema.String,
  url: Schema.optional(Schema.String),
});
export type GlanceCi = typeof Ci.Type;

const Release = Schema.Struct({
  repo: Schema.String,
  tag: Schema.String,
  name: Schema.optional(Schema.String),
  ts: Schema.String,
  url: Schema.optional(Schema.String),
});
export type GlanceRelease = typeof Release.Type;

const ContributionDay = Schema.Struct({
  date: Schema.String.check(Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)),
  count: Schema.Number,
});

export interface GithubContributions {
  readonly login: string;
  readonly days: readonly (typeof ContributionDay.Type)[];
}

const Mail = Schema.Struct({
  id: Schema.String,
  subject: Schema.String,
  from: Schema.String,
  time: Schema.String,
  url: Schema.optional(Schema.String),
});
export type GlanceMail = typeof Mail.Type;

const CalendarEvent = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  startsAt: Schema.String,
  endsAt: Schema.optional(Schema.String),
  joinUrl: Schema.optional(Schema.String),
});
export type GlanceEvent = typeof CalendarEvent.Type;

export interface GithubFeed {
  readonly pushes: readonly GlancePush[];
  readonly ci: readonly GlanceCi[];
  readonly releases: readonly GlanceRelease[];
  /** The account's contribution calendar; null when the feed writer left it out. */
  readonly contributions: GithubContributions | null;
}

export interface WorkspaceFeed {
  readonly mail: readonly GlanceMail[];
  readonly events: readonly GlanceEvent[];
}

const decoders = {
  push: Schema.decodeUnknownOption(Push),
  ci: Schema.decodeUnknownOption(Ci),
  release: Schema.decodeUnknownOption(Release),
  mail: Schema.decodeUnknownOption(Mail),
  event: Schema.decodeUnknownOption(CalendarEvent),
  contributionDay: Schema.decodeUnknownOption(ContributionDay),
};

function parseObject(contents: string | null): Record<string, unknown> | null {
  if (!contents?.trim()) return null;
  try {
    const value: unknown = JSON.parse(contents);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Keeps the well-formed entries of a feed list, so one bad row never hides the rest. */
function decodeList<A>(value: unknown, decode: (input: unknown) => Option.Option<A>): A[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => Option.toArray(decode(item)));
}

/** Accepts only https: URLs so untrusted feed files cannot inject javascript:, file:, or data: links. */
export function safeExternalUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

function withSafeUrlField<
  T extends { readonly url?: string | undefined; readonly joinUrl?: string | undefined },
>(item: T, field: "url" | "joinUrl"): T {
  const safe = safeExternalUrl(item[field]);
  if (safe === item[field]) return item;
  const copy: Record<string, unknown> = { ...item };
  if (safe === undefined) delete copy[field];
  else copy[field] = safe;
  return copy as T;
}

function parseContributions(value: unknown): GithubContributions | null {
  if (typeof value !== "object" || value === null) return null;
  const { login, days } = value as Record<string, unknown>;
  const valid = decodeList(days, decoders.contributionDay);
  return typeof login === "string" && valid.length > 0 ? { login, days: valid } : null;
}

/** Null when the file is missing, empty or not a JSON object. */
export function parseGithubFeed(contents: string | null): GithubFeed | null {
  const raw = parseObject(contents);
  if (!raw) return null;
  return {
    pushes: decodeList(raw.pushes, decoders.push).map((item) => withSafeUrlField(item, "url")),
    ci: decodeList(raw.ci, decoders.ci).map((item) => withSafeUrlField(item, "url")),
    releases: decodeList(raw.releases, decoders.release).map((item) =>
      withSafeUrlField(item, "url"),
    ),
    contributions: parseContributions(raw.contributions),
  };
}

export function parseWorkspaceFeed(contents: string | null): WorkspaceFeed | null {
  const raw = parseObject(contents);
  if (!raw) return null;
  return {
    mail: decodeList(raw.mail, decoders.mail).map((item) => withSafeUrlField(item, "url")),
    events: decodeList(raw.events, decoders.event).map((item) => withSafeUrlField(item, "joinUrl")),
  };
}

const time = (iso: string | undefined) => {
  const ms = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

const newestFirst = <A>(items: readonly A[], at: (item: A) => number | null) =>
  items.toSorted((a, b) => (at(b) ?? 0) - (at(a) ?? 0));

// HEX x Sim model hues: a push takes the colour of the model that made it.
const MODEL_HUES: Record<string, string> = {
  opus: "#14e900",
  fable: "#fb58e2",
  neon: "#30c3f8",
  sonnet: "#ffd200",
};
export const NEUTRAL_HUE = "var(--muted-foreground)";

export function modelHue(model: string | undefined): string {
  if (!model) return NEUTRAL_HUE;
  const key = Object.keys(MODEL_HUES).find((name) => model.toLowerCase().includes(name));
  return key ? MODEL_HUES[key]! : NEUTRAL_HUE;
}

/** Minutes until the next meeting, or "now" while one runs. Null outside the 10 minute window. */
export function nextMeetingSoon(events: readonly GlanceEvent[], now: number): string | null {
  let soonest: number | null = null;
  for (const event of events) {
    const start = time(event.startsAt);
    if (start === null) continue;
    const end = time(event.endsAt);
    if (start <= now && end !== null && end > now) return "now";
    const until = start - now;
    if (until > 0 && until <= MEETING_SOON_MS && (soonest === null || until < soonest)) {
      soonest = until;
    }
  }
  return soonest === null ? null : `${Math.ceil(soonest / 60_000)}m`;
}

export interface GlanceSnapshot {
  readonly pushes: readonly GlancePush[];
  readonly ci: readonly GlanceCi[];
  readonly mail: readonly GlanceMail[];
  readonly events: readonly GlanceEvent[];
  /** Pushes, CI runs and dated mail newer than the last time the popover opened. */
  readonly newIds: ReadonlySet<string>;
  readonly meetingSoon: string | null;
  readonly contributions: GithubContributions | null;
  readonly isEmpty: boolean;
}

const MAX_PUSHES = 4;
const MAX_CI = 3;
const MAX_MAIL = 3;
const MAX_EVENTS = 2;

export function deriveGlanceSnapshot(input: {
  readonly github: GithubFeed | null;
  readonly workspace: WorkspaceFeed | null;
  readonly seenAt: number | null;
  readonly now: number;
}): GlanceSnapshot {
  const { github, workspace, seenAt, now } = input;
  const pushes = newestFirst(github?.pushes ?? [], (push) => time(push.ts)).slice(0, MAX_PUSHES);
  const ci = newestFirst(github?.ci ?? [], (run) => time(run.ts)).slice(0, MAX_CI);
  const mail = (workspace?.mail ?? []).slice(0, MAX_MAIL);
  const events = (workspace?.events ?? [])
    .filter((event) => {
      const start = time(event.startsAt);
      if (start === null) return false;
      return start > now || (time(event.endsAt) ?? start) > now;
    })
    .toSorted((a, b) => (time(a.startsAt) ?? 0) - (time(b.startsAt) ?? 0))
    .slice(0, MAX_EVENTS);

  const isNew = (ts: string) => {
    const at = time(ts);
    return at !== null && (seenAt === null || at > seenAt);
  };
  const newIds = new Set<string>();
  for (const push of pushes) if (isNew(push.ts)) newIds.add(push.id);
  for (const run of ci) if (isNew(run.ts)) newIds.add(run.id);
  for (const item of mail) if (isNew(item.time)) newIds.add(item.id);

  return {
    pushes,
    ci,
    mail,
    events,
    newIds,
    meetingSoon: nextMeetingSoon(workspace?.events ?? [], now),
    contributions: github?.contributions ?? null,
    isEmpty:
      pushes.length + ci.length + mail.length + events.length === 0 && !github?.contributions,
  };
}

/** Clock time for an ISO stamp; anything else (a writer's own "09:12") shows as written. */
export function formatGlanceTime(value: string): string {
  const at = time(value);
  if (at === null) return value;
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

const listeners = new Set<() => void>();
let seenAt: number | null = null;
let lastRaw: string | null | undefined;

function load(): number | null {
  if (typeof window === "undefined") return seenAt;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(GLANCE_SEEN_STORAGE_KEY);
  } catch {
    return seenAt;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    const parsed = raw === null ? Number.NaN : Number(raw);
    seenAt = Number.isFinite(parsed) ? parsed : null;
  }
  return seenAt;
}

function emit() {
  for (const listener of listeners) listener();
}

export function readGlanceSeenAt(): number | null {
  return load();
}

export function markGlanceSeen(now: number): void {
  if ((load() ?? Number.NEGATIVE_INFINITY) >= now) return;
  seenAt = now;
  try {
    const raw = String(now);
    window.localStorage.setItem(GLANCE_SEEN_STORAGE_KEY, raw);
    lastRaw = raw;
  } catch {}
  emit();
}

let unsubscribeStorage: (() => void) | null = null;

export function subscribeGlanceSeenAt(listener: () => void): () => void {
  listeners.add(listener);
  if (unsubscribeStorage === null && typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== GLANCE_SEEN_STORAGE_KEY && event.key !== null) return;
      const before = seenAt;
      if (load() !== before) emit();
    };
    window.addEventListener("storage", onStorage);
    unsubscribeStorage = () => window.removeEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      unsubscribeStorage?.();
      unsubscribeStorage = null;
    }
  };
}

export function useGlanceSeenAt(): number | null {
  return useSyncExternalStore(subscribeGlanceSeenAt, readGlanceSeenAt, () => null);
}
