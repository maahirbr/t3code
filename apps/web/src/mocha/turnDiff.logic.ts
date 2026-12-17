import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";

export const DIFF_PEEK_FILE_LIMIT = 4;

export interface TurnDiff {
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly additions: number;
    readonly deletions: number;
  }>;
  readonly fileCount: number;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * The newest finished turn's own file changes, or null when it changed none. `files` can be a
 * prefix of the turn's files; `filesTotal` then carries the true counts.
 */
export function latestTurnDiff(
  summaries: ReadonlyArray<Pick<ThreadCheckpointSummary, "files" | "filesTotal">>,
): TurnDiff | null {
  const latest = summaries.at(-1);
  if (latest === undefined) return null;
  const { files, filesTotal } = latest;
  const fileCount = filesTotal?.count ?? files.length;
  if (fileCount === 0) return null;
  let additions = 0;
  let deletions = 0;
  for (const file of files) {
    additions += file.additions;
    deletions += file.deletions;
  }
  return {
    files,
    fileCount,
    additions: filesTotal?.additions ?? additions,
    deletions: filesTotal?.deletions ?? deletions,
  };
}
