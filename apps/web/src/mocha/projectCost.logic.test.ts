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
      other: { costUsd: 2, share: 2 / 30 },
    });
  });
});
