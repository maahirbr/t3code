import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";

// Fork-only: the Mocha hub's weekly skill miner writes this file (tools/skill-miner.py).
export const MOCHA_WORKSPACE_HINT = "~/Code/mocha";
export const MOCHA_HUB_PROJECT_STORAGE_KEY = "mocha:hub-project:v1";
export const SKILL_CANDIDATES_PATH = "state/skill-candidates.json";

const trimTrailingSlashes = (path: string) => path.replace(/[\\/]+$/, "");
const folderKey = (path: string) => trimTrailingSlashes(path).toLowerCase();

/** True when a workspace folder basename is "mocha". */
export function isMochaHubFolder(workspaceRoot: string): boolean {
  return /[\\/]mocha$/.test(folderKey(workspaceRoot));
}

export function sameWorkspaceRoot(a: string, b: string): boolean {
  const key = folderKey(a);
  return key !== "" && key === folderKey(b);
}

function readStoredHubRoot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MOCHA_HUB_PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const normalized = trimTrailingSlashes(raw.trim());
    return normalized === "" ? null : normalized;
  } catch {
    return null;
  }
}

const hubListeners = new Set<() => void>();
let hubRootCache: string | null | undefined;

function emitHubRoot() {
  for (const listener of hubListeners) listener();
}

export function getMochaHubRoot(): string | null {
  if (hubRootCache === undefined) hubRootCache = readStoredHubRoot();
  return hubRootCache;
}

export function setMochaHubRoot(workspaceRoot: string): void {
  const normalized = trimTrailingSlashes(workspaceRoot.trim());
  if (normalized === "") return;
  try {
    window.localStorage.setItem(MOCHA_HUB_PROJECT_STORAGE_KEY, normalized);
  } catch {}
  const prev = getMochaHubRoot();
  hubRootCache = normalized;
  if (prev !== normalized) emitHubRoot();
}

export function clearMochaHubRoot(): void {
  try {
    window.localStorage.removeItem(MOCHA_HUB_PROJECT_STORAGE_KEY);
  } catch {}
  const prev = getMochaHubRoot();
  hubRootCache = null;
  if (prev !== null) emitHubRoot();
}

function onHubStorage(event: StorageEvent) {
  if (event.key !== MOCHA_HUB_PROJECT_STORAGE_KEY && event.key !== null) return;
  const prev = getMochaHubRoot();
  const next = readStoredHubRoot();
  if (prev === next) return;
  hubRootCache = next;
  emitHubRoot();
}

export function subscribeMochaHubRoot(listener: () => void): () => void {
  if (hubListeners.size === 0 && typeof window !== "undefined") {
    hubRootCache = readStoredHubRoot();
    window.addEventListener("storage", onHubStorage);
  }
  hubListeners.add(listener);
  return () => {
    hubListeners.delete(listener);
    if (hubListeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onHubStorage);
    }
  };
}

export function useMochaHubRoot(): string | null {
  return useSyncExternalStore(subscribeMochaHubRoot, getMochaHubRoot, () => null);
}

/**
 * Resolves the Mocha hub project. An explicit pin never falls back to an unpinned folder if missing;
 * unpinned lookup prefers a unique `…/Code/mocha` and returns null when multiple `mocha` folders conflict.
 */
export function findMochaProject<T extends { readonly workspaceRoot: string }>(
  projects: ReadonlyArray<T>,
  pinnedRoot: string | null = getMochaHubRoot(),
): T | null {
  if (pinnedRoot) {
    const target = folderKey(pinnedRoot);
    return projects.find((project) => folderKey(project.workspaceRoot) === target) ?? null;
  }
  const named = projects.filter((project) => isMochaHubFolder(project.workspaceRoot));
  const codeMocha = named.filter((project) =>
    /[\\/]code[\\/]mocha$/.test(folderKey(project.workspaceRoot)),
  );
  if (codeMocha.length === 1) return codeMocha[0] ?? null;
  return named.length === 1 ? (named[0] ?? null) : null;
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
