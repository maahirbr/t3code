import { describe, expect, it } from "vite-plus/test";

import {
  DECIDED_MAX,
  DECIDED_RECENT_MS,
  decidedOutcomes,
  latestUndoable,
  markUndone,
  parseDecided,
  pushDecided,
  undoReadiness,
  type DecidedEntry,
  type DecidedThreadState,
} from "./mochaDecided.logic";

const entry = (at: string, overrides: Partial<DecidedEntry> = {}): DecidedEntry => ({
  at,
  threadKey: "env:t",
  kind: "approval",
  decision: "accept",
  ...overrides,
});

const idle: DecidedThreadState = { settledAt: null, muteLevel: null, limitRecovery: null };

describe("decided log", () => {
  it("keeps the newest ten, newest first", () => {
    let log: ReadonlyArray<DecidedEntry> = [];
    for (let index = 0; index < DECIDED_MAX + 3; index += 1) {
      log = pushDecided(log, entry(String(index)));
    }
    expect(log).toHaveLength(DECIDED_MAX);
    expect(log[0]!.at).toBe(String(DECIDED_MAX + 2));
  });

  it("reads back what it wrote and drops anything malformed", () => {
    const log = [entry("1"), entry("2", { kind: "settle", decision: "settled" })];
    expect(parseDecided(JSON.stringify(log))).toEqual(log);
    expect(parseDecided(JSON.stringify([{ at: "1" }, { ...entry("3"), kind: "nope" }]))).toEqual(
      [],
    );
    expect(parseDecided("not json")).toEqual([]);
    expect(parseDecided(null)).toEqual([]);
  });

  it("marks an undone entry and drops its plan so it cannot run twice", () => {
    const settled = entry("1", {
      kind: "settle",
      decision: "settled",
      undoPlan: { type: "thread", plan: [{ action: "unsettle" }] },
    });
    const log = markUndone([entry("2"), settled], settled);
    expect(log[1]).toEqual({
      at: "1",
      threadKey: "env:t",
      kind: "settle",
      decision: "settled",
      undone: true,
    });
    expect(latestUndoable(log, Date.parse(settled.at))).toBe(null);
  });

  it("finds the newest entry that can still be taken back, for an hour", () => {
    const at = Date.parse("2026-12-18T10:00:00.000Z");
    const mute = entry("2026-12-18T10:00:00.000Z", {
      kind: "mute",
      decision: "muted",
      undoPlan: { type: "unmute", level: "until-needs-me" },
    });
    const sent = entry("2026-12-18T10:01:00.000Z");
    expect(latestUndoable([sent, mute], at + DECIDED_RECENT_MS - 1)).toBe(mute);
    expect(latestUndoable([sent, mute], at + DECIDED_RECENT_MS)).toBe(null);
    expect(latestUndoable([sent], at)).toBe(null);
  });

  it("drops the plan of an entry that changed since, so the undo key reaches older ones", () => {
    const newer = entry("2026-12-18T10:01:00.000Z", {
      kind: "mute",
      undoPlan: { type: "unmute", level: "until-needs-me" },
    });
    const older = entry("2026-12-18T10:00:00.000Z", {
      kind: "settle",
      undoPlan: { type: "thread", plan: [{ action: "unsettle" }] },
    });
    const log = markUndone([newer, older], newer, "changed");
    expect(log[0]).toEqual({
      at: "2026-12-18T10:01:00.000Z",
      threadKey: "env:t",
      kind: "mute",
      decision: "accept",
      changed: true,
    });
    expect(latestUndoable(log, Date.parse(newer.at))).toBe(older);
  });
});

describe("undoReadiness", () => {
  it("never undoes a sent decision", () => {
    expect(undoReadiness(entry("1"), idle)).toBe("none");
  });

  it("undoes only while the thread still shows the decision", () => {
    const settle = entry("1", {
      kind: "settle",
      undoPlan: { type: "thread", plan: [{ action: "unsettle" }] },
    });
    expect(undoReadiness(settle, { ...idle, settledAt: "2026-12-18T10:00:00.000Z" })).toBe("ready");
    expect(undoReadiness(settle, idle)).toBe("changed");
    expect(undoReadiness(settle, null)).toBe("changed");

    const muted = entry("1", {
      kind: "mute",
      undoPlan: { type: "unmute", level: "until-needs-me" },
    });
    expect(undoReadiness(muted, { ...idle, muteLevel: "until-needs-me" })).toBe("ready");
    expect(undoReadiness(muted, { ...idle, muteLevel: "all" })).toBe("changed");
    expect(undoReadiness(muted, idle)).toBe("changed");

    const unmuted = entry("1", { kind: "mute", undoPlan: { type: "mute", level: "all" } });
    expect(undoReadiness(unmuted, idle)).toBe("ready");
    expect(undoReadiness(unmuted, { ...idle, muteLevel: "sound" })).toBe("changed");
  });

  it("leaves a thread settled again since the logged settle alone", () => {
    const settle = entry("1", {
      kind: "settle",
      undoPlan: {
        type: "thread",
        plan: [{ action: "unsettle" }],
        settledAt: "2026-12-18T10:00:00.000Z",
      },
    });
    // The server's own time for the same settle lands a moment after the client's.
    expect(undoReadiness(settle, { ...idle, settledAt: "2026-12-18T10:00:02.000Z" })).toBe("ready");
    expect(undoReadiness(settle, { ...idle, settledAt: "2026-12-18T10:30:00.000Z" })).toBe(
      "changed",
    );
  });

  it("undoes the limit toggle only for the same run and reset, still as it was set", () => {
    const limit = entry("1", {
      kind: "limit",
      decision: "on",
      undoPlan: {
        type: "limit",
        runId: "r1",
        resetAt: "2026-12-18T12:00:00.000Z",
        autoResume: false,
      },
    });
    const set = { runId: "r1", resetAt: "2026-12-18T12:00:00.000Z", autoResume: true };
    expect(undoReadiness(limit, { ...idle, limitRecovery: set })).toBe("ready");
    expect(undoReadiness(limit, { ...idle, limitRecovery: { ...set, autoResume: false } })).toBe(
      "changed",
    );
    expect(undoReadiness(limit, { ...idle, limitRecovery: { ...set, runId: "r2" } })).toBe(
      "changed",
    );
    expect(undoReadiness(limit, idle)).toBe("changed");
  });
});

describe("decidedOutcomes", () => {
  const at = "2026-12-19T10:00:00.000Z";
  const after = "2026-12-19T10:01:00.000Z";
  const before = "2026-12-19T09:59:00.000Z";
  const ask = { question: "Push it?", count: 1 };
  type Thread =
    Parameters<typeof decidedOutcomes>[1] extends ReadonlyMap<string, infer T> ? T : never;
  const read = (thread: Partial<Thread>, log = [entry(at)]) => [
    ...decidedOutcomes(
      log,
      new Map([
        [
          "env:t",
          {
            status: "ready",
            planReady: false,
            ask: null,
            runCompletedAt: after,
            runStopped: false,
            latestMessageAt: at,
            ...thread,
          },
        ],
      ]),
    ),
  ];

  it("follows the thread after a sent decision", () => {
    expect(read({ status: "working" })).toEqual([[0, "working"]]);
    expect(read({ status: "approval" })).toEqual([[0, "asks"]]);
    expect(read({ planReady: true })).toEqual([[0, "asks"]]);
    expect(read({ status: "failed" })).toEqual([[0, "failed"]]);
    expect(read({ runStopped: true })).toEqual([[0, "failed"]]);
    expect(read({})).toEqual([[0, "finished"]]);
    expect(read({ ask })).toEqual([[0, "asks"]]);
  });

  it("claims nothing from a run that ended before the decision", () => {
    expect(read({ runCompletedAt: before })).toEqual([]);
    // The question just answered: its run is still the latest until the next one starts.
    expect(read({ ask, runCompletedAt: before })).toEqual([]);
    expect(read({ status: "failed", runCompletedAt: before })).toEqual([]);
    expect(read({ runCompletedAt: null })).toEqual([]);
  });

  it("claims nothing once a later message moved the thread on", () => {
    expect(read({ latestMessageAt: "2026-12-19T10:05:00.000Z" })).toEqual([]);
  });

  it("gives only the newest sent decision of a thread an outcome", () => {
    const mute = entry(after, { kind: "mute", decision: "muted" });
    expect(read({}, [mute, entry(at), entry(before)])).toEqual([[1, "finished"]]);
  });
});
