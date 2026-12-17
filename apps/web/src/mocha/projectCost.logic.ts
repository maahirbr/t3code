import type { ProjectFolderCost } from "@t3tools/shared/usageMerge";

export interface CostProject {
  readonly key: string;
  readonly title: string;
  readonly workspaceRoot: string;
}

/** A thread's worktree, so a folder inside it counts for the thread's project. */
export interface CostWorktree {
  readonly projectKey: string;
  readonly path: string;
}

export interface ProjectCostRow {
  readonly key: string;
  readonly label: string;
  readonly costUsd: number;
  readonly share: number;
}

export interface ProjectCostBreakdown {
  readonly rows: readonly ProjectCostRow[];
  /** Folders past the top rows, plus usage no transcript gave a folder for. */
  readonly other: { readonly costUsd: number; readonly share: number } | null;
}

const normalize = (path: string) => path.replaceAll("\\", "/").replace(/(?<=.)\/+$/, "");
const baseName = (path: string) => path.split("/").findLast(Boolean) ?? path;

/**
 * Splits a cost window by T3 project. A folder belongs to the project whose workspace root or
 * thread worktree holds it; a folder under a `worktrees` directory belongs to the project whose
 * root folder name it carries (T3 and Codex name worktrees that way). Other folders go under
 * their own name. Null when no folder is known, such as from a server that cannot split.
 */
export function deriveProjectCostBreakdown(input: {
  readonly folders: readonly ProjectFolderCost[];
  readonly projects: readonly CostProject[];
  readonly worktrees: readonly CostWorktree[];
  readonly limit?: number;
}): ProjectCostBreakdown | null {
  const total = input.folders.reduce((sum, folder) => sum + folder.costUsd, 0);
  if (total <= 0 || input.folders.every((folder) => folder.projectPath === null)) return null;

  const titles = new Map(input.projects.map((project) => [project.key, project.title]));
  const roots = [
    ...input.projects.map((project) => ({ path: project.workspaceRoot, key: project.key })),
    ...input.worktrees.map((worktree) => ({ path: worktree.path, key: worktree.projectKey })),
  ]
    .filter((root) => titles.has(root.key))
    .map((root) => ({ ...root, path: normalize(root.path) }))
    .toSorted((a, b) => b.path.length - a.path.length);
  // Null marks a folder name two projects share, which cannot name either.
  const byFolderName = new Map<string, string | null>();
  for (const project of input.projects) {
    const name = baseName(normalize(project.workspaceRoot)).toLowerCase();
    byFolderName.set(name, byFolderName.has(name) ? null : project.key);
  }

  const groupOf = (projectPath: string): { key: string; label: string } => {
    const folder = normalize(projectPath);
    const root = roots.find(
      ({ path }) => folder === path || folder.startsWith(path.endsWith("/") ? path : `${path}/`),
    );
    if (root !== undefined) return { key: root.key, label: titles.get(root.key)! };
    const segments = folder.split("/");
    const worktrees = segments.lastIndexOf("worktrees");
    if (worktrees !== -1) {
      for (const segment of segments.slice(worktrees + 1)) {
        const key = byFolderName.get(segment.toLowerCase());
        if (key != null) return { key, label: titles.get(key)! };
      }
    }
    const name = baseName(folder);
    return { key: `folder:${name}`, label: name };
  };

  const groups = new Map<string, ProjectCostRow>();
  let unattributed = 0;
  for (const { projectPath, costUsd } of input.folders) {
    if (projectPath === null) {
      unattributed += costUsd;
      continue;
    }
    const { key, label } = groupOf(projectPath);
    const sum = (groups.get(key)?.costUsd ?? 0) + costUsd;
    groups.set(key, { key, label, costUsd: sum, share: sum / total });
  }
  const ranked = [...groups.values()].toSorted(
    (a, b) => b.costUsd - a.costUsd || a.label.localeCompare(b.label),
  );
  const limit = input.limit ?? 5;
  const otherCost = unattributed + ranked.slice(limit).reduce((sum, row) => sum + row.costUsd, 0);
  return {
    rows: ranked.slice(0, limit),
    other: otherCost > 0 ? { costUsd: otherCost, share: otherCost / total } : null,
  };
}
