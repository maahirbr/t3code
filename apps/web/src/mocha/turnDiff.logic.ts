import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { repositoryFilePath, turnChanges } from "@t3tools/client-runtime/state/thread-repositories";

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
 * The newest finished turn's own file changes, nested repositories included (their paths from the
 * thread's folder), or null when it changed none. `files` can be a prefix of the turn's files.
 */
export function latestTurnDiff(
  summaries: ReadonlyArray<Pick<ThreadCheckpointSummary, "files" | "filesTotal" | "repositories">>,
): TurnDiff | null {
  const latest = summaries.at(-1);
  if (latest === undefined) return null;
  const { rootFiles, repositories, totals } = turnChanges(latest);
  if (totals.count === 0) return null;
  const files = [
    ...rootFiles,
    ...repositories.flatMap((repository) =>
      repository.files.map((file) => ({
        ...file,
        path: repositoryFilePath(repository.relativePath ?? repository.name, file.path),
      })),
    ),
  ];
  return {
    files,
    fileCount: totals.count,
    additions: totals.additions,
    deletions: totals.deletions,
  };
}
