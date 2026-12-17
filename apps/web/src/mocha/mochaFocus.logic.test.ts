import { describe, expect, it } from "vite-plus/test";

import {
  closeFocusMutes,
  closeFocusScope,
  extendFocusTunnel,
  FOCUS_OFF,
  openFocusTunnel,
  parseFocusState,
  pickFocusProject,
  planFocusChange,
  serializeFocusState,
  type FocusState,
  type FocusThread,
} from "./mochaFocus.logic";
import type { ThreadMutes } from "./threadMute";

const STAMP = "2026-12-18T01:00:00.000Z";
const group = { projectKey: "repo:mocha", memberRefs: ["env:p1", "remote:p1"] };
const other = { projectKey: "repo:site", memberRefs: ["env:p2"] };

const thread = (
  key: string,
  projectRef: string,
  lastVisitedAt = 0,
  createdAt = 0,
): FocusThread => ({
  key,
  projectRef,
  lastVisitedAt,
  createdAt,
});

const threads = [
  thread("env:t1", "env:p1"),
  thread("remote:t2", "remote:p1"),
  thread("env:t3", "env:p2"),
  thread("env:t4", "env:p2"),
  thread("env:t5", "env:p2"),
  thread("env:t6", "env:p2"),
  thread("env:t7", "env:p2"),
];

const before: ThreadMutes = {
  "env:t1": { level: "sound", setAt: "a" },
  "env:t4": { level: "sound", setAt: "b" },
  "env:t5": { level: "until-done", setAt: "c" },
  "env:t6": { level: "all", setAt: "d" },
  "env:t7": { level: "until-needs-me", setAt: "e" },
};

function open() {
  return openFocusTunnel({ group, threads, mutes: before, scopeKeys: ["a", "b"], stamp: STAMP });
}

describe("pickFocusProject", () => {
  it("uses the open thread's project, matched across environments", () => {
    expect(pickFocusProject("remote:p1", threads, [other, group])).toBe(group);
  });

  it("falls back to the last opened thread when none is open", () => {
    const visited = [thread("env:t1", "env:p1", 5), thread("env:t3", "env:p2", 9)];
    expect(pickFocusProject(null, visited, [group, other])).toBe(other);
  });

  it("is null with no thread ever opened", () => {
    expect(pickFocusProject(null, [], [group])).toBeNull();
  });
});

describe("openFocusTunnel", () => {
  it("mutes only threads outside the project, and leaves ones already as quiet", () => {
    const { tunnel, mutes } = open();
    expect(mutes["env:t1"]).toEqual(before["env:t1"]);
    expect(mutes["remote:t2"]).toBeUndefined();
    for (const key of ["env:t3", "env:t4"]) {
      expect(mutes[key]).toEqual({ level: "until-needs-me", setAt: STAMP });
    }
    expect(mutes["env:t5"]).toEqual(before["env:t5"]);
    expect(mutes["env:t6"]).toEqual(before["env:t6"]);
    expect(mutes["env:t7"]).toEqual(before["env:t7"]);
    expect(tunnel).toEqual({
      projectKey: "repo:mocha",
      scopeBefore: ["a", "b"],
      muted: { "env:t3": null, "env:t4": before["env:t4"] },
      stamp: STAMP,
    });
  });
});

describe("closeFocusMutes", () => {
  it("restores exactly the levels from before Focus", () => {
    const { tunnel, mutes } = open();
    expect(closeFocusMutes(mutes, tunnel)).toEqual(before);
  });

  it("keeps a mute the user changed by hand during Focus", () => {
    const { tunnel, mutes } = open();
    const { "env:t4": _cleared, ...rest } = mutes;
    const during: ThreadMutes = {
      ...rest,
      "env:t3": { level: "all", setAt: "user" },
    };
    const after = closeFocusMutes(during, tunnel);
    expect(after["env:t3"]).toEqual({ level: "all", setAt: "user" });
    expect(after["env:t4"]).toBeUndefined();
    expect(after["env:t6"]).toEqual(before["env:t6"]);
  });

  it("returns the same map when nothing is Focus's to restore", () => {
    const { tunnel } = open();
    expect(closeFocusMutes(before, tunnel)).toBe(before);
  });
});

describe("closeFocusScope", () => {
  it("restores the scope only while it is still Focus's project", () => {
    const { tunnel } = open();
    expect(closeFocusScope(["repo:mocha"], tunnel)).toEqual(["a", "b"]);
    expect(closeFocusScope(["repo:site"], tunnel)).toBeNull();
  });

  it("also restores a cleared scope, and prefers this window's saved scope", () => {
    const { tunnel } = open();
    expect(closeFocusScope([], tunnel)).toEqual(["a", "b"]);
    expect(closeFocusScope(["repo:mocha"], tunnel, ["c"])).toEqual(["c"]);
  });
});

describe("extendFocusTunnel", () => {
  const later = Date.parse(STAMP) + 1000;

  it("mutes threads created outside the project during Focus, and restores them at off", () => {
    const { tunnel, mutes } = open();
    const grown = [
      ...threads,
      thread("env:new", "env:p2", 0, later),
      thread("env:inside", "env:p1", 0, later),
    ];
    const extended = extendFocusTunnel({ tunnel, group, threads: grown, mutes });
    expect(extended?.mutes["env:new"]).toEqual({ level: "until-needs-me", setAt: STAMP });
    expect(extended?.mutes["env:inside"]).toBeUndefined();
    expect(extended?.tunnel.muted["env:new"]).toBeNull();
    expect(closeFocusMutes(extended!.mutes, extended!.tunnel)).toEqual(before);
  });

  it("leaves a new thread alone once recorded, so a hand unmute sticks", () => {
    const { tunnel, mutes } = open();
    const grown = [...threads, thread("env:new", "env:p2", 0, later)];
    const extended = extendFocusTunnel({ tunnel, group, threads: grown, mutes })!;
    const { "env:new": _unmuted, ...byHand } = extended.mutes;
    expect(extendFocusTunnel({ ...extended, group, threads: grown, mutes: byHand })).toBeNull();
  });

  it("ignores threads that existed when Focus turned on", () => {
    const { tunnel, mutes } = open();
    const old = [...threads, thread("env:old", "env:p2", 0, Date.parse(STAMP) - 1)];
    expect(extendFocusTunnel({ tunnel, group, threads: old, mutes })).toBeNull();
  });
});

describe("planFocusChange", () => {
  it("leaves no mute behind when two windows turn Focus on and one turns it off", () => {
    // Shared localStorage; each call rereads it first, as setMochaFocus does.
    let raw: string | null = null;
    let mutes: ThreadMutes = before;
    const toggle = (on: boolean, stamp: string) => {
      const stored: FocusState = parseFocusState(raw);
      const change = planFocusChange(stored, on, {
        mutes,
        scopeKeys: ["a", "b"],
        scopeBefore: null,
        stamp,
        pick: () => ({ group, threads }),
      });
      if (change === null) return;
      raw = serializeFocusState(change.state);
      mutes = change.mutes;
    };
    toggle(true, STAMP);
    toggle(true, "2026-12-18T01:00:01.000Z");
    toggle(false, "2026-12-18T01:00:02.000Z");
    expect(mutes).toEqual(before);
    expect(parseFocusState(raw)).toEqual(FOCUS_OFF);
  });

  it("is null when Focus is already as asked", () => {
    const now = { mutes: before, scopeKeys: [], scopeBefore: null, stamp: STAMP, pick: () => null };
    expect(planFocusChange(FOCUS_OFF, false, now)).toBeNull();
    expect(planFocusChange({ on: true, tunnel: null }, true, now)).toBeNull();
  });
});

describe("focus state storage", () => {
  it("round-trips a tunnel and reads the old on flag", () => {
    const { tunnel } = open();
    const raw = serializeFocusState({ on: true, tunnel });
    expect(parseFocusState(raw)).toEqual({ on: true, tunnel });
    expect(parseFocusState("1")).toEqual({ on: true, tunnel: null });
    expect(parseFocusState(null)).toEqual({ on: false, tunnel: null });
    expect(serializeFocusState({ on: false, tunnel: null })).toBeNull();
  });
});
