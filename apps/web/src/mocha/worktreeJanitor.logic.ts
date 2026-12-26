import {
  threadFollowsConnection,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { VcsListedWorktree, VcsRef, VcsRefreshStatusResponse } from "@t3tools/contracts/git";

/** A worktree untouched this long is offered for cleanup. */
export const WORKTREE_STALE_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

export type WorktreeKeepReason =
  | "dirty"
  | "status-unknown"
  | "unpushed"
  | "push-state-unknown"
  | "running-thread"
  | "recently-used"
  | "task-folder"
  | "project-root"
  | "no-permission"
  | "idle-unknown";

export interface JanitorAttachedThread {
  readonly id: string;
  readonly title: string;
  /** At work, or parked on background tasks that hold its completion. */
  readonly running: boolean;
  /** Its latest user message or run; null when unknown. */
  readonly lastActivityAt: string | null;
}

/** What a row is checked against besides the worktree itself. */
export interface JanitorCheck {
  readonly attachedThreads: ReadonlyArray<JanitorAttachedThread>;
  /** Workspace roots of every project in the row's environment. */
  readonly projectRoots: ReadonlyArray<string>;
  readonly nowMs: number;
}

type JanitorThreadShell = Pick<
  EnvironmentThreadShell,
  "title" | "runtime" | "pendingBackgroundTasks" | "latestUserMessageAt" | "latestRun"
>;

/** An attached thread as its shell describes it; a thread with no loaded shell is not running. */
export function janitorAttachedThread(
  id: string,
  shell: JanitorThreadShell | null,
): JanitorAttachedThread {
  if (shell === null) return { id, title: "", running: false, lastActivityAt: null };
  const run = shell.latestRun;
  const times = [
    shell.latestUserMessageAt,
    run?.completedAt ?? null,
    run?.startedAt ?? null,
    run?.requestedAt ?? null,
  ]
    .map((time) => (time === null ? Number.NaN : Date.parse(time)))
    .filter(Number.isFinite);
  return {
    id,
    title: shell.title,
    running: threadFollowsConnection(shell),
    lastActivityAt: times.length === 0 ? null : new Date(Math.max(...times)).toISOString(),
  };
}

/** One project's listing, as `vcs.listWorktrees` returned it for the project root. */
export interface JanitorListing {
  readonly environmentId: EnvironmentId;
  /** The project root; removal runs from here. */
  readonly cwd: string;
  readonly projectName: string;
  readonly canRemove: boolean;
  readonly worktrees: ReadonlyArray<VcsListedWorktree>;
}

export interface StaleWorktree {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly projectName: string;
  readonly canRemove: boolean;
  readonly worktree: VcsListedWorktree;
  readonly idleDays: number;
}

export interface JanitorRow extends Omit<StaleWorktree, "idleDays"> {
  /** Null when nothing says when the worktree was last used. */
  readonly idleDays: number | null;
  /** Set when read without `vcs.listWorktrees`, from refs, local git reads and threads. */
  readonly reduced: RefWorktree | null;
  readonly attachedThreads: ReadonlyArray<JanitorAttachedThread>;
  /** Empty when the worktree may be removed. */
  readonly keepReasons: ReadonlyArray<WorktreeKeepReason>;
}

export function janitorWorktreeKey(environmentId: EnvironmentId, path: string): string {
  return `${environmentId}\u0000${path}`;
}

function daysSince(time: string | null, nowMs: number): number | null {
  if (time === null) return null;
  const timeMs = Date.parse(time);
  if (!Number.isFinite(timeMs)) return null;
  return Math.max(0, Math.floor((nowMs - timeMs) / DAY_MS));
}

/** Whole days since the worktree's HEAD or its last reflog entry changed; null when unknown. */
function worktreeIdleDays(worktree: VcsListedWorktree, nowMs: number): number | null {
  return daysSince(worktree.lastModifiedAt, nowMs);
}

/** Git's idle days, cut short by the newest activity of a thread attached to the worktree. */
function janitorIdleDays(
  gitIdleDays: number,
  attachedThreads: ReadonlyArray<JanitorAttachedThread>,
  nowMs: number,
): number {
  return Math.min(
    gitIdleDays,
    ...attachedThreads
      .map((thread) => daysSince(thread.lastActivityAt, nowMs))
      .filter((days) => days !== null),
  );
}

function isSameOrInside(parent: string, child: string): boolean {
  return child === parent || child.startsWith(`${parent}/`) || child.startsWith(`${parent}\\`);
}

/**
 * Linked worktrees idle for at least a week, oldest first. Projects that share a repository list
 * the same worktrees; each appears once, under the first project that listed it.
 */
export function collectStaleWorktrees(
  listings: ReadonlyArray<JanitorListing>,
  nowMs: number,
): ReadonlyArray<StaleWorktree> {
  const stale = new Map<string, StaleWorktree>();
  for (const listing of listings) {
    for (const worktree of listing.worktrees) {
      if (worktree.isMain) continue;
      const idleDays = worktreeIdleDays(worktree, nowMs);
      if (idleDays === null || idleDays < WORKTREE_STALE_AFTER_DAYS) continue;
      const key = janitorWorktreeKey(listing.environmentId, worktree.path);
      if (stale.has(key)) continue;
      stale.set(key, {
        key,
        environmentId: listing.environmentId,
        cwd: listing.cwd,
        projectName: listing.projectName,
        canRemove: listing.canRemove,
        worktree,
        idleDays,
      });
    }
  }
  return [...stale.values()].toSorted((left, right) => right.idleDays - left.idleDays);
}

/** Why a worktree must stay. Unknown state counts against removal. */
export function worktreeKeepReasons(
  worktree: VcsListedWorktree,
  check: Omit<JanitorCheck, "nowMs">,
  canRemove: boolean,
): ReadonlyArray<WorktreeKeepReason> {
  const reasons: WorktreeKeepReason[] = [];
  if (worktree.dirty === null) reasons.push("status-unknown");
  else if (worktree.dirty) reasons.push("dirty");
  if (worktree.aheadCount === null) reasons.push("push-state-unknown");
  else if (worktree.aheadCount > 0) reasons.push("unpushed");
  if (check.attachedThreads.some((thread) => thread.running)) reasons.push("running-thread");
  // The server removes a task folder's worktree with the whole folder, sibling worktrees too;
  // a server that does not say counts as one.
  if (worktree.inTaskFolder !== false) reasons.push("task-folder");
  if (check.projectRoots.some((root) => isSameOrInside(worktree.path, root))) {
    reasons.push("project-root");
  }
  if (!canRemove) reasons.push("no-permission");
  return reasons;
}

/** A row whose idle time, threads included, is under a week carries "recently-used". */
export function toJanitorRow(stale: StaleWorktree, check: JanitorCheck): JanitorRow {
  const gitIdleDays = worktreeIdleDays(stale.worktree, check.nowMs);
  const idleDays =
    gitIdleDays === null ? 0 : janitorIdleDays(gitIdleDays, check.attachedThreads, check.nowMs);
  const reasons = worktreeKeepReasons(stale.worktree, check, stale.canRemove);
  return {
    ...stale,
    idleDays,
    reduced: null,
    attachedThreads: check.attachedThreads,
    keepReasons: idleDays >= WORKTREE_STALE_AFTER_DAYS ? reasons : [...reasons, "recently-used"],
  };
}

/** A scanned row worth showing: idle a week or more, threads included, or idle for an unknown time. */
export function isStaleJanitorRow(row: JanitorRow): boolean {
  return row.idleDays === null || row.idleDays >= WORKTREE_STALE_AFTER_DAYS;
}

/** Removable rows first, then kept ones; each group oldest first. */
export function sortJanitorRows(rows: ReadonlyArray<JanitorRow>): ReadonlyArray<JanitorRow> {
  return rows.toSorted(
    (left, right) =>
      Number(left.keepReasons.length > 0) - Number(right.keepReasons.length > 0) ||
      (right.idleDays ?? -1) - (left.idleDays ?? -1),
  );
}

export function defaultSelectedKeys(rows: ReadonlyArray<JanitorRow>): ReadonlySet<string> {
  return new Set(rows.filter((row) => row.keepReasons.length === 0).map((row) => row.key));
}

/**
 * Re-checks a selected row against a listing read just before removal. Null when the worktree is
 * gone, so there is nothing left to remove.
 */
export function recheckJanitorRow(
  row: JanitorRow,
  freshWorktrees: ReadonlyArray<VcsListedWorktree>,
  check: JanitorCheck,
): JanitorRow | null {
  const fresh = freshWorktrees.find((worktree) => worktree.path === row.worktree.path);
  // toJanitorRow recomputes idle days from the fresh listing.
  return fresh === undefined
    ? null
    : toJanitorRow({ ...row, worktree: fresh, idleDays: row.idleDays ?? 0 }, check);
}

/** How many worktree reads run at once on a server without `vcs.listWorktrees`. */
export const REDUCED_STATUS_CONCURRENCY = 4;

/** The defect a server sends for an RPC method it does not have, as `squashAtomCommandFailure` gives it. */
export function isMissingRpcMethod(failure: unknown, method: string): boolean {
  return failure instanceof Error && failure.message === `Unknown request tag: ${method}`;
}

/** Remote-tracking refs a worktree's HEAD is checked against to tell if its commits are pushed. */
export interface PushBases {
  /** The branch's own upstream. */
  readonly own: string | null;
  /** Without one: the upstreams of the project's default and current branches. */
  readonly fallback: ReadonlyArray<string>;
}

export interface RefWorktree {
  readonly path: string;
  readonly branch: string;
  readonly pushBases: PushBases;
}

function remoteTrackingRef(ref: string | undefined): string | null {
  return ref !== undefined && ref.startsWith("refs/remotes/") ? ref : null;
}

/**
 * Worktree candidates as `vcs.listRefs` names them: local branches checked out somewhere other
 * than the listed folder's own checkout. A worktree on a detached HEAD has no branch, so it is
 * missing. One may still be the main checkout, when the listed folder is itself a linked worktree.
 */
export function worktreesFromRefs(
  refs: ReadonlyArray<
    Pick<VcsRef, "name" | "isRemote" | "current" | "isDefault" | "upstreamRef" | "worktreePath">
  >,
): ReadonlyArray<RefWorktree> {
  const local = refs.filter((ref) => ref.isRemote !== true);
  const fallback = [
    ...new Set(
      local
        .filter((ref) => ref.isDefault || ref.current)
        .map((ref) => remoteTrackingRef(ref.upstreamRef))
        .filter((ref) => ref !== null),
    ),
  ];
  const byPath = new Map<string, RefWorktree>();
  for (const ref of local) {
    if (ref.current || ref.worktreePath === null || byPath.has(ref.worktreePath)) continue;
    const own = remoteTrackingRef(ref.upstreamRef);
    byPath.set(ref.worktreePath, {
      path: ref.worktreePath,
      branch: ref.name,
      pushBases: { own, fallback: own === null ? fallback : [] },
    });
  }
  return [...byPath.values()];
}

/** Where a worktree's `.git` sits: a file in a linked worktree, a folder in a main checkout. */
export function worktreeGitEntryPath(path: string): string {
  return `${path.replace(/[\\/]+$/, "")}/.git`;
}

/** A `.git` entry that marks a linked worktree. A main checkout, or a folder gone from disk, has none. */
export function isLinkedWorktreeGitEntry(entry: { readonly kind: string } | null | undefined) {
  return entry?.kind === "file";
}

/**
 * Days since the newest activity of the attached threads. Null when no thread is attached or any
 * thread's activity is unknown, since that thread may have been used yesterday.
 */
export function threadIdleDays(
  attachedThreads: ReadonlyArray<JanitorAttachedThread>,
  nowMs: number,
): number | null {
  if (attachedThreads.length === 0) return null;
  const days = attachedThreads.map((thread) => daysSince(thread.lastActivityAt, nowMs));
  const known = days.filter((value) => value !== null);
  return known.length === days.length ? Math.min(...known) : null;
}

/**
 * Reads the families of threads this client has not loaded, one family per thread not yet seen. A
 * family holds the whole tree, settled threads and idle subagents too, so one read often answers
 * many threads. An archived thread is in no family and stays null.
 */
export async function readThreadFamilies<Id extends string, Row extends { readonly id: string }>(
  threadIds: ReadonlyArray<Id>,
  readFamily: (threadId: Id) => Promise<ReadonlyArray<Row> | null>,
): Promise<ReadonlyMap<string, Row | null>> {
  const found = new Map<string, Row | null>();
  for (const threadId of threadIds) {
    if (found.has(threadId)) continue;
    for (const row of (await readFamily(threadId)) ?? []) found.set(row.id, row);
    if (!found.has(threadId)) found.set(threadId, null);
  }
  return found;
}

/** Whether a local `vcs.refreshStatus` answer shows changes; null when it says nothing usable. */
export function reducedDirty(response: VcsRefreshStatusResponse): boolean | null {
  if ("omitted" in response || !response.isRepo) return null;
  return response.hasWorkingTreeChanges;
}

/** A `review.getBranchCommits` answer: commits on HEAD that a base does not have. */
export interface BranchCommitsAnswer {
  readonly commitCount: number;
  readonly truncated: boolean;
}

/**
 * Commits on HEAD that no remote-tracking base has; 0 is pushed, null unknown. Against its own
 * upstream the count is exact. Against a fallback base only zero says anything: a branch merged
 * there is pushed, any other count may be commits pushed elsewhere.
 */
export async function readAheadCount(
  bases: PushBases,
  readCommits: (baseRef: string) => Promise<BranchCommitsAnswer | null>,
): Promise<number | null> {
  if (bases.own !== null) {
    const answer = await readCommits(bases.own);
    return answer === null || answer.truncated ? null : answer.commitCount;
  }
  for (const base of bases.fallback) {
    const answer = await readCommits(base);
    if (answer !== null && !answer.truncated && answer.commitCount === 0) return 0;
  }
  return null;
}

/** What local git reads say about one worktree. Null is unknown. */
export interface ReducedGitFacts {
  readonly dirty: boolean | null;
  readonly aheadCount: number | null;
  readonly inTaskFolder: boolean | null;
}

export interface ReducedWorktreeFacts extends RefWorktree {
  /** Null when not read: a row of recent or unknown idle time is kept whatever git says. */
  readonly git: ReducedGitFacts | null;
}

export interface ReducedJanitorTarget {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly projectName: string;
  readonly canRemove: boolean;
}

const GIT_REASONS: ReadonlySet<WorktreeKeepReason> = new Set([
  "status-unknown",
  "push-state-unknown",
  "task-folder",
]);

/** A row read without `vcs.listWorktrees`. Idle time comes from attached threads only. */
export function toReducedJanitorRow(
  target: ReducedJanitorTarget,
  facts: ReducedWorktreeFacts,
  check: JanitorCheck,
): JanitorRow {
  const { git } = facts;
  const worktree: VcsListedWorktree = {
    path: facts.path,
    isMain: false,
    branch: facts.branch,
    headCommit: null,
    lastModifiedAt: null,
    dirty: git?.dirty ?? null,
    aheadCount: git?.aheadCount ?? null,
    ...(git === null || git.inTaskFolder === null ? {} : { inTaskFolder: git.inTaskFolder }),
  };
  const idleDays = threadIdleDays(check.attachedThreads, check.nowMs);
  const reasons = worktreeKeepReasons(worktree, check, target.canRemove).filter(
    (reason) => git !== null || !GIT_REASONS.has(reason),
  );
  const keepReasons: ReadonlyArray<WorktreeKeepReason> =
    idleDays === null
      ? ["idle-unknown", ...reasons]
      : idleDays < WORKTREE_STALE_AFTER_DAYS
        ? [...reasons, "recently-used"]
        : reasons;
  return {
    key: janitorWorktreeKey(target.environmentId, facts.path),
    environmentId: target.environmentId,
    cwd: target.cwd,
    projectName: target.projectName,
    canRemove: target.canRemove,
    worktree,
    idleDays,
    reduced: { path: facts.path, branch: facts.branch, pushBases: facts.pushBases },
    attachedThreads: check.attachedThreads,
    keepReasons,
  };
}

export interface ReducedRecheckReads {
  /** False once the path is gone or is a main checkout; null when it could not be read. */
  readonly linked: () => Promise<boolean | null>;
  readonly git: () => Promise<ReducedGitFacts>;
  /** The attached threads and their state now; null when the server could not say which. */
  readonly threads: () => Promise<JanitorCheck | null>;
}

export type ReducedRecheck =
  | { readonly outcome: "gone" }
  | { readonly outcome: "unread"; readonly what: "worktree" | "threads" }
  | { readonly outcome: "checked"; readonly row: JanitorRow };

/**
 * Reads a reduced row again right before removal. Git is read first and the threads last, so a
 * thread that starts while git is read still keeps the worktree.
 */
export async function recheckReducedRow(
  target: ReducedJanitorTarget,
  ref: RefWorktree,
  reads: ReducedRecheckReads,
): Promise<ReducedRecheck> {
  const linked = await reads.linked();
  if (linked === null) return { outcome: "unread", what: "worktree" };
  if (!linked) return { outcome: "gone" };
  const git = await reads.git();
  const check = await reads.threads();
  if (check === null) return { outcome: "unread", what: "threads" };
  return { outcome: "checked", row: toReducedJanitorRow(target, { ...ref, git }, check) };
}

/** Runs `run` over `items` with at most `limit` calls in flight; results keep the input order. */
export async function mapWithLimit<T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<ReadonlyArray<R>> {
  const results: R[] = Array.from({ length: items.length });
  // One shared iterator: each worker takes the next item when it finishes its last.
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await run(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
