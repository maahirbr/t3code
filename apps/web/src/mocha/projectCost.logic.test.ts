import { describe, expect, it } from "vite-plus/test";

import { deriveProjectCostBreakdown } from "./projectCost.logic";

const projects = [
  { key: "env:t3", title: "T3 Code", workspaceRoot: "/Users/dev/Code/t3code" },
  { key: "env:site", title: "Site", workspaceRoot: "/Users/dev/Code/site/" },
];

describe("deriveProjectCostBreakdown", () => {
  it("is null when no bucket names a folder, as from an older server", () => {
    expect(
      deriveProjectCostBreakdown({
        folders: [{ projectPath: null, costUsd: 4 }],
        projects,
        worktrees: [],
      }),
    ).toBeNull();
  });

  it("joins worktrees and subfolders to their project, ranks by cost and folds the rest", () => {
    const breakdown = deriveProjectCostBreakdown({
      folders: [
        { projectPath: "/Users/dev/Code/t3code", costUsd: 10 },
        { projectPath: "/Users/dev/Code/t3code/apps/web", costUsd: 2 },
        // A T3 worktree whose thread is gone, and a Codex worktree: matched by folder name.
        { projectPath: "/Users/dev/.t3/worktrees/t3code/t3-1f3c1ace", costUsd: 5 },
        { projectPath: "/Users/dev/.codex/worktrees/a1b2/site", costUsd: 3 },
        // A custom worktree folder known only from its thread.
        { projectPath: "C:\\wt\\feature-x", costUsd: 4 },
        { projectPath: "/Users/dev/Code/site/.claude/worktrees/fix", costUsd: 1 },
        { projectPath: "/tmp/scratch-a", costUsd: 2 },
        { projectPath: "/var/scratch-a", costUsd: 1 },
        { projectPath: "/tmp/b", costUsd: 0.5 },
        { projectPath: "/tmp/c", costUsd: 0.25 },
        { projectPath: null, costUsd: 1.25 },
      ],
      projects,
      worktrees: [{ projectKey: "env:site", path: "C:/wt/feature-x" }],
      limit: 3,
    });

    expect(breakdown).toEqual({
      rows: [
        { key: "env:t3", label: "T3 Code", costUsd: 17, share: 17 / 30 },
        { key: "env:site", label: "Site", costUsd: 8, share: 8 / 30 },
        { key: "folder:scratch-a", label: "scratch-a", costUsd: 3, share: 3 / 30 },
      ],
      otherProjects: { costUsd: 0.75, share: 0.75 / 30 },
      noFolder: { costUsd: 1.25, share: 1.25 / 30 },
    });
  });

  it("keeps worktrees off a project at the home folder and groups unknown ones by repo", () => {
    const breakdown = deriveProjectCostBreakdown({
      folders: [
        { projectPath: "/Users/dev/.t3/worktrees/t3code/t3-a", costUsd: 4 },
        { projectPath: "/Users/dev/.t3/worktrees/scratch/t3-b", costUsd: 2 },
        { projectPath: "/Users/dev/.t3/worktrees/scratch/t3-c/apps", costUsd: 1 },
        { projectPath: "/Users/dev/.t3/worktrees/scratch/t3-d", costUsd: 0.5 },
        { projectPath: "/Users/dev/Code/site/.claude/worktrees/fix/src", costUsd: 1.5 },
        { projectPath: "/Users/dev/notes", costUsd: 1 },
        { projectPath: null, costUsd: 2 },
      ],
      projects: [...projects, { key: "env:home", title: "Home", workspaceRoot: "/Users/dev" }],
      worktrees: [{ projectKey: "env:site", path: "/Users/dev/.t3/worktrees/scratch/t3-d" }],
    });

    expect(breakdown).toEqual({
      rows: [
        { key: "env:t3", label: "T3 Code", costUsd: 4, share: 4 / 12 },
        { key: "folder:scratch", label: "scratch", costUsd: 3, share: 3 / 12 },
        { key: "env:site", label: "Site", costUsd: 2, share: 2 / 12 },
        { key: "env:home", label: "Home", costUsd: 1, share: 1 / 12 },
      ],
      otherProjects: null,
      noFolder: { costUsd: 2, share: 2 / 12 },
    });
  });

  it("labels a home folder ~, never by its username", () => {
    const breakdown = deriveProjectCostBreakdown({
      folders: [
        { projectPath: "/home/dev", costUsd: 1 },
        { projectPath: "C:\\Users\\dev\\", costUsd: 1 },
      ],
      projects,
      worktrees: [],
    });

    expect(breakdown?.rows).toEqual([{ key: "folder:~", label: "~", costUsd: 2, share: 1 }]);
  });
});
