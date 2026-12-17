import { describe, expect, it } from "vite-plus/test";

import {
  closeFocusMutes,
  closeFocusScope,
  openFocusTunnel,
  parseFocusState,
  pickFocusProject,
  serializeFocusState,
  type FocusThread,
} from "./mochaFocus.logic";
import type { ThreadMutes } from "./threadMute";

const STAMP = "2026-12-18T01:00:00.000Z";
const group = { projectKey: "repo:mocha", memberRefs: ["env:p1", "remote:p1"] };
const other = { projectKey: "repo:site", memberRefs: ["env:p2"] };

const thread = (key: string, projectRef: string, lastVisitedAt = 0): FocusThread => ({
  key,
  projectRef,
  lastVisitedAt,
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
    for (const key of ["env:t3", "env:t4", "env:t5"]) {
      expect(mutes[key]).toEqual({ level: "until-needs-me", setAt: STAMP });
    }
    expect(mutes["env:t6"]).toEqual(before["env:t6"]);
    expect(mutes["env:t7"]).toEqual(before["env:t7"]);
    expect(tunnel).toEqual({
      projectKey: "repo:mocha",
      scopeBefore: ["a", "b"],
      muted: { "env:t3": null, "env:t4": before["env:t4"], "env:t5": before["env:t5"] },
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
      "env:t5": { level: "until-needs-me", setAt: "user" },
    };
    const after = closeFocusMutes(during, tunnel);
    expect(after["env:t3"]).toEqual({ level: "all", setAt: "user" });
    expect(after["env:t4"]).toBeUndefined();
    expect(after["env:t5"]).toEqual({ level: "until-needs-me", setAt: "user" });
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
    expect(closeFocusScope([], tunnel)).toBeNull();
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
