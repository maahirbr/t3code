import type { EnvironmentId, VcsListedWorktree } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  collectStaleWorktrees,
  defaultSelectedKeys,
  isMissingRpcMethod,
  isStaleJanitorRow,
  janitorAttachedThread,
  mapWithLimit,
  recheckJanitorRow,
  reducedWorktreeStatus,
  sortJanitorRows,
  threadIdleDays,
  toJanitorRow,
  toReducedJanitorRow,
  worktreeKeepReasons,
  worktreesFromRefs,
  type JanitorAttachedThread,
  type JanitorCheck,
  type JanitorListing,
  type ReducedWorktreeFacts,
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

describe("reduced mode", () => {
  const target = { environmentId: ENV, cwd: "/repo", projectName: "repo", canRemove: true };
  const facts = (overrides: Partial<ReducedWorktreeFacts> = {}): ReducedWorktreeFacts => ({
    path: "/repo/.worktrees/old",
    branch: "feature/old",
    status: { dirty: false, hasUpstream: true, aheadCount: 0 },
    inTaskFolder: false,
    ...overrides,
  });
  const reasonsFor = (overrides: Partial<ReducedWorktreeFacts>, threads = [thread()]) =>
    toReducedJanitorRow(target, facts(overrides), check({ attachedThreads: threads })).keepReasons;

  it("detects only the defect for the missing method", () => {
    expect(
      isMissingRpcMethod(new Error("Unknown request tag: vcs.listWorktrees"), "vcs.listWorktrees"),
    ).toBe(true);
    expect(isMissingRpcMethod("Unknown request tag: vcs.listWorktrees", "vcs.listWorktrees")).toBe(
      true,
    );
    expect(
      isMissingRpcMethod(new Error("Unknown request tag: vcs.listRefs"), "vcs.listWorktrees"),
    ).toBe(false);
    expect(isMissingRpcMethod(new Error("git worktree list failed"), "vcs.listWorktrees")).toBe(
      false,
    );
    expect(isMissingRpcMethod(null, "vcs.listWorktrees")).toBe(false);
  });

  it("lists other checkouts of local branches once, never the folder's own or a remote", () => {
    expect(
      worktreesFromRefs([
        { name: "main", current: true, worktreePath: "/repo" },
        { name: "feature/a", current: false, worktreePath: "/wt/a" },
        { name: "feature/a-copy", current: false, worktreePath: "/wt/a" },
        { name: "feature/b", current: false, worktreePath: null },
        { name: "origin/c", isRemote: true, current: false, worktreePath: "/wt/c" },
      ]),
    ).toEqual([{ path: "/wt/a", branch: "feature/a" }]);
  });

  it("takes idle time from threads, unknown when none or any thread is unknown", () => {
    expect(threadIdleDays([], NOW)).toBeNull();
    expect(threadIdleDays([thread({ lastActivityAt: daysAgo(9) })], NOW)).toBe(9);
    expect(
      threadIdleDays(
        [thread({ lastActivityAt: daysAgo(9) }), thread({ lastActivityAt: daysAgo(12) })],
        NOW,
      ),
    ).toBe(9);
    expect(
      threadIdleDays(
        [thread({ lastActivityAt: daysAgo(30) }), thread({ lastActivityAt: null })],
        NOW,
      ),
    ).toBeNull();
  });

  it("reads a status answer, and nothing from an omitted or non-repository one", () => {
    expect(reducedWorktreeStatus({ omitted: true })).toBeNull();
    const status = {
      isRepo: true,
      hasPrimaryRemote: true,
      isDefaultRef: false,
      refName: "feature/old",
      hasWorkingTreeChanges: true,
      workingTree: { files: [], insertions: 0, deletions: 0 },
      hasUpstream: true,
      aheadCount: 2,
      behindCount: 0,
      pr: null,
    };
    expect(reducedWorktreeStatus(status)).toEqual({
      dirty: true,
      hasUpstream: true,
      aheadCount: 2,
    });
    expect(reducedWorktreeStatus({ ...status, isRepo: false })).toBeNull();
  });

  it("offers a clean, pushed worktree whose threads are idle a week", () => {
    const row = toReducedJanitorRow(target, facts(), check({ attachedThreads: [thread()] }));
    expect([row.idleDays, row.keepReasons, row.reduced]).toEqual([30, [], true]);
    expect(defaultSelectedKeys([row])).toEqual(new Set([row.key]));
  });

  it("keeps whatever is unknown", () => {
    expect(reasonsFor({ status: null })).toEqual(["status-unknown", "push-state-unknown"]);
    expect(reasonsFor({ status: { dirty: false, hasUpstream: false, aheadCount: 0 } })).toEqual([
      "push-state-unknown",
    ]);
    expect(reasonsFor({ inTaskFolder: null })).toEqual(["task-folder"]);
    expect(reasonsFor({}, [thread({ lastActivityAt: null })])).toEqual(["idle-unknown"]);
    expect(reasonsFor({}, [])).toEqual(["idle-unknown"]);
  });

  it("never preselects a worktree of unknown idle time, but still shows it", () => {
    const row = toReducedJanitorRow(target, facts({ status: null }), check());
    expect([row.idleDays, row.keepReasons, isStaleJanitorRow(row)]).toEqual([
      null,
      ["idle-unknown"],
      true,
    ]);
    expect(defaultSelectedKeys([row]).size).toBe(0);
  });

  it("keeps dirty, unpushed, task-folder and running worktrees", () => {
    expect(reasonsFor({ status: { dirty: true, hasUpstream: true, aheadCount: 1 } })).toEqual([
      "dirty",
      "unpushed",
    ]);
    expect(reasonsFor({ inTaskFolder: true })).toEqual(["task-folder"]);
    expect(reasonsFor({}, [thread({ running: true })])).toEqual(["running-thread"]);
    expect(reasonsFor({}, [thread({ lastActivityAt: daysAgo(2) })])).toEqual(["recently-used"]);
  });

  it("sorts unknown idle time after known among kept rows", () => {
    const known = toReducedJanitorRow(
      target,
      facts({ path: "/wt/known", status: null }),
      check({ attachedThreads: [thread()] }),
    );
    const unknown = toReducedJanitorRow(target, facts({ path: "/wt/unknown" }), check());
    expect(sortJanitorRows([unknown, known]).map((row) => row.worktree.path)).toEqual([
      "/wt/known",
      "/wt/unknown",
    ]);
  });

  it("runs at most the limit at once and keeps the input order", async () => {
    let inFlight = 0;
    let most = 0;
    const results = await mapWithLimit([1, 2, 3, 4, 5, 6, 7], 4, async (value) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      return value * 10;
    });
    expect([results, most]).toEqual([[10, 20, 30, 40, 50, 60, 70], 4]);
  });
});
