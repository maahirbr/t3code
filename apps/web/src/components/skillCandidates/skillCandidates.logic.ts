import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "~/rpc/atomRegistry";

// Fork-only: the Mocha hub's weekly skill miner writes this file (tools/skill-miner.py).
export const MOCHA_WORKSPACE_HINT = "~/Code/mocha";
export const SKILL_CANDIDATES_PATH = "state/skill-candidates.json";

const folderKey = (path: string) => path.replace(/[\\/]+$/, "").toLowerCase();

/** Any project whose folder is named "mocha", preferring one at `…/Code/mocha`. */
export function findMochaProject<T extends { readonly workspaceRoot: string }>(
  projects: ReadonlyArray<T>,
): T | null {
  const named = projects.filter((project) => /[\\/]mocha$/.test(folderKey(project.workspaceRoot)));
  return (
    named.find((project) => folderKey(project.workspaceRoot).endsWith("/code/mocha")) ??
    named[0] ??
    null
  );
}

const SkillCandidate = Schema.Struct({
  name: Schema.String,
  summary: Schema.String,
  trigger: Schema.String,
  count: Schema.Number,
  projects: Schema.Array(Schema.String),
  examples: Schema.Array(Schema.String),
});
export type SkillCandidate = typeof SkillCandidate.Type;

const SkillCandidatesReport = Schema.Struct({
  generated: Schema.String,
  days: Schema.Number,
  prompts_read: Schema.Number,
  candidates: Schema.Array(SkillCandidate),
});
export type SkillCandidatesReport = typeof SkillCandidatesReport.Type;

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(SkillCandidatesReport));

/** Null when the contents are not a skill miner report. */
export function parseSkillCandidates(contents: string): SkillCandidatesReport | null {
  return Option.getOrNull(decodeReport(contents));
}

// The miner writes full sentences; the prompt adds its own full stop.
const clause = (text: string) => text.trim().replace(/\.+$/, "");

export function skillCreatorPrompt(candidate: SkillCandidate): string {
  const examples = candidate.examples.map((example) => `\n- ${example}`).join("");
  return (
    `Use the skill-creator skill to build a skill named \`${candidate.name}\`. ` +
    `What it does: ${clause(candidate.summary)}. ` +
    `When it should trigger: ${clause(candidate.trigger)}. ` +
    `Seen ${candidate.count} times across ${candidate.projects.join(", ")}. ` +
    `Real examples of the request:${examples}\n` +
    "Check ~/.claude/skills-guide.md first so it does not duplicate an installed skill, and show me the SKILL.md before installing it."
  );
}

export const skillCandidatesDialogOpenAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("skill-candidates:dialog-open"),
);

export function openSkillCandidates(): void {
  appAtomRegistry.set(skillCandidatesDialogOpenAtom, true);
}

export function closeSkillCandidates(): void {
  appAtomRegistry.set(skillCandidatesDialogOpenAtom, false);
}
