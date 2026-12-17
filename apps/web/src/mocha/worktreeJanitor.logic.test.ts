import type { EnvironmentId, VcsListedWorktree } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  collectStaleWorktrees,
  defaultSelectedKeys,
  isStaleJanitorRow,
  janitorAttachedThread,
  recheckJanitorRow,
  sortJanitorRows,
  toJanitorRow,
  worktreeKeepReasons,
  type JanitorAttachedThread,
  type JanitorCheck,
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
  inTaskFolder: false,
  ...overrides,
});

const thread = (overrides: Partial<JanitorAttachedThread> = {}): JanitorAttachedThread => ({
  id: "t1",
  title: "Build",
  running: false,
  lastActivityAt: daysAgo(30),
  ...overrides,
});

const check = (overrides: Partial<JanitorCheck> = {}): JanitorCheck => ({
  attachedThreads: [],
  projectRoots: ["/repo"],
  nowMs: NOW,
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
    [{}, [thread({ running: true })], true, ["running-thread"]],
    [{}, [thread()], true, []],
    [{ inTaskFolder: true }, [], true, ["task-folder"]],
    [{ inTaskFolder: false }, [], true, []],
    [{ inTaskFolder: undefined }, [], true, ["task-folder"]],
    [{ path: "/wt/app" }, [], true, ["project-root"]],
    [{ path: "/wt" }, [], true, ["project-root"]],
    [{ path: "/wt/app-old" }, [], true, []],
    [{}, [], false, ["no-permission"]],
  ] as const)("%j with threads %j, permission %s keeps for %j", (patch, threads, can, reasons) => {
    expect(
      worktreeKeepReasons(
        worktree(patch),
        { attachedThreads: threads, projectRoots: ["/repo", "/wt/app"] },
        can,
      ),
    ).toEqual(reasons);
  });
});

describe("janitorAttachedThread", () => {
  const shell = {
    title: "Build",
    runtime: null,
    pendingBackgroundTasks: [],
    latestUserMessageAt: daysAgo(9),
    latestRun: null,
  } satisfies Parameters<typeof janitorAttachedThread>[1];

  it("counts a thread parked on background tasks that hold its completion as running", () => {
    const parked = {
      ...shell,
      runtime: { status: "idle" },
      pendingBackgroundTasks: [{ kind: "command", awaited: true }],
    } as unknown as Parameters<typeof janitorAttachedThread>[1];
    expect(janitorAttachedThread("t1", parked).running).toBe(true);
    expect(janitorAttachedThread("t1", { ...shell, runtime: null }).running).toBe(false);
  });

  it("takes the newest of its last message and its last run", () => {
    expect(janitorAttachedThread("t1", shell).lastActivityAt).toBe(daysAgo(9));
    const ran = {
      ...shell,
      latestRun: { requestedAt: daysAgo(3), startedAt: daysAgo(3), completedAt: daysAgo(2) },
    } as unknown as Parameters<typeof janitorAttachedThread>[1];
    expect(janitorAttachedThread("t1", ran).lastActivityAt).toBe(daysAgo(2));
    expect(janitorAttachedThread("t1", null)).toEqual({
      id: "t1",
      title: "",
      running: false,
      lastActivityAt: null,
    });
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
    const rows = sortJanitorRows(stale.map((entry) => toJanitorRow(entry, check())));
    expect(rows.map((row) => row.worktree.path)).toEqual(["/wt/old", "/wt/dirty"]);
    expect([...defaultSelectedKeys(rows)]).toEqual([rows[0]!.key]);
  });

  it("counts a worktree idle only once its threads are idle a week too", () => {
    const [stale] = collectStaleWorktrees(
      [listing([worktree({ lastModifiedAt: daysAgo(20) })])],
      NOW,
    );
    const quiet = toJanitorRow(
      stale!,
      check({ attachedThreads: [thread({ lastActivityAt: daysAgo(8) })] }),
    );
    expect([quiet.idleDays, quiet.keepReasons, isStaleJanitorRow(quiet)]).toEqual([8, [], true]);
    const busy = toJanitorRow(
      stale!,
      check({ attachedThreads: [thread({ lastActivityAt: daysAgo(2) })] }),
    );
    expect([busy.idleDays, busy.keepReasons, isStaleJanitorRow(busy)]).toEqual([
      2,
      ["recently-used"],
      false,
    ]);
  });
});

describe("recheckJanitorRow", () => {
  const [stale] = collectStaleWorktrees([listing([worktree()])], NOW);
  const row = toJanitorRow(stale!, check());

  it("drops a worktree that is already gone", () => {
    expect(recheckJanitorRow(row, [], check())).toBeNull();
  });

  it("keeps a worktree that changed since the scan", () => {
    expect(recheckJanitorRow(row, [worktree({ aheadCount: 1 })], check())?.keepReasons).toEqual([
      "unpushed",
    ]);
    expect(
      recheckJanitorRow(row, [worktree({ lastModifiedAt: daysAgo(0) })], check())?.keepReasons,
    ).toEqual(["recently-used"]);
    expect(
      recheckJanitorRow(row, [worktree()], check({ attachedThreads: [thread({ running: true })] }))
        ?.keepReasons,
    ).toEqual(["running-thread"]);
    expect(
      recheckJanitorRow(
        row,
        [worktree()],
        check({ attachedThreads: [thread({ lastActivityAt: daysAgo(1) })] }),
      )?.keepReasons,
    ).toEqual(["recently-used"]);
  });

  it("still removes an untouched worktree", () => {
    expect(recheckJanitorRow(row, [worktree()], check())?.keepReasons).toEqual([]);
  });
});
