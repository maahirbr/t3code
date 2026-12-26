import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { safeExternalUrl, type GlanceEvent, type GlanceMail } from "./ambientGlance.logic";
import { CONTEXT_FULL_PERCENT, type ContextReadings } from "./contextReadings";
import { deriveGoneQuiet, type GoneQuietSnoozes } from "./goneQuiet.logic";
import { minutesBetween, parseIsoMs } from "./localTime.logic";
import {
  deriveNeedsYou,
  isParked,
  isRunning,
  laneLabel,
  quotaState,
  type MochaHomeThread,
} from "./mochaHome.logic";
import { feedMoment } from "./mochaPlanner.logic";
import { launchLimits, WARN_FORECAST_MS, WARN_USED_PERCENT } from "./quotaAwareLaunch.logic";
import { quotaName, type QuotaDetailRow } from "./quotaMeter.logic";
import { dueMs, sortReminders, type Reminder } from "./reminders.logic";
import { queuedLaunches } from "./runAtReset.logic";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const SUGGESTION_LIMIT = 3;

/**
 * One fixed number per kind, highest first: what you asked for, then what has a deadline (an event,
 * a quota window), then what can wait. "Not useful" twice takes `DEMOTION` off a kind. A due
 * reminder then lands at 55, behind one calendar and one usage row, so it always keeps its place.
 */
const RANK = {
  reminder: 100,
  calendar: 80,
  usage: 60,
  brief: 50,
  context: 40,
  mail: 30,
  quiet: 20,
} as const;
const DEMOTION = 45;

export type SuggestionKind = keyof typeof RANK;
const SUGGESTION_KINDS = Object.keys(RANK) as ReadonlyArray<SuggestionKind>;

/** Kinds that may take more than one of the three rows. */
const REPEATS: ReadonlySet<SuggestionKind> = new Set(["reminder", "brief"]);

export type SuggestionFact =
  | {
      readonly type: "reminder";
      readonly reminder: Reminder;
      /** Null for free text, and for a thread that is no longer listed. */
      readonly thread: MochaHomeThread | null;
    }
  | {
      readonly type: "travel";
      readonly title: string;
      /** Local midnight for an all-day event. */
      readonly at: number;
      readonly allDay: boolean;
      readonly work: UnsentWork;
    }
  | {
      readonly type: "meeting";
      readonly title: string;
      readonly at: number;
      readonly thread: MochaHomeThread;
      readonly runMinutes: number;
    }
  | {
      readonly type: "lane-back";
      readonly lane: string;
      readonly resetAt: number;
      readonly waiting: number;
      readonly thread: MochaHomeThread;
    }
  | { readonly type: "queue-early"; readonly title: string; readonly runsAt: number }
  | {
      readonly type: "lane-low";
      readonly lane: string;
      readonly usedPercent: number;
      readonly resetsAt: number;
      /** When the lane runs out at the current pace, if that is before its reset. */
      readonly exhaustsAt: number | null;
    }
  | {
      readonly type: "lane-spare";
      readonly lane: string;
      readonly leftPercent: number;
      readonly resetsAt: number;
    }
  | { readonly type: "context"; readonly thread: MochaHomeThread; readonly usedPercent: number }
  | {
      readonly type: "mail";
      readonly from: string;
      readonly subject: string;
      readonly url: string;
    }
  | { readonly type: "quiet"; readonly thread: MochaHomeThread; readonly idleDays: number }
  | {
      readonly type: "brief";
      readonly text: string;
      readonly why: string;
      readonly thread: MochaHomeThread | null;
      readonly url: string | null;
    };

export interface Suggestion {
  /** Names this occurrence, so hiding it never hides the next one. */
  readonly id: string;
  readonly kind: SuggestionKind;
  /** What the row is about. Two rows never share a subject. */
  readonly subjects: ReadonlyArray<string>;
  readonly fact: SuggestionFact;
}

const threadSubject = (thread: MochaHomeThread) => `thread:${thread.key}`;

// Reminders

export function dueReminders<R extends Reminder>(
  reminders: ReadonlyArray<R>,
  now: number,
): ReadonlyArray<R> {
  return sortReminders(reminders).filter((reminder) => dueMs(reminder) <= now);
}

function reminderSuggestions(
  reminders: ReadonlyArray<Reminder>,
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
): ReadonlyArray<Suggestion> {
  return dueReminders(reminders, now).map((reminder) => {
    const thread =
      threads.find(
        (candidate) =>
          candidate.threadId === reminder.threadId &&
          candidate.environmentId === reminder.environmentId,
      ) ?? null;
    return {
      id: `reminder:${reminder.id}:${reminder.dueAt}`,
      kind: "reminder",
      subjects: [`reminder:${reminder.id}`, ...(thread === null ? [] : [threadSubject(thread)])],
      fact: { type: "reminder", reminder, thread },
    };
  });
}

// Calendar

const TRAVEL_WINDOW_MS = 48 * HOUR_MS;
const MEETING_WINDOW_MS = 30 * MINUTE_MS;
const LONG_RUN_MINUTES = 30;

// "Train" is also a verb here: "train the model" is work, "train to Bandung" is travel.
const TRAVEL =
  /\b(?:flights?|fly(?:ing)?|airport|boarding|train(?!\s+(?:the|a|an|on|new|our|my|models?)\b))\b|✈/i;

export function isTravelTitle(title: string): boolean {
  return TRAVEL.test(title);
}

/** A travel event from now to 48 hours ahead, all-day events by their local day. */
export function nextTravel(
  events: ReadonlyArray<GlanceEvent>,
  now: number,
): { readonly event: GlanceEvent; readonly at: number; readonly allDay: boolean } | null {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return (
    events
      .flatMap((event) => {
        if (!isTravelTitle(event.title)) return [];
        const moment = feedMoment(event.startsAt);
        if (moment === null) return [];
        const allDay = moment.at === null;
        const at = moment.at ?? Date.parse(`${moment.day}T00:00`);
        return at >= (allDay ? midnight : now) && at <= now + TRAVEL_WINDOW_MS
          ? [{ event, at, allDay }]
          : [];
      })
      .toSorted((a, b) => a.at - b.at || a.event.id.localeCompare(b.event.id))[0] ?? null
  );
}

/** Work in a project folder that has not left the machine. */
export interface UnsentWork {
  readonly projectKey: string;
  readonly projectTitle: string;
  readonly folder: string;
  readonly unpushed: number;
  readonly uncommitted: number;
  /** The project's newest thread, where the prompt is drafted. */
  readonly thread: MochaHomeThread;
}

/** The draft asks to see the commits first. Nothing is sent until the user sends it. */
export function unsentWorkPrompt(work: Pick<UnsentWork, "folder">): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- An agent prompt stays English.
  return `Commit and push the open work in ${work.folder}. First show me the uncommitted files and the unpushed commits, grouped into the commits you would make, and wait for my go-ahead before you commit or push.`;
}

function calendarSuggestions(
  input: Pick<SuggestionInput, "events" | "unsentWork" | "threads" | "now">,
): ReadonlyArray<Suggestion> {
  const { now } = input;
  const found: Suggestion[] = [];
  const soon = input.events
    .flatMap((event) => {
      const at = feedMoment(event.startsAt)?.at ?? null;
      return at !== null && at > now && at <= now + MEETING_WINDOW_MS && !isTravelTitle(event.title)
        ? [{ event, at }]
        : [];
    })
    .toSorted((a, b) => a.at - b.at)[0];
  if (soon !== undefined) {
    const asking = deriveNeedsYou(input.threads, now)
      .filter(({ kind }) => kind === "approval" || kind === "input" || kind === "action")
      .map(({ thread }) => {
        const startedAt = parseIsoMs(thread.runStartedAt);
        return { thread, runMinutes: startedAt === null ? 0 : minutesBetween(startedAt, now) };
      })
      .filter((item) => item.runMinutes >= LONG_RUN_MINUTES)
      .toSorted((a, b) => b.runMinutes - a.runMinutes)[0];
    if (asking !== undefined) {
      found.push({
        id: `meeting:${soon.event.id}:${asking.thread.key}`,
        kind: "calendar",
        subjects: [`event:${soon.event.id}`, threadSubject(asking.thread)],
        fact: { type: "meeting", title: soon.event.title, at: soon.at, ...asking },
      });
    }
  }
  const travel = nextTravel(input.events, now);
  const work = input.unsentWork
    .filter((candidate) => candidate.unpushed + candidate.uncommitted > 0)
    .toSorted((a, b) => b.unpushed + b.uncommitted - (a.unpushed + a.uncommitted))[0];
  if (travel !== null && work !== undefined) {
    found.push({
      id: `travel:${travel.event.id}:${work.projectKey}`,
      kind: "calendar",
      subjects: [`event:${travel.event.id}`, threadSubject(work.thread)],
      fact: {
        type: "travel",
        title: travel.event.title,
        at: travel.at,
        allDay: travel.allDay,
        work,
      },
    });
  }
  return found;
}

// Usage

const BACK_WINDOW_MS = 12 * HOUR_MS;
const SPARE_WINDOW_MS = DAY_MS;
const SPARE_USED_PERCENT = 50;

/** A quota window that is nearly spent, or one with much left that resets within a day. */
export interface LaneFact {
  readonly type: "low" | "spare";
  readonly key: string;
  readonly lane: string;
  readonly usedPercent: number;
  readonly resetsAt: number;
  readonly exhaustsAt: number | null;
}

/**
 * Home reads this as text, so provider pushes that change nothing here do not render it again.
 * The extra-usage budget is money, not a lane. A 5-hour window that is mostly free is normal.
 */
export function laneFacts(
  rows: ReadonlyArray<
    Pick<
      QuotaDetailRow,
      "key" | "model" | "sublabel" | "usedPercent" | "exhausted" | "resetsAt" | "exhaustsAt"
    >
  >,
  now: number,
): ReadonlyArray<LaneFact> {
  return rows.flatMap((row): LaneFact[] => {
    if (row.model === "claudeSpend" || row.exhausted || row.resetsAt === null) return [];
    const type =
      row.usedPercent >= WARN_USED_PERCENT ||
      (row.exhaustsAt !== null && row.exhaustsAt - now <= WARN_FORECAST_MS)
        ? "low"
        : row.sublabel !== "5h" &&
            row.usedPercent <= SPARE_USED_PERCENT &&
            row.resetsAt - now <= SPARE_WINDOW_MS
          ? "spare"
          : null;
    if (type === null) return [];
    return [
      {
        type,
        key: row.key,
        lane: quotaName(row.model, row.sublabel),
        usedPercent: row.usedPercent,
        resetsAt: row.resetsAt,
        // To the minute: the forecast moves by seconds on every push.
        exhaustsAt:
          row.exhaustsAt === null ? null : Math.round(row.exhaustsAt / MINUTE_MS) * MINUTE_MS,
      },
    ];
  });
}

/** A launch queued for a reset, although no window that meters its model is nearly spent now. */
export interface EarlyLaunch {
  readonly id: string;
  readonly title: string;
  readonly runsAt: number;
}

// The server starts a due launch by itself within minutes.
const QUEUE_GRACE_MS = 5 * MINUTE_MS;

export function earlyLaunches(
  tasks: ReadonlyArray<ScheduledTask>,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver" | "usageLimits">>,
  now: number,
): ReadonlyArray<EarlyLaunch> {
  return queuedLaunches(tasks).flatMap((task) => {
    const runsAt = Date.parse(task.nextRunAt);
    const { instanceId, model } = task.modelSelection;
    const provider = providers.find((candidate) => candidate.instanceId === instanceId);
    if (provider === undefined || runsAt - now <= QUEUE_GRACE_MS) return [];
    const limits = launchLimits(provider, model, now);
    return limits.length > 0 && limits.every((limit) => limit.usedPercent < WARN_USED_PERCENT)
      ? [{ id: task.id, title: task.title, runsAt }]
      : [];
  });
}

// Providers move a reset by a few seconds between reads.
const resetKey = (at: number) => Math.round(at / HOUR_MS);

function usageSuggestions(
  input: Pick<SuggestionInput, "threads" | "quotaKey" | "lanes" | "earlyLaunches" | "now">,
): ReadonlyArray<Suggestion> {
  const { now } = input;
  const stopped = input.threads
    .flatMap((thread) => {
      const resetAt = parseIsoMs(thread.limit?.resetAt);
      return resetAt !== null &&
        resetAt <= now &&
        now - resetAt <= BACK_WINDOW_MS &&
        thread.limit?.recovery?.autoResume !== true &&
        thread.muteLevel !== "all" &&
        !isParked(thread, now) &&
        quotaState(thread.family, input.quotaKey) !== "out"
        ? [{ thread, resetAt, lane: laneLabel(thread) }]
        : [];
    })
    .toSorted((a, b) => b.resetAt - a.resetAt || a.thread.key.localeCompare(b.thread.key));
  const [back] = stopped;
  const found: Suggestion[] = [];
  if (back !== undefined) {
    const same = stopped.filter((item) => item.lane === back.lane);
    found.push({
      id: `lane-back:${back.lane}:${resetKey(back.resetAt)}`,
      kind: "usage",
      subjects: [`lane:${back.lane}`, threadSubject(back.thread)],
      fact: { type: "lane-back", waiting: same.length, ...back },
    });
  }
  for (const launch of input.earlyLaunches) {
    found.push({
      id: `queue-early:${launch.id}`,
      kind: "usage",
      subjects: [`launch:${launch.id}`],
      fact: { type: "queue-early", title: launch.title, runsAt: launch.runsAt },
    });
  }
  const soonest = input.lanes.toSorted((a, b) => a.resetsAt - b.resetsAt);
  for (const lane of soonest.filter((fact) => fact.type === "low")) {
    found.push({
      id: `lane-low:${lane.key}:${resetKey(lane.resetsAt)}`,
      kind: "usage",
      subjects: [`lane:${lane.lane}`],
      fact: {
        type: "lane-low",
        lane: lane.lane,
        usedPercent: lane.usedPercent,
        resetsAt: lane.resetsAt,
        exhaustsAt: lane.exhaustsAt,
      },
    });
  }
  for (const lane of soonest.filter((fact) => fact.type === "spare")) {
    found.push({
      id: `lane-spare:${lane.key}:${resetKey(lane.resetsAt)}`,
      kind: "usage",
      subjects: [`lane:${lane.lane}`],
      fact: {
        type: "lane-spare",
        lane: lane.lane,
        leftPercent: 100 - lane.usedPercent,
        resetsAt: lane.resetsAt,
      },
    });
  }
  return found;
}

// Context

function contextSuggestions(
  input: Pick<SuggestionInput, "threads" | "readings" | "now">,
): ReadonlyArray<Suggestion> {
  const listed = new Set(deriveNeedsYou(input.threads, input.now).map((item) => item.thread.key));
  return input.threads
    .flatMap((thread) => {
      const reading = input.readings[thread.key];
      if (reading === undefined || reading.usedPercent < CONTEXT_FULL_PERCENT) return [];
      if (listed.has(thread.key) || thread.muteLevel === "all") return [];
      if (isRunning(thread) || isParked(thread, input.now)) return [];
      // A turn since then may have compacted, so the number is no longer known.
      const turns = [thread.runStartedAt, thread.latestMessageAt];
      if (turns.some((iso) => (parseIsoMs(iso) ?? 0) > reading.at)) return [];
      return [{ thread, reading }];
    })
    .toSorted(
      (a, b) => b.reading.usedPercent - a.reading.usedPercent || b.reading.at - a.reading.at,
    )
    .map(({ thread, reading }) => ({
      id: `context:${thread.key}:${thread.latestMessageAt ?? ""}`,
      kind: "context",
      subjects: [threadSubject(thread)],
      fact: { type: "context", thread, usedPercent: reading.usedPercent },
    }));
}

// Mail

const MAIL_WINDOW_MS = 48 * HOUR_MS;
const REPLY_PREFIX = /^\s*(?:re|aw|sv|antw|odp|回复|回覆)\s*[:：]/i;
const MACHINE_SENDER =
  /no-?reply|do-?not-?reply|donotreply|newsletter|notifications?@|mailer|digest|updates?@|marketing/i;

export function mayNeedReply(mail: GlanceMail, now: number): boolean {
  const at = parseIsoMs(mail.time);
  return (
    at !== null &&
    at <= now &&
    now - at <= MAIL_WINDOW_MS &&
    (REPLY_PREFIX.test(mail.subject) || /[?？]/.test(mail.subject)) &&
    !MACHINE_SENDER.test(mail.from)
  );
}

function mailSuggestions(mail: ReadonlyArray<GlanceMail>, now: number): ReadonlyArray<Suggestion> {
  return mail
    .filter((item) => mayNeedReply(item, now))
    .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .flatMap((item): Suggestion[] => {
      const url = safeExternalUrl(item.url);
      if (url === undefined) return [];
      return [
        {
          id: `mail:${item.id}`,
          kind: "mail",
          subjects: [`url:${url}`],
          fact: { type: "mail", from: item.from, subject: item.subject, url },
        },
      ];
    });
}

// Loose ends

const QUIET_MIN_DAYS = 4;
const QUIET_MAX_DAYS = 30;

/** Past a month a thread is an archive, not a loose end; the Gone quiet list still has it. */
function quietSuggestions(
  input: Pick<SuggestionInput, "threads" | "quietSnoozes" | "now">,
): ReadonlyArray<Suggestion> {
  return deriveGoneQuiet(input.threads, input.now, input.quietSnoozes)
    .filter(({ idleDays }) => idleDays >= QUIET_MIN_DAYS && idleDays <= QUIET_MAX_DAYS)
    .map(({ thread, idleDays }) => ({
      id: `quiet:${thread.key}:${thread.latestMessageAt ?? ""}`,
      kind: "quiet",
      subjects: [threadSubject(thread)],
      fact: { type: "quiet", thread, idleDays },
    }));
}

// Morning brief

export const MORNING_BRIEF_PATH = "state/morning-brief.json";
const BRIEF_MAX_AGE_MS = 20 * HOUR_MS;
const BriefText = Schema.String.check(Schema.isMaxLength(160));
const MorningBrief = Schema.Struct({
  version: Schema.Literal(1),
  generatedAt: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString.check(Schema.isMaxLength(64)),
      text: BriefText,
      why: BriefText,
      kind: Schema.String,
      threadId: Schema.optionalKey(Schema.String),
      url: Schema.optionalKey(Schema.String),
    }),
  ).check(Schema.isMaxLength(3)),
});
export type MorningBrief = typeof MorningBrief.Type;

const decodeBrief = Schema.decodeUnknownOption(Schema.fromJsonString(MorningBrief));

/** Null unless the whole file fits the schema: another program writes it. */
export function parseMorningBrief(contents: string | null): MorningBrief | null {
  return contents === null ? null : Option.getOrNull(decodeBrief(contents));
}

// Control and bidi characters could make the line read as something else.
const plainLine = (text: string) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

function briefSuggestions(
  brief: MorningBrief | null,
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
): ReadonlyArray<Suggestion> {
  const generatedAt = parseIsoMs(brief?.generatedAt);
  if (brief === null || generatedAt === null) return [];
  if (generatedAt > now || now - generatedAt > BRIEF_MAX_AGE_MS) return [];
  return brief.items.flatMap((item): Suggestion[] => {
    const text = plainLine(item.text);
    const thread = threads.find((candidate) => candidate.threadId === item.threadId) ?? null;
    const url = safeExternalUrl(item.url) ?? null;
    if (text === "") return [];
    if (item.threadId !== undefined && thread === null) return [];
    if (item.url !== undefined && url === null) return [];
    return [
      {
        id: `brief:${brief.generatedAt}:${item.id}`,
        kind: "brief",
        subjects: [
          `brief:${item.id}`,
          ...(thread === null ? [] : [threadSubject(thread)]),
          ...(url === null ? [] : [`url:${url}`]),
        ],
        fact: { type: "brief", text, why: plainLine(item.why), thread, url },
      },
    ];
  });
}

// What the user said about earlier rows

const MONTH_MS = 30 * DAY_MS;
const DEMOTED_MS = 14 * DAY_MS;

export const SuggestionPrefsSchema = Schema.Struct({
  /** Suggestion id to the moment it may show again. */
  hidden: Schema.Record(Schema.String, Schema.Number),
  /** Kind to its last "Not useful" and, after the second, the end of its lower rank. */
  votes: Schema.Record(
    Schema.String,
    Schema.Struct({ last: Schema.Number, until: Schema.NullOr(Schema.Number) }),
  ),
});
export type SuggestionPrefs = typeof SuggestionPrefsSchema.Type;
export const SUGGESTION_PREFS_STORAGE_KEY = "mocha:suggestions:v1";
export const NO_SUGGESTION_PREFS: SuggestionPrefs = { hidden: {}, votes: {} };

/** Without `until` the row is done with; an id never comes back for a new occurrence. */
export function hideSuggestion(
  prefs: SuggestionPrefs,
  id: string,
  now: number,
  until: number = now + MONTH_MS,
): SuggestionPrefs {
  const open = Object.entries(prefs.hidden).filter(([, end]) => end > now);
  return { ...prefs, hidden: { ...Object.fromEntries(open), [id]: until } };
}

export function voteNotUseful(
  prefs: SuggestionPrefs,
  suggestion: Pick<Suggestion, "id" | "kind">,
  now: number,
): SuggestionPrefs {
  const last = prefs.votes[suggestion.kind]?.last;
  const second = last !== undefined && now - last < DEMOTED_MS;
  return {
    ...hideSuggestion(prefs, suggestion.id, now),
    votes: {
      ...prefs.votes,
      [suggestion.kind]: { last: now, until: second ? now + DEMOTED_MS : null },
    },
  };
}

/** Takes back one answer and leaves the answers to other rows alone. */
export function undoAnswer(
  prefs: SuggestionPrefs,
  before: SuggestionPrefs,
  { id, kind }: Pick<Suggestion, "id" | "kind">,
): SuggestionPrefs {
  const { [id]: _hidden, ...hidden } = prefs.hidden;
  const vote = before.votes[kind];
  const rest = restoreKind(prefs, kind);
  return {
    hidden,
    votes: vote === undefined ? rest.votes : { ...rest.votes, [kind]: vote },
  };
}

export function demotedKinds(
  prefs: SuggestionPrefs,
  now: number,
): ReadonlyArray<{ readonly kind: SuggestionKind; readonly until: number }> {
  return SUGGESTION_KINDS.flatMap((kind) => {
    const until = prefs.votes[kind]?.until ?? null;
    return until !== null && until > now ? [{ kind, until }] : [];
  });
}

export function restoreKind(prefs: SuggestionPrefs, kind: SuggestionKind): SuggestionPrefs {
  const { [kind]: _vote, ...votes } = prefs.votes;
  return { ...prefs, votes };
}

// Ranking

export interface SuggestionInput {
  readonly now: number;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly reminders: ReadonlyArray<Reminder>;
  readonly events: ReadonlyArray<GlanceEvent>;
  readonly mail: ReadonlyArray<GlanceMail>;
  readonly unsentWork: ReadonlyArray<UnsentWork>;
  readonly quotaKey: string;
  readonly lanes: ReadonlyArray<LaneFact>;
  readonly earlyLaunches: ReadonlyArray<EarlyLaunch>;
  readonly readings: ContextReadings;
  readonly quietSnoozes: GoneQuietSnoozes;
  readonly brief: MorningBrief | null;
  readonly prefs: SuggestionPrefs;
}

/** At most three rows: by rank, one per kind but reminders and the brief, one per subject. */
export function deriveSuggestions(input: SuggestionInput): ReadonlyArray<Suggestion> {
  const { now, prefs } = input;
  const demoted = new Set(demotedKinds(prefs, now).map(({ kind }) => kind));
  const rank = ({ kind }: Suggestion) => RANK[kind] - (demoted.has(kind) ? DEMOTION : 0);
  const ranked = [
    ...reminderSuggestions(input.reminders, input.threads, now),
    ...calendarSuggestions(input),
    ...usageSuggestions(input),
    ...briefSuggestions(input.brief, input.threads, now),
    ...contextSuggestions(input),
    ...mailSuggestions(input.mail, now),
    ...quietSuggestions(input),
  ]
    .filter(({ id }) => (prefs.hidden[id] ?? 0) <= now)
    .toSorted((a, b) => rank(b) - rank(a));

  const shown: Suggestion[] = [];
  const taken = new Set<string>();
  for (const suggestion of ranked) {
    if (shown.length === SUGGESTION_LIMIT) break;
    const { kind, subjects } = suggestion;
    if (!REPEATS.has(kind) && shown.some((other) => other.kind === kind)) continue;
    if (subjects.some((subject) => taken.has(subject))) continue;
    for (const subject of subjects) taken.add(subject);
    shown.push(suggestion);
  }
  return shown;
}

/** Threads a row names, so Gone quiet leaves them out. */
export function suggestedThreadKeys(suggestions: ReadonlyArray<Suggestion>): ReadonlySet<string> {
  return new Set(
    suggestions.flatMap(({ subjects }) =>
      subjects.filter((s) => s.startsWith("thread:")).map((s) => s.slice("thread:".length)),
    ),
  );
}
