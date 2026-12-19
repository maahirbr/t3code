import type { EnvironmentThread } from "@t3tools/client-runtime/state/models";
import type { VcsStatusResult } from "@t3tools/contracts";

import type { GithubFeed, GlanceCi } from "./ambientGlance.logic";
import {
  deriveMomentum,
  deriveRunning,
  isRunning,
  isStaleScratchTitle,
  type MochaHomeThread,
  type Momentum,
  type RunningItem,
} from "./mochaHome.logic";
import { parseIsoMs } from "./localTime.logic";

/** What a project offers for joining feed rows: its remote `owner/repo`, else its folder name. */
export interface ProjectRepoRef {
  readonly slug: string | null;
  readonly folder: string;
}

const REMOTE_PATTERNS = [
  // git@github.com:owner/repo.git, ssh://git@host/owner/repo.git, https://host/owner/repo
  /^[^@\s]+@[^:\s]+:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/,
  /^[a-z+]+:\/\/[^/\s]+\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i,
];

/** `owner/repo`, lower-cased, from a git remote URL; null for anything else. */
export function repoSlugFromRemoteUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  for (const pattern of REMOTE_PATTERNS) {
    const match = pattern.exec(trimmed);
    if (match?.[1] && match[2]) return `${match[1]}/${match[2]}`.toLowerCase();
  }
  return null;
}

function folderName(workspaceRoot: string): string {
  return (workspaceRoot.split(/[\\/]/).findLast(Boolean) ?? "").toLowerCase();
}

export function projectRepoRef(project: {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?:
    | {
        readonly owner?: string | undefined;
        readonly name?: string | undefined;
        readonly locator: { readonly remoteUrl: string };
      }
    | null
    | undefined;
}): ProjectRepoRef {
  const identity = project.repositoryIdentity;
  const slug =
    identity?.owner && identity.name
      ? `${identity.owner}/${identity.name}`.toLowerCase()
      : repoSlugFromRemoteUrl(identity?.locator.remoteUrl);
  return { slug, folder: folderName(project.workspaceRoot) };
}

/**
 * A feed's `owner/repo` belongs to a project when it equals the project's remote. A project with
 * no known remote falls back to its folder name matching the repo name.
 */
export function feedRepoMatches(ref: ProjectRepoRef, feedRepo: string): boolean {
  const repo = feedRepo.trim().toLowerCase();
  if (ref.slug !== null) return ref.slug === repo;
  const name = repo.split("/").at(-1) ?? "";
  return ref.folder !== "" && ref.folder === name;
}

/** Commits and files in a project folder that have not left the machine. */
export function openWork(
  status: Pick<
    VcsStatusResult,
    "isRepo" | "aheadCount" | "hasWorkingTreeChanges" | "workingTree"
  > | null,
): { readonly unpushed: number; readonly uncommitted: number } {
  if (status === null || !status.isRepo) return { unpushed: 0, uncommitted: 0 };
  return {
    unpushed: status.aheadCount,
    uncommitted: status.hasWorkingTreeChanges
      ? (status.workingTree.fileCount ?? status.workingTree.files.length)
      : 0,
  };
}

const PROJECT_CARD_WINDOW_MS = 7 * 24 * 60 * 60_000;
const PROJECT_CARD_LIMIT = 6;

export interface ProjectCardInput {
  readonly key: string;
  readonly title: string;
  readonly repo: ProjectRepoRef;
}

export interface FailedCiSummary {
  readonly workflow: string;
  readonly url?: string;
}

export interface ProjectCard<P extends ProjectCardInput = ProjectCardInput> {
  readonly project: P;
  readonly newest: MochaHomeThread;
  readonly running: ReadonlyArray<RunningItem>;
  readonly momentum: Momentum;
  readonly lastActivity: number;
  /** The newest CI run for the repo, only when it failed. */
  readonly failedCi: FailedCiSummary | null;
}

export function deriveProjectFailedCi(
  repo: ProjectRepoRef,
  github: GithubFeed | null,
): FailedCiSummary | null {
  const ci = (github?.ci ?? [])
    .filter((run) => feedRepoMatches(repo, run.repo))
    .reduce<GithubFeed["ci"][number] | null>(
      (best, next) =>
        best === null || (parseIsoMs(next.ts) ?? 0) > (parseIsoMs(best.ts) ?? 0) ? next : best,
      null,
    );
  return ci?.status === "failed"
    ? { workflow: ci.workflow, ...(ci.url ? { url: ci.url } : {}) }
    : null;
}

/** Live cards order by this, not by activity: a streaming thread updates all the time. */
const runStart = (card: ProjectCard) => parseIsoMs(card.running[0]?.thread.runStartedAt) ?? 0;

/**
 * Projects with thread activity in the last 7 days, at most six: live ones first, longest run on
 * top, then newest. A project with a run always gets its card, because the cards are where Home
 * shows runs.
 */
export function deriveProjectCards<P extends ProjectCardInput>(input: {
  readonly projects: ReadonlyArray<P>;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly github: GithubFeed | null;
  readonly now: number;
}): ReadonlyArray<ProjectCard<P>> {
  const byProject = new Map<string, MochaHomeThread[]>();
  for (const thread of input.threads) {
    const list = byProject.get(thread.projectKey);
    if (list) list.push(thread);
    else byProject.set(thread.projectKey, [thread]);
  }
  const cutoff = input.now - PROJECT_CARD_WINDOW_MS;
  const cards: ProjectCard<P>[] = [];
  for (const project of input.projects) {
    const threads = byProject.get(project.key);
    if (!threads) continue;
    let newest: MochaHomeThread | null = null;
    let newestAt = Number.NEGATIVE_INFINITY;
    for (const thread of threads) {
      const at = parseIsoMs(thread.updatedAt) ?? parseIsoMs(thread.createdAt) ?? 0;
      if (at > newestAt || (at === newestAt && newest !== null && thread.key < newest.key)) {
        newest = thread;
        newestAt = at;
      }
    }
    if (newest === null) continue;
    const stale = newestAt < cutoff || isStaleScratchTitle(project.title);
    if (stale && !threads.some(isRunning)) continue;

    cards.push({
      project,
      newest,
      running: deriveRunning(threads, input.now),
      momentum: deriveMomentum(threads, input.now),
      lastActivity: newestAt,
      failedCi: deriveProjectFailedCi(project.repo, input.github),
    });
  }
  const liveCount = cards.filter((card) => card.running.length > 0).length;
  return cards
    .toSorted(
      (a, b) =>
        Number(b.running.length > 0) - Number(a.running.length > 0) ||
        runStart(a) - runStart(b) ||
        b.lastActivity - a.lastActivity ||
        a.project.key.localeCompare(b.project.key),
    )
    .slice(0, Math.max(PROJECT_CARD_LIMIT, liveCount));
}

const IDLE_CARD_MS = 2 * 24 * 60 * 60_000;

/** Old enough that the project's state has slipped the mind. */
export function isIdleCard(card: ProjectCard, now: number): boolean {
  return card.running.length === 0 && now - card.lastActivity >= IDLE_CARD_MS;
}

const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm;
const ENDS_IN_QUESTION = /[?？][\s*_`"”')]*$/;

/**
 * The Markdown line that says where a thread stopped: the last question in the agent's final
 * message, else that message's last line of prose. A question deep in a paragraph loses the
 * sentences before it, since only the start of the line is sure to be seen.
 */
export function whereItStopped(message: string): string | null {
  const lines = message
    .replace(CODE_FENCE, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line));
  const question = lines.findLast((line) => ENDS_IN_QUESTION.test(line));
  if (question !== undefined) return question.split(/(?<=[.!?。！？])\s+/).at(-1) ?? question;
  return lines.at(-1) ?? null;
}

/** The text of the agent's last non-empty message in a loaded thread. */
export function lastAgentMessage(thread: EnvironmentThread | null): string | null {
  const last = thread?.projection.messages.findLast(
    (message) => message.role === "assistant" && message.text.trim() !== "",
  );
  return last?.text ?? null;
}

const RELEASE_WORKFLOW = /release|deploy|publish/i;

/** Release and deploy workflows whose newest finished run failed, newest first. */
export function deriveFailedReleases(github: GithubFeed | null): ReadonlyArray<GlanceCi> {
  const newest = new Map<string, GlanceCi>();
  for (const run of github?.ci ?? []) {
    // A run in progress does not clear a failure yet.
    if (run.status === "running" || !RELEASE_WORKFLOW.test(run.workflow)) continue;
    const key = `${run.repo.toLowerCase()} ${run.workflow}`;
    const best = newest.get(key);
    if (best === undefined || (parseIsoMs(run.ts) ?? 0) > (parseIsoMs(best.ts) ?? 0))
      newest.set(key, run);
  }
  return [...newest.values()]
    .filter((run) => run.status === "failed")
    .toSorted((a, b) => (parseIsoMs(b.ts) ?? 0) - (parseIsoMs(a.ts) ?? 0));
}

const PROJECT_PANEL_THREAD_LIMIT = 3;
export const PROJECT_PANEL_COLLAPSED_STORAGE_KEY = "mocha:right-panel-project-collapsed:v1";

const NEEDS_YOU_STATUSES: ReadonlySet<MochaHomeThread["status"]> = new Set([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);

function peerThreadPriority(thread: MochaHomeThread): number {
  if (isRunning(thread)) return 3;
  if (
    thread.settledAt === null &&
    NEEDS_YOU_STATUSES.has(thread.status) &&
    thread.muteLevel !== "all"
  ) {
    return 2;
  }
  return thread.settledAt === null ? 1 : 0;
}

/** Other threads in the same project, live and waiting work first, then newest. */
export function deriveProjectPeerThreads(input: {
  readonly projectKey: string;
  readonly currentThreadKey: string;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly limit?: number;
}): ReadonlyArray<MochaHomeThread> {
  const recency = (thread: MochaHomeThread) =>
    parseIsoMs(thread.updatedAt) ?? parseIsoMs(thread.createdAt) ?? 0;
  return input.threads
    .filter(
      (thread) => thread.projectKey === input.projectKey && thread.key !== input.currentThreadKey,
    )
    .toSorted(
      (a, b) =>
        peerThreadPriority(b) - peerThreadPriority(a) ||
        recency(b) - recency(a) ||
        a.key.localeCompare(b.key),
    )
    .slice(0, input.limit ?? PROJECT_PANEL_THREAD_LIMIT);
}

export function readProjectPanelCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PROJECT_PANEL_COLLAPSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeProjectPanelCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROJECT_PANEL_COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {}
}
