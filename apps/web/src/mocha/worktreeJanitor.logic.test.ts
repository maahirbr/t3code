import type { EnvironmentId, VcsListedWorktree } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  collectStaleWorktrees,
  defaultSelectedKeys,
  recheckJanitorRow,
  sortJanitorRows,
  toJanitorRow,
  worktreeKeepReasons,
  type JanitorListing,
} from "./worktreeJanitor.logic";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const ENV = "env-local" as EnvironmentId;
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();

const worktree = (overrides: Partial<VcsListedWorktree> = {}): VcsListedWorktree => ({
  path: "/repo/.worktrees/old",
  isMain: false,
  branch: "feature/old",
  headCommit: "abc123",
  lastModifiedAt: daysAgo(10),
  dirty: false,
  aheadCount: 0,
  ...overrides,
});

const listing = (worktrees: ReadonlyArray<VcsListedWorktree>, cwd = "/repo"): JanitorListing => ({
  environmentId: ENV,
  cwd,
  projectName: "repo",
  canRemove: true,
  worktrees,
});

describe("collectStaleWorktrees", () => {
  it("keeps linked worktrees idle a week or more, oldest first, once per repository", () => {
    const stale = collectStaleWorktrees(
      [
        listing([
          worktree({ path: "/repo", isMain: true, lastModifiedAt: daysAgo(30) }),
          worktree({ path: "/wt/week", lastModifiedAt: daysAgo(7) }),
          worktree({ path: "/wt/fresh", lastModifiedAt: daysAgo(6.9) }),
          worktree({ path: "/wt/unknown", lastModifiedAt: null }),
          worktree({ path: "/wt/month", lastModifiedAt: daysAgo(31) }),
        ]),
        // A second project in the same repository lists the same worktrees.
        listing([worktree({ path: "/wt/month", lastModifiedAt: daysAgo(31) })], "/repo/app"),
      ],
      NOW,
    );
    expect(stale.map((entry) => [entry.worktree.path, entry.idleDays, entry.cwd])).toEqual([
      ["/wt/month", 31, "/repo"],
      ["/wt/week", 7, "/repo"],
    ]);
  });
});

describe("worktreeKeepReasons", () => {
  it.each([
    [{}, [], true, []],
    [{ dirty: true }, [], true, ["dirty"]],
    [{ dirty: null }, [], true, ["status-unknown"]],
    [{ aheadCount: 2 }, [], true, ["unpushed"]],
    [{ aheadCount: null }, [], true, ["push-state-unknown"]],
    [{}, [{ id: "t1", title: "Build", running: true }], true, ["running-thread"]],
    [{}, [{ id: "t1", title: "Build", running: false }], true, []],
    [{}, [], false, ["no-permission"]],
  ] as const)("%j with threads %j, permission %s keeps for %j", (patch, threads, can, reasons) => {
    expect(worktreeKeepReasons(worktree(patch), threads, can)).toEqual(reasons);
  });
});

describe("rows and selection", () => {
  it("selects only removable rows and lists them before kept ones", () => {
    const stale = collectStaleWorktrees(
      [
        listing([
          worktree({ path: "/wt/dirty", dirty: true, lastModifiedAt: daysAgo(40) }),
          worktree({ path: "/wt/old", lastModifiedAt: daysAgo(20) }),
        ]),
      ],
      NOW,
    );
    const rows = sortJanitorRows(stale.map((entry) => toJanitorRow(entry, [])));
    expect(rows.map((row) => row.worktree.path)).toEqual(["/wt/old", "/wt/dirty"]);
    expect([...defaultSelectedKeys(rows)]).toEqual([rows[0]!.key]);
  });
});

describe("recheckJanitorRow", () => {
  const [stale] = collectStaleWorktrees([listing([worktree()])], NOW);
  const row = toJanitorRow(stale!, []);

  it("drops a worktree that is already gone", () => {
    expect(recheckJanitorRow(row, [], [], NOW)).toBeNull();
  });

  it("keeps a worktree that changed since the scan", () => {
    expect(recheckJanitorRow(row, [worktree({ aheadCount: 1 })], [], NOW)?.keepReasons).toEqual([
      "unpushed",
    ]);
    expect(
      recheckJanitorRow(row, [worktree({ lastModifiedAt: daysAgo(0) })], [], NOW)?.keepReasons,
    ).toEqual(["recently-used"]);
    expect(
      recheckJanitorRow(row, [worktree()], [{ id: "t1", title: "Build", running: true }], NOW)
        ?.keepReasons,
    ).toEqual(["running-thread"]);
  });

  it("still removes an untouched worktree", () => {
    expect(recheckJanitorRow(row, [worktree()], [], NOW)?.keepReasons).toEqual([]);
  });
});
