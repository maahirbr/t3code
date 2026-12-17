import {
  threadFollowsConnection,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  VcsListedWorktree,
  VcsRef,
  VcsRefreshStatusResponse,
} from "@t3tools/contracts";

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
  /** Read without `vcs.listWorktrees`, from refs, status and threads. */
  readonly reduced: boolean;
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
export function worktreeIdleDays(worktree: VcsListedWorktree, nowMs: number): number | null {
  return daysSince(worktree.lastModifiedAt, nowMs);
}

/** Git's idle days, cut short by the newest activity of a thread attached to the worktree. */
export function janitorIdleDays(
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
    reduced: false,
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

/** How many worktree status reads run at once on a server without `vcs.listWorktrees`. */
export const REDUCED_STATUS_CONCURRENCY = 4;

/** The defect a server sends for an RPC method it does not have, as `squashAtomCommandFailure` gives it. */
export function isMissingRpcMethod(failure: unknown, method: string): boolean {
  const text = failure instanceof Error ? failure.message : failure;
  return text === `Unknown request tag: ${method}`;
}

export interface RefWorktree {
  readonly path: string;
  readonly branch: string;
}

/**
 * Linked worktrees as `vcs.listRefs` names them: local branches checked out somewhere other than
 * the listed folder's own checkout. A worktree on a detached HEAD has no branch, so it is missing.
 */
export function worktreesFromRefs(
  refs: ReadonlyArray<Pick<VcsRef, "name" | "isRemote" | "current" | "worktreePath">>,
): ReadonlyArray<RefWorktree> {
  const byPath = new Map<string, RefWorktree>();
  for (const ref of refs) {
    if (ref.isRemote === true || ref.current || ref.worktreePath === null) continue;
    if (!byPath.has(ref.worktreePath)) {
      byPath.set(ref.worktreePath, { path: ref.worktreePath, branch: ref.name });
    }
  }
  return [...byPath.values()];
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

export interface ReducedWorktreeStatus {
  readonly dirty: boolean;
  readonly hasUpstream: boolean;
  /** Commits ahead of the upstream branch. */
  readonly aheadCount: number;
}

/** A `vcs.refreshStatus` answer for a worktree; null when it says nothing usable. */
export function reducedWorktreeStatus(
  response: VcsRefreshStatusResponse,
): ReducedWorktreeStatus | null {
  if ("omitted" in response || !response.isRepo) return null;
  return {
    dirty: response.hasWorkingTreeChanges,
    hasUpstream: response.hasUpstream,
    aheadCount: response.aheadCount,
  };
}

/** What a server without `vcs.listWorktrees` says about one worktree. Null is unknown or unread. */
export interface ReducedWorktreeFacts extends RefWorktree {
  readonly status: ReducedWorktreeStatus | null;
  readonly inTaskFolder: boolean | null;
}

export interface ReducedJanitorTarget {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly projectName: string;
  readonly canRemove: boolean;
}

const STATUS_REASONS: ReadonlySet<WorktreeKeepReason> = new Set([
  "status-unknown",
  "push-state-unknown",
]);

/**
 * A row read without `vcs.listWorktrees`. Idle time comes from attached threads only. A branch
 * with no upstream counts as unpushed-unknown. A row of unknown idle time is kept, and its status
 * is not read, so missing status is not listed as a reason there.
 */
export function toReducedJanitorRow(
  target: ReducedJanitorTarget,
  facts: ReducedWorktreeFacts,
  check: JanitorCheck,
): JanitorRow {
  const { status } = facts;
  const worktree: VcsListedWorktree = {
    path: facts.path,
    isMain: false,
    branch: facts.branch,
    headCommit: null,
    lastModifiedAt: null,
    dirty: status === null ? null : status.dirty,
    aheadCount: status === null || !status.hasUpstream ? null : status.aheadCount,
    ...(facts.inTaskFolder === null ? {} : { inTaskFolder: facts.inTaskFolder }),
  };
  const idleDays = threadIdleDays(check.attachedThreads, check.nowMs);
  const reasons = worktreeKeepReasons(worktree, check, target.canRemove);
  const keepReasons: ReadonlyArray<WorktreeKeepReason> =
    idleDays === null
      ? [
          "idle-unknown",
          ...reasons.filter((reason) => status !== null || !STATUS_REASONS.has(reason)),
        ]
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
    reduced: true,
    attachedThreads: check.attachedThreads,
    keepReasons,
  };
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
