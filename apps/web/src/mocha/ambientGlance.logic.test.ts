import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  deriveGlanceSnapshot,
  modelHue,
  NEUTRAL_HUE,
  nextMeetingSoon,
  parseGithubFeed,
  parseWorkspaceFeed,
} from "./ambientGlance.logic";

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
  });

  it("treats missing lists as empty", () => {
    expect(parseWorkspaceFeed('{"updatedAt":"x"}')).toEqual({ mail: [], events: [] });
  });
});

describe("modelHue", () => {
  it("maps each model to its HEX x Sim hue", () => {
    expect(modelHue("opus")).toBe("#14e900");
    expect(modelHue("Fable 5.2")).toBe("#fb58e2");
    expect(modelHue("neon")).toBe("#30c3f8");
    expect(modelHue("sonnet")).toBe("#ffd200");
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
