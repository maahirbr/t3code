import { describe, expect, it } from "vite-plus/test";

import { parseSkillCandidates, skillCreatorPrompt } from "./skillCandidates.logic";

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
