import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { noteContextReading } from "./contextReadings";
import type { MochaHomeThread } from "./mochaHome.logic";
import {
  demotedKinds,
  deriveSuggestions,
  hideSuggestion,
  isTravelTitle,
  laneFacts,
  mayNeedReply,
  nextTravel,
  NO_SUGGESTION_PREFS,
  parseMorningBrief,
  restoreKind,
  suggestedThreadKeys,
  voteNotUseful,
  type SuggestionInput,
  type UnsentWork,
} from "./suggestions.logic";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// Friday 18 December 2026, 14:00 local.
const NOW = new Date(2026, 11, 18, 14, 0).getTime();
const iso = (at: number) => new Date(at).toISOString();

function thread(id: string, overrides: Partial<MochaHomeThread> = {}): MochaHomeThread {
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    threadId: id as ThreadId,
    title: id,
    projectName: "aboard",
    projectKey: "env:aboard",
    branch: null,
    worktreePath: null,
    projectRoot: null,
    status: "ready",
    muteLevel: null,
    model: "claude-fable-5-2",
    family: "fable",
    runtimeMode: "approval-required",
    interactionMode: "default",
    waitingSince: iso(NOW - HOUR),
    runStartedAt: iso(NOW - 2 * HOUR),
    runCompletedAt: iso(NOW - HOUR),
    runStopped: false,
    latestMessageAt: iso(NOW - 2 * HOUR),
    createdAt: iso(NOW - 60 * DAY),
    updatedAt: iso(NOW - HOUR),
    settledAt: null,
    snoozedUntil: null,
    readyForReview: false,
    ask: null,
    planReady: false,
    lastError: null,
    asyncQuestion: false,
    limit: null,
    subagents: 0,
    runningChildren: 0,
    askingChildren: 0,
    ...overrides,
  };
}

const quiet = (id: string, days: number) =>
  thread(id, {
    runStartedAt: null,
    runCompletedAt: iso(NOW - days * DAY),
    latestMessageAt: iso(NOW - days * DAY),
  });

const limited = (id: string, overrides: Partial<MochaHomeThread["limit"] & object> = {}) =>
  thread(id, {
    status: "limited",
    limit: {
      runId: "run" as RunId,
      resetAt: iso(NOW - 30 * MINUTE),
      stoppedAt: iso(NOW - 3 * HOUR),
      recovery: null,
      requestPending: false,
      ...overrides,
    },
  });

const reminder = (id: string, dueAt: number, threadId?: string) => ({
  id,
  text: id,
  dueAt: iso(dueAt),
  createdAt: iso(NOW - DAY),
  ...(threadId === undefined ? {} : { environmentId: "env", threadId }),
});

const work = (id: string, unpushed: number, uncommitted: number): UnsentWork => ({
  projectKey: `env:${id}`,
  projectTitle: id,
  folder: `/code/${id}`,
  unpushed,
  uncommitted,
  thread: thread(`${id}-newest`),
});

const FLIGHT = {
  id: "flight",
  title: "Flight to Singapore",
  startsAt: iso(new Date(2026, 11, 20, 8, 40).getTime()),
};
const MAIL = {
  id: "m1",
  from: "Dana <dana@example.com>",
  subject: "Re: the mix",
  time: iso(NOW - 3 * HOUR),
  url: "https://mail.google.com/mail/u/0/#inbox/m1",
};
const SPARE = {
  type: "spare",
  key: "neon",
  lane: "Neon 7d",
  usedPercent: 30,
  resetsAt: NOW + 9 * HOUR,
  exhaustsAt: null,
} as const;

const suggest = (overrides: Partial<SuggestionInput>) =>
  deriveSuggestions({
    now: NOW,
    threads: [],
    reminders: [],
    events: [],
    mail: [],
    unsentWork: [],
    quotaKey: "",
    lanes: [],
    earlyLaunches: [],
    readings: {},
    quietSnoozes: {},
    brief: null,
    prefs: NO_SUGGESTION_PREFS,
    ...overrides,
  });
const kinds = (overrides: Partial<SuggestionInput>) => suggest(overrides).map(({ kind }) => kind);

describe("deriveSuggestions", () => {
  it("is empty with nothing to say", () => {
    expect(suggest({ threads: [thread("a")] })).toEqual([]);
  });

  it("shows three rows by rank, one per kind", () => {
    const input = {
      threads: [quiet("old", 6), quiet("older", 9)],
      reminders: [reminder("call", NOW)],
      events: [FLIGHT],
      unsentWork: [work("aboard", 30, 18), work("small", 1, 0)],
      lanes: [SPARE],
      mail: [MAIL],
    };
    expect(kinds(input)).toEqual(["reminder", "calendar", "usage"]);
    expect(kinds({ ...input, reminders: [], events: [] })).toEqual(["usage", "mail", "quiet"]);
  });

  it("never names one thread twice: the higher rule keeps it", () => {
    const old = quiet("old", 6);
    const shown = suggest({
      threads: [old],
      reminders: [reminder("look again", NOW - MINUTE, "old")],
      readings: { "env:old": { usedPercent: 91, at: NOW } },
    });
    expect(shown.map(({ kind }) => kind)).toEqual(["reminder"]);
    expect(suggestedThreadKeys(shown)).toEqual(new Set(["env:old"]));
  });

  it("keeps a due reminder in the three rows even when its kind is demoted", () => {
    const prefs = { hidden: {}, votes: { reminder: { last: NOW, until: NOW + DAY } } };
    const brief = parseMorningBrief(
      JSON.stringify({
        version: 1,
        generatedAt: iso(NOW - HOUR),
        items: ["a", "b", "c"].map((id) => ({ id, text: id, why: "", kind: "note" })),
      }),
    );
    expect(
      kinds({
        reminders: [reminder("call", NOW)],
        events: [FLIGHT],
        unsentWork: [work("aboard", 30, 18)],
        lanes: [SPARE],
        brief,
        prefs,
      }),
    ).toEqual(["calendar", "usage", "reminder"]);
  });
});

describe("reminder rule", () => {
  it("shows what is due or was missed, oldest first, and nothing early", () => {
    const shown = suggest({
      reminders: [
        reminder("later", NOW + MINUTE),
        reminder("now", NOW),
        reminder("missed", NOW - 3 * DAY),
      ],
    });
    expect(shown.map(({ id }) => id.split(":")[1])).toEqual(["missed", "now"]);
  });

  it("keeps a reminder whose thread is gone", () => {
    const [row] = suggest({ reminders: [reminder("a", NOW, "deleted")] });
    expect(row?.fact).toMatchObject({ type: "reminder", thread: null });
  });
});

describe("calendar rules", () => {
  it("tells travel from work that says train", () => {
    for (const title of ["Flight SQ938", "Train to Bandung", "Airport pickup", "✈ Bali"]) {
      expect(isTravelTitle(title)).toBe(true);
    }
    for (const title of ["Train the model", "Training session", "Design review", "Flyer proof"]) {
      expect(isTravelTitle(title)).toBe(false);
    }
  });

  it("looks 48 hours ahead and takes an all-day event by its local day", () => {
    const at = (startsAt: string) => nextTravel([{ ...FLIGHT, startsAt }], NOW);
    expect(at(iso(NOW + 48 * HOUR))).not.toBeNull();
    expect(at(iso(NOW + 48 * HOUR + MINUTE))).toBeNull();
    expect(at(iso(NOW - MINUTE))).toBeNull();
    expect(at("2026-12-18")).toMatchObject({ allDay: true });
    expect(at("2026-12-17")).toBeNull();
  });

  it("names the project with the most unsent work, and nothing when all is sent", () => {
    const [row] = suggest({
      events: [FLIGHT],
      unsentWork: [work("small", 1, 0), work("aboard", 30, 18)],
    });
    expect(row?.fact).toMatchObject({ type: "travel", work: { projectTitle: "aboard" } });
    expect(suggest({ events: [FLIGHT], unsentWork: [work("clean", 0, 0)] })).toEqual([]);
  });

  it("links a meeting within 30 minutes to a long run that waits on an answer", () => {
    const meeting = { id: "sync", title: "Design sync", startsAt: iso(NOW + 25 * MINUTE) };
    const asking = thread("asking", {
      status: "input",
      runStartedAt: iso(NOW - 52 * MINUTE),
      runCompletedAt: null,
    });
    const [row] = suggest({ threads: [asking], events: [meeting] });
    expect(row?.fact).toMatchObject({ type: "meeting", runMinutes: 52 });
    const short = { ...asking, runStartedAt: iso(NOW - 5 * MINUTE) };
    expect(suggest({ threads: [short], events: [meeting] })).toEqual([]);
    const later = { ...meeting, startsAt: iso(NOW + 31 * MINUTE) };
    expect(suggest({ threads: [asking], events: [later] })).toEqual([]);
  });
});

describe("usage rules", () => {
  it("counts the threads a lane stopped, once the lane is back", () => {
    const threads = [limited("a"), limited("b")];
    const [row] = suggest({ threads, quotaKey: "Fable:ok" });
    expect(row?.fact).toMatchObject({ type: "lane-back", lane: "Fable", waiting: 2 });
    expect(suggest({ threads, quotaKey: "Fable:out" })).toEqual([]);
    expect(
      suggest({
        threads: [
          limited("auto", { recovery: { autoResume: true } as never }),
          limited("early", { resetAt: iso(NOW + HOUR) }),
          limited("stale", { resetAt: iso(NOW - 13 * HOUR) }),
        ],
      }),
    ).toEqual([]);
  });

  it("finds nearly spent lanes and lanes with much left that reset within a day", () => {
    const row = {
      key: "k",
      model: "fable",
      sublabel: "weekly",
      usedPercent: 60,
      exhausted: false,
      resetsAt: NOW + 5 * HOUR,
      exhaustsAt: null,
    } as const;
    const type = (overrides: Partial<Parameters<typeof laneFacts>[0][number]>) =>
      laneFacts([{ ...row, ...overrides }], NOW)[0]?.type;
    expect(type({})).toBeUndefined();
    expect(type({ usedPercent: 92 })).toBe("low");
    expect(type({ exhaustsAt: NOW + 40 * MINUTE })).toBe("low");
    expect(type({ exhaustsAt: NOW + 4 * HOUR })).toBeUndefined();
    expect(type({ usedPercent: 38 })).toBe("spare");
    expect(type({ usedPercent: 38, sublabel: "5h" })).toBeUndefined();
    expect(type({ usedPercent: 38, resetsAt: NOW + 25 * HOUR })).toBeUndefined();
    expect(type({ usedPercent: 92, resetsAt: null })).toBeUndefined();
    expect(type({ usedPercent: 100, exhausted: true })).toBeUndefined();
    expect(type({ usedPercent: 92, model: "claudeSpend" })).toBeUndefined();
  });
});

describe("context rule", () => {
  it("keeps only full readings and forgets a thread once it compacts", () => {
    const none = {};
    expect(noteContextReading(none, "a", 79, NOW)).toBe(none);
    const full = noteContextReading(none, "a", 86, NOW);
    expect(full).toEqual({ a: { usedPercent: 86, at: NOW } });
    expect(noteContextReading(full, "a", 86, NOW)).toBe(full);
    const nextTurn = noteContextReading(full, "a", 86, NOW + MINUTE);
    expect(nextTurn).toEqual({ a: { usedPercent: 86, at: NOW + MINUTE } });
    expect(noteContextReading(full, "a", 12, NOW)).toEqual({});
  });

  it("drops a thread that settled or took another turn since the reading", () => {
    const readings = { "env:a": { usedPercent: 86, at: NOW - HOUR } };
    const open = thread("a");
    expect(suggest({ threads: [open], readings })[0]?.fact).toMatchObject({ usedPercent: 86 });
    expect(suggest({ threads: [{ ...open, settledAt: iso(NOW) }], readings })).toEqual([]);
    const turned = { ...open, latestMessageAt: iso(NOW - MINUTE) };
    expect(suggest({ threads: [turned], readings })).toEqual([]);
  });
});

describe("mail rule", () => {
  it("takes recent replies and questions from people", () => {
    expect(mayNeedReply(MAIL, NOW)).toBe(true);
    expect(mayNeedReply({ ...MAIL, subject: "Dinner on Sunday?" }, NOW)).toBe(true);
    expect(mayNeedReply({ ...MAIL, subject: "Your receipt" }, NOW)).toBe(false);
    expect(mayNeedReply({ ...MAIL, from: "no-reply@example.com" }, NOW)).toBe(false);
    expect(mayNeedReply({ ...MAIL, time: iso(NOW - 49 * HOUR) }, NOW)).toBe(false);
    expect(mayNeedReply({ ...MAIL, time: "09:12" }, NOW)).toBe(false);
  });

  it("needs a link it can open", () => {
    expect(suggest({ mail: [{ ...MAIL, url: "javascript:alert(1)" }] })).toEqual([]);
  });
});

describe("quiet rule", () => {
  it("takes the longest quiet thread between 4 days and a month", () => {
    const shown = suggest({ threads: [quiet("3d", 3), quiet("5d", 5), quiet("45d", 45)] });
    expect(shown.map(({ fact }) => fact.type === "quiet" && fact.idleDays)).toEqual([5]);
  });
});

describe("morning brief", () => {
  const file = (items: ReadonlyArray<object>, overrides = {}) =>
    parseMorningBrief(
      JSON.stringify({ version: 1, generatedAt: iso(NOW - HOUR), items, ...overrides }),
    );
  const item = { id: "1", text: "Ship the demo", why: "Due Monday", kind: "deadline" };

  it("drops items that point at an unknown thread or an unsafe link", () => {
    const shown = suggest({
      threads: [thread("known")],
      brief: file([
        { ...item, id: "ok", text: "Ship\u202e the\n demo", threadId: "known" },
        { ...item, id: "gone", threadId: "missing" },
        { ...item, id: "unsafe", url: "http://example.com" },
      ]),
    });
    expect(shown).toHaveLength(1);
    expect(shown[0]?.fact).toMatchObject({ type: "brief", text: "Ship the demo" });
  });

  it("refuses a file outside the schema, and an old or future one", () => {
    expect(file([{ ...item, text: "x".repeat(161) }])).toBeNull();
    expect(file([item, item, item, item])).toBeNull();
    expect(file([item], { version: 2 })).toBeNull();
    expect(parseMorningBrief("{")).toBeNull();
    for (const generatedAt of [iso(NOW - 21 * HOUR), iso(NOW + HOUR), "today"]) {
      expect(suggest({ brief: file([item], { generatedAt }) })).toEqual([]);
    }
  });
});

describe("what the user said", () => {
  const input = { threads: [quiet("a", 6)], mail: [MAIL] };

  it("hides a row until its time, and for a month without one", () => {
    const [mail] = suggest(input);
    const later = hideSuggestion(NO_SUGGESTION_PREFS, mail!.id, NOW, NOW + HOUR);
    expect(kinds({ ...input, prefs: later })).toEqual(["quiet"]);
    expect(kinds({ ...input, prefs: later, now: NOW + HOUR })).toEqual(["mail", "quiet"]);
  });

  it("lowers a kind after the second Not useful within 14 days, for 14 days", () => {
    const vote = (prefs: typeof NO_SUGGESTION_PREFS, id: string, at: number) =>
      voteNotUseful(prefs, { id, kind: "mail" }, at);
    const once = vote(NO_SUGGESTION_PREFS, "x", NOW - DAY);
    expect(kinds({ ...input, prefs: once })).toEqual(["mail", "quiet"]);
    const twice = vote(once, "y", NOW);
    expect(kinds({ ...input, prefs: twice })).toEqual(["quiet", "mail"]);
    expect(demotedKinds(twice, NOW)).toEqual([{ kind: "mail", until: NOW + 14 * DAY }]);
    expect(demotedKinds(twice, NOW + 14 * DAY)).toEqual([]);
    expect(kinds({ ...input, prefs: restoreKind(twice, "mail") })).toEqual(["mail", "quiet"]);
    expect(demotedKinds(vote(once, "y", NOW + 14 * DAY), NOW + 14 * DAY)).toEqual([]);
  });
});
