import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  deriveGlanceSnapshot,
  modelHue,
  NEUTRAL_HUE,
  nextMeetingSoon,
  parseGithubFeed,
  parseWorkspaceFeed,
  safeExternalUrl,
} from "./ambientGlance.logic";
import { MODEL_HUES } from "./threadStatusMark.logic";

const NOW = Date.parse("2026-12-14T10:00:00Z");
const iso = (offsetMinutes: number) => new Date(NOW + offsetMinutes * 60_000).toISOString();

const push = (id: string, offsetMinutes: number, model?: string) => ({
  id,
  repo: "maahirbr/t3code",
  branch: "mocha",
  commits: 2,
  ts: iso(offsetMinutes),
  ...(model ? { model } : {}),
});

describe("feed parsing", () => {
  it("returns null for missing, empty or malformed files", () => {
    expect(parseGithubFeed(null)).toBeNull();
    expect(parseGithubFeed("  ")).toBeNull();
    expect(parseGithubFeed("{not json")).toBeNull();
    expect(parseGithubFeed("[]")).toBeNull();
    expect(parseWorkspaceFeed("null")).toBeNull();
  });

  it("keeps good rows and drops malformed ones", () => {
    const feed = parseGithubFeed(
      JSON.stringify({
        pushes: [push("a", -5), { id: "b", repo: "x" }, "junk"],
        ci: [
          { id: "c1", repo: "x", workflow: "ci", status: "failed", ts: iso(-3) },
          { id: "c2", repo: "x", workflow: "ci", status: "exploded", ts: iso(-3) },
        ],
      }),
    );
    expect(feed?.pushes.map((p) => p.id)).toEqual(["a"]);
    expect(feed?.ci.map((run) => run.id)).toEqual(["c1"]);
    expect(feed?.releases).toEqual([]);
  });

  it("reads the contribution calendar, and hides it without an account or a valid day", () => {
    const contributions = (value: unknown) =>
      parseGithubFeed(JSON.stringify({ contributions: value }))?.contributions;
    const day = { date: "2026-12-17", count: 1 };
    expect(
      contributions({
        login: "maahirbr",
        total: 1,
        days: [day, { date: "2026-13-01", count: 1 }, { date: "2026-12-16" }],
      }),
    ).toEqual({ login: "maahirbr", days: [day] });
    expect(contributions({ login: "maahirbr", days: [] })).toBeNull();
    expect(contributions({ days: [day] })).toBeNull();
    expect(contributions(undefined)).toBeNull();
  });

  it("reads releases and strips their non-https URLs", () => {
    const feed = parseGithubFeed(
      JSON.stringify({
        releases: [
          { repo: "a/b", tag: "v1", ts: iso(-60), url: "https://github.com/a/b/releases/v1" },
          { repo: "a/b", tag: "v0", ts: iso(-90), url: "javascript:alert(1)" },
          { repo: "a/b", ts: iso(-90) },
        ],
      }),
    );
    expect(feed?.releases.map((release) => [release.tag, release.url])).toEqual([
      ["v1", "https://github.com/a/b/releases/v1"],
      ["v0", undefined],
    ]);
  });

  it("treats missing lists as empty", () => {
    expect(parseWorkspaceFeed('{"updatedAt":"x"}')).toEqual({ mail: [], events: [] });
  });

  it("keeps https URLs and strips non-https URLs without dropping rows", () => {
    expect(safeExternalUrl(" https://example.com/a ")).toBe("https://example.com/a");
    for (const unsafe of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,hi",
      "http://example.com",
      "not a url",
      undefined,
    ]) {
      expect(safeExternalUrl(unsafe)).toBeUndefined();
    }

    const github = parseGithubFeed(
      JSON.stringify({
        pushes: [
          { ...push("ok", -2), url: "https://github.com/org/repo/commit/1" },
          { ...push("bad", -1), url: "javascript:alert(1)" },
        ],
        ci: [
          {
            id: "c1",
            repo: "x",
            workflow: "ci",
            status: "failed",
            ts: iso(-1),
            url: "file:///etc/passwd",
          },
        ],
      }),
    );
    expect(github?.pushes.find((item) => item.id === "ok")?.url).toBe(
      "https://github.com/org/repo/commit/1",
    );
    expect(github?.pushes.find((item) => item.id === "bad")?.url).toBeUndefined();
    expect(github?.ci[0]?.url).toBeUndefined();

    const workspace = parseWorkspaceFeed(
      JSON.stringify({
        mail: [
          {
            id: "m1",
            subject: "Valid",
            from: "Desk",
            time: iso(-1),
            url: "https://mail.google.com/mail/u/0/#inbox/1",
          },
          {
            id: "m2",
            subject: "Data",
            from: "Desk",
            time: iso(-2),
            url: "data:text/html,hi",
          },
        ],
        events: [
          {
            id: "e1",
            title: "Sync",
            startsAt: iso(10),
            joinUrl: "http://meet.example.com/e1",
          },
          {
            id: "e2",
            title: "Standup",
            startsAt: iso(20),
            joinUrl: "https://meet.google.com/abc-defg-hij",
          },
        ],
      }),
    );
    expect(workspace?.mail.find((item) => item.id === "m1")?.url).toBe(
      "https://mail.google.com/mail/u/0/#inbox/1",
    );
    expect(workspace?.mail.find((item) => item.id === "m2")?.url).toBeUndefined();
    expect(workspace?.events.find((item) => item.id === "e1")?.joinUrl).toBeUndefined();
    expect(workspace?.events.find((item) => item.id === "e2")?.joinUrl).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
  });
});

describe("modelHue", () => {
  it("maps each model to its Mocha look hue", () => {
    expect(modelHue("opus")).toBe(MODEL_HUES.opus);
    expect(modelHue("Fable 5.2")).toBe(MODEL_HUES.fable);
    expect(modelHue("neon")).toBe(MODEL_HUES.neon);
    expect(modelHue("sonnet")).toBe(MODEL_HUES.sonnet);
    expect(modelHue("gpt")).toBe(NEUTRAL_HUE);
    expect(modelHue(undefined)).toBe(NEUTRAL_HUE);
  });
});

describe("nextMeetingSoon", () => {
  it("counts down only inside the 10 minute window", () => {
    expect(nextMeetingSoon([{ id: "e", title: "t", startsAt: iso(5.5) }], NOW)).toBe("6m");
    expect(nextMeetingSoon([{ id: "e", title: "t", startsAt: iso(11) }], NOW)).toBeNull();
    expect(nextMeetingSoon([{ id: "e", title: "t", startsAt: iso(-1) }], NOW)).toBeNull();
  });

  it("says now while a meeting with an end time runs, and nothing once it ended", () => {
    const running = { id: "e", title: "t", startsAt: iso(-5), endsAt: iso(25) };
    const ended = { id: "e", title: "t", startsAt: iso(-30), endsAt: iso(-1) };
    expect(nextMeetingSoon([running], NOW)).toBe("now");
    expect(nextMeetingSoon([ended], NOW)).toBeNull();
  });

  it("picks the soonest of several and skips bad dates", () => {
    const events = [
      { id: "a", title: "a", startsAt: iso(9) },
      { id: "b", title: "b", startsAt: "tomorrow-ish" },
      { id: "c", title: "c", startsAt: iso(2) },
    ];
    expect(nextMeetingSoon(events, NOW)).toBe("2m");
  });
});

describe("deriveGlanceSnapshot", () => {
  const github = parseGithubFeed(
    JSON.stringify({
      pushes: [push("old", -120, "opus"), push("fresh", -2, "fable")],
      ci: [{ id: "ci", repo: "x", workflow: "ci", status: "passed", ts: iso(-60) }],
    }),
  );
  const workspace = parseWorkspaceFeed(
    JSON.stringify({
      mail: [
        { id: "m1", subject: "s", from: "f", time: iso(-1) },
        { id: "m2", subject: "s", from: "f", time: "09:12" },
      ],
      events: [
        { id: "past", title: "p", startsAt: iso(-90) },
        { id: "later", title: "l", startsAt: iso(300) },
        { id: "soon", title: "s", startsAt: iso(4) },
        { id: "third", title: "t", startsAt: iso(600) },
      ],
    }),
  );

  it("sorts pushes newest first and keeps the next two upcoming events", () => {
    const snapshot = deriveGlanceSnapshot({ github, workspace, seenAt: null, now: NOW });
    expect(snapshot.pushes.map((p) => p.id)).toEqual(["fresh", "old"]);
    expect(snapshot.events.map((e) => e.id)).toEqual(["soon", "later"]);
    expect(snapshot.meetingSoon).toBe("4m");
    expect(snapshot.isEmpty).toBe(false);
  });

  it("counts only dated items newer than seenAt", () => {
    const never = deriveGlanceSnapshot({ github, workspace, seenAt: null, now: NOW });
    expect([...never.newIds].toSorted()).toEqual(["ci", "fresh", "m1", "old"]);
    const seen = deriveGlanceSnapshot({ github, workspace, seenAt: NOW - 30 * 60_000, now: NOW });
    expect([...seen.newIds].toSorted()).toEqual(["fresh", "m1"]);
    const caughtUp = deriveGlanceSnapshot({ github, workspace, seenAt: NOW, now: NOW });
    expect(caughtUp.newIds.size).toBe(0);
  });

  it("is empty when both feeds are missing", () => {
    const snapshot = deriveGlanceSnapshot({
      github: null,
      workspace: null,
      seenAt: null,
      now: NOW,
    });
    expect(snapshot.isEmpty).toBe(true);
    expect(snapshot.newIds.size).toBe(0);
    expect(snapshot.meetingSoon).toBeNull();
  });
});

describe("seenAt store", () => {
  const KEY = "mocha:glance-seen:v1";
  let store: Map<string, string>;
  let storageListeners: Array<(event: { key: string | null }) => void>;

  beforeEach(() => {
    vi.resetModules();
    store = new Map();
    storageListeners = [];
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      addEventListener: (_type: string, listener: (event: { key: string | null }) => void) =>
        storageListeners.push(listener),
      removeEventListener: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists the mark, never moves backwards and ignores junk", async () => {
    store.set(KEY, "garbage");
    const glance = await import("./ambientGlance.logic");
    expect(glance.readGlanceSeenAt()).toBeNull();
    glance.markGlanceSeen(NOW);
    expect(store.get(KEY)).toBe(String(NOW));
    glance.markGlanceSeen(NOW - 1);
    expect(glance.readGlanceSeenAt()).toBe(NOW);
  });

  it("hears another tab", async () => {
    const glance = await import("./ambientGlance.logic");
    const listener = vi.fn();
    const unsubscribe = glance.subscribeGlanceSeenAt(listener);
    store.set(KEY, String(NOW));
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(glance.readGlanceSeenAt()).toBe(NOW);
    unsubscribe();
  });
});
