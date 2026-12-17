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
  | "no-permission";

export interface JanitorAttachedThread {
  readonly id: string;
  readonly title: string;
  readonly running: boolean;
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

/** Whole days since the worktree's HEAD or index last changed; null when unknown. */
export function worktreeIdleDays(worktree: VcsListedWorktree, nowMs: number): number | null {
  if (worktree.lastModifiedAt === null) return null;
  const modifiedMs = Date.parse(worktree.lastModifiedAt);
  if (!Number.isFinite(modifiedMs)) return null;
  return Math.max(0, Math.floor((nowMs - modifiedMs) / DAY_MS));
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
  attachedThreads: ReadonlyArray<JanitorAttachedThread>,
  canRemove: boolean,
): ReadonlyArray<WorktreeKeepReason> {
  const reasons: WorktreeKeepReason[] = [];
  if (worktree.dirty === null) reasons.push("status-unknown");
  else if (worktree.dirty) reasons.push("dirty");
  if (worktree.aheadCount === null) reasons.push("push-state-unknown");
  else if (worktree.aheadCount > 0) reasons.push("unpushed");
  if (attachedThreads.some((thread) => thread.running)) reasons.push("running-thread");
  if (!canRemove) reasons.push("no-permission");
  return reasons;
}

export function toJanitorRow(
  stale: StaleWorktree,
  attachedThreads: ReadonlyArray<JanitorAttachedThread>,
): JanitorRow {
  return {
    ...stale,
    attachedThreads,
    keepReasons: worktreeKeepReasons(stale.worktree, attachedThreads, stale.canRemove),
  };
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
  attachedThreads: ReadonlyArray<JanitorAttachedThread>,
  nowMs: number,
): JanitorRow | null {
  const fresh = freshWorktrees.find((worktree) => worktree.path === row.worktree.path);
  if (fresh === undefined) return null;
  const rechecked = toJanitorRow({ ...row, worktree: fresh }, attachedThreads);
  const idleDays = worktreeIdleDays(fresh, nowMs);
  return idleDays !== null && idleDays >= WORKTREE_STALE_AFTER_DAYS
    ? { ...rechecked, idleDays }
    : { ...rechecked, keepReasons: [...rechecked.keepReasons, "recently-used"] };
}
