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

const PROJECT_CARD_WINDOW_MS = 7 * 24 * 60 * 60_000;
export const PROJECT_CARD_LIMIT = 6;

export interface ProjectCardInput {
  readonly key: string;
  readonly title: string;
  readonly repo: ProjectRepoRef;
}

export interface ProjectCard<P extends ProjectCardInput = ProjectCardInput> {
  readonly project: P;
  readonly newest: MochaHomeThread;
  readonly running: ReadonlyArray<RunningItem>;
  readonly momentum: Momentum;
  readonly lastActivity: number;
  /** The newest CI run for the repo, only when it failed. */
  readonly failedCi: { readonly workflow: string; readonly url?: string } | null;
}

const timeOf = (iso: string | null | undefined) => {
  const value = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(value) ? value : null;
};

/** Live cards order by this, not by activity: a streaming thread updates all the time. */
const runStart = (card: ProjectCard) => timeOf(card.running[0]?.thread.runStartedAt) ?? 0;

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
      const at = timeOf(thread.updatedAt) ?? timeOf(thread.createdAt) ?? 0;
      if (at > newestAt || (at === newestAt && newest !== null && thread.key < newest.key)) {
        newest = thread;
        newestAt = at;
      }
    }
    if (newest === null) continue;
    const stale = newestAt < cutoff || isStaleScratchTitle(project.title);
    if (stale && !threads.some(isRunning)) continue;

    const matches = (repo: string) => feedRepoMatches(project.repo, repo);
    const ci = (input.github?.ci ?? [])
      .filter((run) => matches(run.repo))
      .reduce<GithubFeed["ci"][number] | null>(
        (best, next) =>
          best === null || (timeOf(next.ts) ?? 0) > (timeOf(best.ts) ?? 0) ? next : best,
        null,
      );

    cards.push({
      project,
      newest,
      running: deriveRunning(threads, input.now),
      momentum: deriveMomentum(threads, input.now),
      lastActivity: newestAt,
      failedCi:
        ci?.status === "failed"
          ? { workflow: ci.workflow, ...(ci.url ? { url: ci.url } : {}) }
          : null,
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

const RELEASE_WORKFLOW = /release|deploy|publish/i;

/** Release and deploy workflows whose newest finished run failed, newest first. */
export function deriveFailedReleases(github: GithubFeed | null): ReadonlyArray<GlanceCi> {
  const newest = new Map<string, GlanceCi>();
  for (const run of github?.ci ?? []) {
    // A run in progress does not clear a failure yet.
    if (run.status === "running" || !RELEASE_WORKFLOW.test(run.workflow)) continue;
    const key = `${run.repo.toLowerCase()} ${run.workflow}`;
    const best = newest.get(key);
    if (best === undefined || (timeOf(run.ts) ?? 0) > (timeOf(best.ts) ?? 0)) newest.set(key, run);
  }
  return [...newest.values()]
    .filter((run) => run.status === "failed")
    .toSorted((a, b) => (timeOf(b.ts) ?? 0) - (timeOf(a.ts) ?? 0));
}
