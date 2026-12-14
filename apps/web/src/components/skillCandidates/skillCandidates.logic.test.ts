import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  findMochaProject,
  MOCHA_HUB_PROJECT_STORAGE_KEY,
  parseSkillCandidates,
  skillCreatorPrompt,
} from "./skillCandidates.logic";

const candidate = {
  name: "team-push-merge-deploy",
  summary: "Merge a teammate's push, then deploy.",
  trigger: "Use when the user says to check for new pushes",
  count: 30,
  projects: ["nico-desk", "mocha"],
  examples: ["check if khushi pushed anything", "merge and push"],
};

describe("skillCreatorPrompt", () => {
  it("writes the skill-creator request with one full stop per sentence", () => {
    expect(skillCreatorPrompt(candidate)).toBe(
      "Use the skill-creator skill to build a skill named `team-push-merge-deploy`. " +
        "What it does: Merge a teammate's push, then deploy. " +
        "When it should trigger: Use when the user says to check for new pushes. " +
        "Seen 30 times across nico-desk, mocha. " +
        "Real examples of the request:\n- check if khushi pushed anything\n- merge and push\n" +
        "Check ~/.claude/skills-guide.md first so it does not duplicate an installed skill, and show me the SKILL.md before installing it.",
    );
  });
});

describe("parseSkillCandidates", () => {
  it("reads a miner report and rejects anything else", () => {
    const report = {
      generated: "2026-12-13",
      days: 14,
      prompts_read: 2195,
      candidates: [candidate],
    };
    expect(parseSkillCandidates(JSON.stringify(report))).toEqual(report);
    expect(parseSkillCandidates("{}")).toBeNull();
    expect(parseSkillCandidates("not json")).toBeNull();
  });
});

describe("findMochaProject", () => {
  it("picks a unique Code/mocha or single mocha folder, and refuses ambiguous duplicates", () => {
    const codeHub = { id: "1", workspaceRoot: "/Users/demo/Code/mocha/" };
    const clone = { id: "2", workspaceRoot: "/Users/demo/vendor/mocha" };
    const fork = { id: "3", workspaceRoot: "/tmp/mocha" };

    expect(findMochaProject([clone, codeHub], null)).toBe(codeHub);
    expect(findMochaProject([clone], null)).toBe(clone);
    expect(findMochaProject([clone, fork], null)).toBeNull();
    expect(
      findMochaProject([{ id: "4", workspaceRoot: "/Users/demo/Code/other" }], null),
    ).toBeNull();
  });

  it("honors an explicit pin and never falls back when missing", () => {
    const codeHub = { id: "1", workspaceRoot: "/Users/demo/Code/mocha" };
    const clone = { id: "2", workspaceRoot: "/Users/demo/vendor/mocha" };

    expect(findMochaProject([codeHub, clone], "/Users/demo/vendor/mocha/")).toBe(clone);
    expect(findMochaProject([codeHub], "/Users/demo/vendor/mocha")).toBeNull();
  });
});

describe("mocha hub pin store", () => {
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
      removeEventListener: (_type: string, listener: (event: { key: string | null }) => void) => {
        storageListeners = storageListeners.filter((item) => item !== listener);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists, clears, and syncs across tabs with listener cleanup", async () => {
    const logic = await import("./skillCandidates.logic");
    const listener = vi.fn();
    const unsubscribe = logic.subscribeMochaHubRoot(listener);

    expect(logic.getMochaHubRoot()).toBeNull();
    logic.setMochaHubRoot(" /Users/demo/Code/mocha/ ");
    expect(store.get(MOCHA_HUB_PROJECT_STORAGE_KEY)).toBe("/Users/demo/Code/mocha");
    expect(logic.getMochaHubRoot()).toBe("/Users/demo/Code/mocha");
    expect(listener).toHaveBeenCalledTimes(1);

    store.set(MOCHA_HUB_PROJECT_STORAGE_KEY, "/Users/demo/custom/mocha");
    for (const onStorage of storageListeners) onStorage({ key: MOCHA_HUB_PROJECT_STORAGE_KEY });
    expect(logic.getMochaHubRoot()).toBe("/Users/demo/custom/mocha");
    expect(listener).toHaveBeenCalledTimes(2);

    logic.clearMochaHubRoot();
    expect(store.has(MOCHA_HUB_PROJECT_STORAGE_KEY)).toBe(false);
    expect(logic.getMochaHubRoot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    expect(storageListeners).toHaveLength(0);
  });
});
