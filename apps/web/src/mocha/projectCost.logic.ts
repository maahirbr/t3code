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

type CostShare = { readonly costUsd: number; readonly share: number } | null;

export interface ProjectCostBreakdown {
  readonly rows: readonly ProjectCostRow[];
  /** Folders past the top rows. */
  readonly otherProjects: CostShare;
  /** Usage with no folder: from providers that record none, or from deleted transcripts. */
  readonly noFolder: CostShare;
}

const normalize = (path: string) => path.replaceAll("\\", "/").replace(/(?<=.)\/+$/, "");
const baseName = (path: string) => path.split("/").findLast(Boolean) ?? path;
const isHomeFolder = (path: string) =>
  /^(?:[a-z]:)?\/(?:users|home)\/[^/]+$/i.test(path) || path === "/root";
const isInside = (folder: string, root: string) =>
  folder === root || folder.startsWith(root.endsWith("/") ? root : `${root}/`);
const share = (costUsd: number, total: number): CostShare =>
  costUsd > 0 ? { costUsd, share: costUsd / total } : null;

/**
 * Splits a cost window by T3 project. Match order: thread worktree, then a `worktrees/<repo>/<name>`
 * path by project folder name or else `<repo>`, then the deepest project root. A home folder shows
 * as `~`, never a username. Null when no folder is known, as from a server that cannot split.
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
  const deepestFirst = (roots: readonly { path: string; key: string }[]) =>
    roots
      .filter((root) => titles.has(root.key))
      .map((root) => ({ ...root, path: normalize(root.path) }))
      .toSorted((a, b) => b.path.length - a.path.length);
  const threadWorktrees = deepestFirst(
    input.worktrees.map((worktree) => ({ path: worktree.path, key: worktree.projectKey })),
  );
  const projectRoots = deepestFirst(
    input.projects.map((project) => ({ path: project.workspaceRoot, key: project.key })),
  );
  // Null marks a folder name two projects share, which cannot name either.
  const byFolderName = new Map<string, string | null>();
  for (const project of input.projects) {
    const name = baseName(normalize(project.workspaceRoot)).toLowerCase();
    byFolderName.set(name, byFolderName.has(name) ? null : project.key);
  }
  const project = (key: string) => ({ key, label: titles.get(key)! });

  const worktreeGroup = (folder: string): { key: string; label: string } | null => {
    const segments = folder.split("/");
    const index = segments.lastIndexOf("worktrees");
    if (index === -1 || segments.length < index + 3) return null;
    for (const segment of segments.slice(index + 1)) {
      const key = byFolderName.get(segment.toLowerCase());
      if (key != null) return project(key);
    }
    // A repo's own worktrees folder, like Claude's `<repo>/.claude/worktrees`, stays with the repo.
    const worktreesFolder = segments.slice(0, index + 1).join("/");
    if (projectRoots.some(({ path }) => !isHomeFolder(path) && isInside(worktreesFolder, path))) {
      return null;
    }
    const repo = segments[index + 1]!;
    return { key: `folder:${repo}`, label: repo };
  };

  const groupOf = (projectPath: string): { key: string; label: string } => {
    const folder = normalize(projectPath);
    const worktree = threadWorktrees.find(({ path }) => isInside(folder, path));
    if (worktree !== undefined) return project(worktree.key);
    const named = worktreeGroup(folder);
    if (named !== null) return named;
    const root = projectRoots.find(({ path }) => isInside(folder, path));
    if (root !== undefined) return project(root.key);
    if (isHomeFolder(folder)) return { key: "folder:~", label: "~" };
    const name = baseName(folder);
    return { key: `folder:${name}`, label: name };
  };

  const groups = new Map<string, ProjectCostRow>();
  let noFolder = 0;
  for (const { projectPath, costUsd } of input.folders) {
    if (projectPath === null) {
      noFolder += costUsd;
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
  return {
    rows: ranked.slice(0, limit),
    otherProjects: share(
      ranked.slice(limit).reduce((sum, row) => sum + row.costUsd, 0),
      total,
    ),
    noFolder: share(noFolder, total),
  };
}
