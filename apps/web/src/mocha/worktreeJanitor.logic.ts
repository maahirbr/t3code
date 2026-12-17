import {
  threadFollowsConnection,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, VcsListedWorktree } from "@t3tools/contracts";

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
  | "no-permission";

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

export interface JanitorRow extends StaleWorktree {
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
    attachedThreads: check.attachedThreads,
    keepReasons: idleDays >= WORKTREE_STALE_AFTER_DAYS ? reasons : [...reasons, "recently-used"],
  };
}

/** A scanned row worth showing: idle a week or more, threads included. */
export function isStaleJanitorRow(row: JanitorRow): boolean {
  return row.idleDays >= WORKTREE_STALE_AFTER_DAYS;
}

/** Removable rows first, then kept ones; each group oldest first. */
export function sortJanitorRows(rows: ReadonlyArray<JanitorRow>): ReadonlyArray<JanitorRow> {
  return rows.toSorted(
    (left, right) =>
      Number(left.keepReasons.length > 0) - Number(right.keepReasons.length > 0) ||
      right.idleDays - left.idleDays,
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
  return fresh === undefined ? null : toJanitorRow({ ...row, worktree: fresh }, check);
}
