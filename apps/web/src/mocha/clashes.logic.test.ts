import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ReviewDiffFileStat } from "@t3tools/contracts/review";
import { describe, expect, it } from "vite-plus/test";

import {
  type Clash,
  type ClashFolder,
  type ClashThread,
  clashWarningPrompt,
  deriveClashFolders,
  detectSharedFolderOverlaps,
  dismissClash,
  DISMISSED_CLASHES_KEPT,
  findSharedFiles,
  type FolderChanges,
  formatLineRange,
  isClashDismissed,
  parseDiffHunkRanges,
  PATCH_READS_PER_SCAN,
  rangesOverlap,
  readFolderChanges,
  rebaseChanges,
  scanClashes,
} from "./clashes.logic";

const NOW = Date.parse("2026-12-23T12:00:00.000Z");
const BASE = "a".repeat(40);
const NEWER_BASE = "b".repeat(40);

function thread(id: string, overrides: Partial<ClashThread> = {}): ClashThread {
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    projectKey: "env:p",
    worktreePath: `/wt/${id}`,
    projectRoot: "/repo",
    status: "ready",
    muteLevel: null,
    asyncQuestion: false,
    runningChildren: 0,
    runCompletedAt: null,
    updatedAt: "2026-12-23T10:00:00.000Z",
    settledAt: null,
    snoozedUntil: null,
    ...overrides,
  };
}

const file = (path: string, overrides: Partial<ReviewDiffFileStat> = {}): ReviewDiffFileStat => ({
  path,
  previousPath: null,
  changeType: "change",
  additions: 1,
  deletions: 1,
  ...overrides,
});

const changes = (
  files: ReadonlyArray<ReviewDiffFileStat>,
  overrides: Partial<FolderChanges> = {},
): FolderChanges => ({ mergeBase: BASE, files, uncommittedCount: files.length, ...overrides });

/** One hunk that replaces a line, with three unchanged lines on each side. */
const replaceLine = (line: number, text: string, oldText = "old") =>
  [
    "diff --git a/f b/f",
    "--- a/f",
    "+++ b/f",
    `@@ -${line - 3},7 +${line - 3},7 @@ fn()`,
    " 1",
    " 2",
    " 3",
    `-${oldText}`,
    `+${text}`,
    " 5",
    " 6",
    " 7",
    "",
  ].join("\n");

/** Runs a scan over worktrees `a` and `b`; `patches` is keyed by folder, then by merge base. */
async function scan(options: {
  readonly a: FolderChanges | null;
  readonly b: FolderChanges | null;
  readonly patches?: Record<string, string>;
  readonly truncated?: boolean;
}) {
  const reads: string[] = [];
  let open = 0;
  let mostOpen = 0;
  const found = await scanClashes(deriveClashFolders([thread("a"), thread("b")], NOW), {
    folder: async (folder) => (folder.cwd === "/wt/a" ? options.a : options.b),
    patch: async (folder, stat, mergeBase) => {
      const key = `${folder.cwd.slice(-1)}@${mergeBase[0]}`;
      reads.push(`${key} ${stat.path}`);
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      await Promise.resolve();
      open -= 1;
      const diff = options.patches?.[key];
      return diff === undefined ? null : { diff, truncated: options.truncated ?? false };
    },
  });
  return { found, reads, mostOpen };
}

describe("deriveClashFolders", () => {
  it("asks for nothing while no two threads can meet", () => {
    expect(deriveClashFolders([], NOW)).toEqual([]);
    expect(deriveClashFolders([thread("a"), thread("b", { projectKey: "env:q" })], NOW)).toEqual(
      [],
    );
    // Two idle threads in one folder: neither writes.
    const root = { worktreePath: null };
    expect(deriveClashFolders([thread("a", root), thread("b", root)], NOW)).toEqual([]);
  });

  it("leaves out settled, snoozed, muted and unreachable threads", () => {
    const parked: Partial<ClashThread>[] = [
      { settledAt: "2026-12-23T09:00:00.000Z" },
      { snoozedUntil: "2026-12-24T09:00:00.000Z" },
      { muteLevel: "all" },
      { status: "offline" },
    ];
    for (const overrides of parked)
      expect(deriveClashFolders([thread("a"), thread("b", overrides)], NOW)).toEqual([]);
  });

  it("groups threads by folder, the one at work first", () => {
    const [folders] = deriveClashFolders(
      [
        thread("idle", { worktreePath: "/wt/x/", updatedAt: "2026-12-23T11:00:00.000Z" }),
        thread("busy", { worktreePath: "/wt/x", status: "working" }),
        thread("root", { worktreePath: null }),
      ],
      NOW,
    );
    expect(
      folders?.map(({ cwd, threadKeys, activeKeys }) => [cwd, threadKeys, activeKeys]),
    ).toEqual([
      ["/repo", ["env:root"], []],
      ["/wt/x", ["env:busy", "env:idle"], ["env:busy"]],
    ]);
  });
});

describe("parseDiffHunkRanges", () => {
  const ranges = (diff: string) =>
    parseDiffHunkRanges(diff).map((change) => [
      change.old.start,
      change.old.end,
      change.new.start,
      change.new.end,
    ]);

  it("gives the changed lines, without the unchanged ones around them", () => {
    expect(ranges(replaceLine(10, "new"))).toEqual([[9, 10, 9, 10]]);
  });

  it("splits one hunk at the unchanged lines between two edits", () => {
    expect(ranges("@@ -1,4 +1,5 @@\n-a\n+A\n b\n c\n+x\n d")).toEqual([
      [0, 1, 0, 1],
      [3, 3, 3, 4],
    ]);
  });

  it("reads new files, deleted files and headers without counts", () => {
    expect(ranges("@@ -0,0 +1,2 @@\n+a\n+b")).toEqual([[0, 0, 0, 2]]);
    expect(ranges("@@ -1,2 +0,0 @@\n-a\n-b")).toEqual([[0, 2, 0, 0]]);
    expect(ranges("@@ -5 +5 @@\n-a\n\\ No newline at end of file\n+b")).toEqual([[4, 5, 4, 5]]);
  });

  it("does not take changed lines for headers, and finds nothing in a binary file", () => {
    expect(ranges("@@ -1,2 +1,1 @@\n--- a/f\n-@@ -9,1 +9,1 @@\n+++ b/f")).toEqual([[0, 2, 0, 1]]);
    expect(ranges("Binary files a/x.png and b/x.png differ")).toEqual([]);
  });
});

describe("rangesOverlap", () => {
  it("counts ranges that touch, as Git does", () => {
    expect(rangesOverlap({ start: 0, end: 5 }, { start: 3, end: 8 })).toBe(true);
    expect(rangesOverlap({ start: 0, end: 5 }, { start: 5, end: 6 })).toBe(true);
    expect(rangesOverlap({ start: 4, end: 4 }, { start: 4, end: 4 })).toBe(true);
    expect(rangesOverlap({ start: 0, end: 5 }, { start: 6, end: 8 })).toBe(false);
  });
});

describe("rebaseChanges", () => {
  it("keeps a side's own edits and drops what only the other commit differs in", () => {
    const own = parseDiffHunkRanges("@@ -10 +10 @@\n-a\n+b");
    const fromOther = parseDiffHunkRanges("@@ -1,2 +0,0 @@\n-x\n-y\n@@ -12 +10 @@\n-a\n+b");
    expect(rebaseChanges(own, fromOther).map((change) => change.old)).toEqual([
      { start: 11, end: 12 },
    ]);
  });
});

describe("readFolderChanges", () => {
  it("prefers the branch comparison and counts the uncommitted files", () => {
    const source = { id: "x", title: "x", baseRef: null, headRef: null, diff: "", diffHash: "x" };
    const result = (sources: ReadonlyArray<object>) =>
      readFolderChanges({
        cwd: "/wt/a",
        sources: sources.map((entry) => ({ ...source, truncated: false, ...entry })),
      } as never);
    expect(
      result([
        { kind: "working-tree", files: [file("a")] },
        { kind: "branch-range", mergeBase: BASE, files: [file("a"), file("b")] },
      ]),
    ).toEqual({ mergeBase: BASE, files: [file("a"), file("b")], uncommittedCount: 1 });
    expect(result([])).toBeNull();
  });
});

describe("scanClashes", () => {
  it("reads no patch while the worktrees share no file, or hold it with equal content", async () => {
    const apart = await scan({ a: changes([file("a.ts")]), b: changes([file("b.ts")]) });
    const same = changes([file("a.ts", { fingerprint: "same" })]);
    const equal = await scan({ a: same, b: same });
    expect([apart.found, apart.reads, equal.found, equal.reads]).toEqual([[], [], [], []]);
  });

  it("tells a line clash from edits elsewhere in the same file", async () => {
    const both = { a: changes([file("a.ts")]), b: changes([file("a.ts")]) };
    const lines = await scan({
      ...both,
      patches: { "a@a": replaceLine(10, "one"), "b@a": replaceLine(10, "two") },
    });
    expect(lines.reads).toEqual(["a@a a.ts", "b@a a.ts"]);
    expect(lines.found).toMatchObject([
      {
        kind: "lines",
        threadKeys: ["env:a", "env:b"],
        files: [{ path: "a.ts", detail: { type: "lines", ranges: [{ start: 9, end: 10 }] } }],
      },
    ]);
    // The hunks share unchanged lines, the edits do not.
    const near = await scan({
      ...both,
      patches: { "a@a": replaceLine(10, "one"), "b@a": replaceLine(13, "two") },
    });
    expect(near.found).toMatchObject([
      { kind: "file", files: [{ detail: { type: "other-lines" } }] },
    ]);
  });

  it("is quiet when both made the same edit, as branches from one commit do", async () => {
    const { found } = await scan({
      a: changes([file("a.ts")]),
      b: changes([file("a.ts")]),
      patches: {
        "a@a": replaceLine(10, "same"),
        "b@a": `${replaceLine(10, "same")}${replaceLine(40, "more").split("\n").slice(3).join("\n")}`,
      },
    });
    expect(found).toEqual([]);
  });

  it("counts lines from one commit when the worktrees started from two", async () => {
    // Between the bases, two lines were added at the top: line 10 for `a` is line 12 for `b`.
    const added = ["@@ -1,2 +0,0 @@", "-x", "-y"].join("\n");
    const run = (lineOfB: number) =>
      scan({
        a: changes([file("a.ts")]),
        b: changes([file("a.ts")], { mergeBase: NEWER_BASE }),
        patches: {
          "a@a": "@@ -10 +10 @@\n-old\n+one",
          "a@b": `${added}\n@@ -12 +10 @@\n-old\n+one`,
          "b@b": `@@ -${lineOfB} +${lineOfB} @@\n-old\n+two`,
          "b@a": `@@ -0,0 +1,2 @@\n+x\n+y\n@@ -${lineOfB - 2} +${lineOfB} @@\n-old\n+two`,
        },
      });
    expect((await run(12)).found).toMatchObject([
      { kind: "lines", files: [{ detail: { ranges: [{ start: 11, end: 12 }] } }] },
    ]);
    expect((await run(10)).found).toMatchObject([{ kind: "file" }]);
  });

  it("finds a pure deletion that meets an edit made from another commit", async () => {
    const { found } = await scan({
      a: changes([file("a.ts")]),
      b: changes([file("a.ts")], { mergeBase: NEWER_BASE }),
      patches: {
        "a@a": "@@ -10,3 +9,0 @@\n-l\n-m\n-n",
        "a@b": "@@ -1,2 +0,0 @@\n-x\n-y\n@@ -12,3 +9,0 @@\n-l\n-m\n-n",
        "b@b": "@@ -13 +13 @@\n-m\n+M",
        "b@a": "@@ -0,0 +1,2 @@\n+x\n+y\n@@ -11 +13 @@\n-m\n+M",
      },
    });
    expect(found).toMatchObject([
      { kind: "lines", files: [{ detail: { ranges: [{ start: 12, end: 13 }] } }] },
    ]);
  });

  it("does not take unpushed commits that both sides hold for a clash", async () => {
    // One folder counts from the remote branch and holds a local commit, `old` to `local`. The
    // other started from that commit and edited the same line. Either can sort first.
    const ahead = "@@ -10 +10 @@\n-old\n+local";
    const ownEdit = "@@ -10 +10 @@\n-local\n+own";
    const fromRemote = "@@ -10 +10 @@\n-old\n+own";
    const remote = changes([file("a.ts")]);
    const local = changes([file("a.ts")], { mergeBase: NEWER_BASE });
    const aheadFirst = await scan({
      a: remote,
      b: local,
      patches: { "a@a": ahead, "a@b": "", "b@b": ownEdit, "b@a": fromRemote },
    });
    const aheadLast = await scan({
      a: local,
      b: remote,
      patches: { "a@b": ownEdit, "a@a": fromRemote, "b@a": ahead, "b@b": "" },
    });
    expect([aheadFirst.found, aheadLast.found]).toEqual([[], []]);
  });

  it("does not claim to know lines it could not compare", async () => {
    const both = { a: changes([file("a.ts")]), b: changes([file("a.ts")]) };
    const patches = { "a@a": replaceLine(10, "one"), "b@a": replaceLine(90, "two") };
    const headless = changes([file("a.ts")], { mergeBase: "HEAD" });
    for (const { found } of [
      await scan(both),
      await scan({ ...both, patches, truncated: true }),
      await scan({ a: headless, b: headless, patches }),
      await scan({ ...both, patches: { ...patches, "b@a": patches["b@a"].repeat(2) } }),
    ])
      expect(found).toMatchObject([
        { kind: "file", files: [{ detail: { type: "not-compared" } }] },
      ]);
  });

  it("pairs a renamed file with an edit under its old name", async () => {
    const { found } = await scan({
      a: changes([file("new.ts", { previousPath: "old.ts", changeType: "rename-changed" })]),
      b: changes([file("old.ts")]),
      patches: { "a@a": replaceLine(5, "one"), "b@a": replaceLine(5, "two") },
    });
    expect(found).toMatchObject([{ kind: "lines", files: [{ path: "old.ts" }] }]);
  });

  it("reads two patches at once and stops at the limit, but lists every file", async () => {
    const many = changes(Array.from({ length: 50 }, (_, index) => file(`${index}.ts`)));
    const { found, reads, mostOpen } = await scan({ a: many, b: many });
    expect(reads).toHaveLength(PATCH_READS_PER_SCAN);
    expect(mostOpen).toBe(2);
    expect(found[0]?.files).toHaveLength(50);
  });

  it("goes on when a folder cannot be read", async () => {
    expect((await scan({ a: null, b: changes([file("a.ts")]) })).found).toEqual([]);
  });
});

describe("findSharedFiles", () => {
  it("compares every two folders of a project once", () => {
    const [project = []] = deriveClashFolders([thread("a"), thread("b"), thread("c")], NOW);
    const all = new Map(project.map((folder) => [folder.key, changes([file("a.ts")])]));
    expect(findSharedFiles(project, all).map((pair) => [pair.a.cwd, pair.b.cwd])).toEqual([
      ["/wt/a", "/wt/b"],
      ["/wt/a", "/wt/c"],
      ["/wt/b", "/wt/c"],
    ]);
  });
});

describe("detectSharedFolderOverlaps", () => {
  const folders = (second: Partial<ClashThread>): ReadonlyArray<ClashFolder> =>
    deriveClashFolders(
      [
        thread("a", { worktreePath: null, status: "working" }),
        thread("b", { worktreePath: null, ...second }),
        thread("elsewhere"),
      ],
      NOW,
    ).flat();
  const detect = (second: Partial<ClashThread>, uncommittedCount: number) => {
    const found = folders(second);
    return detectSharedFolderOverlaps(
      found,
      new Map(found.map((folder) => [folder.key, changes([], { uncommittedCount })])),
    );
  };

  it("warns only while two threads have an open run and the folder has uncommitted files", () => {
    expect(detect({ status: "approval" }, 3)).toMatchObject([
      { kind: "folder", threadKeys: ["env:a", "env:b"], fileCount: 3 },
    ]);
    expect(detect({ status: "approval" }, 0)).toEqual([]);
    expect(detect({ status: "ready" }, 3)).toEqual([]);
    expect(detect({ status: "input", asyncQuestion: true }, 3)).toEqual([]);
  });
});

describe("dismissing", () => {
  const clash = (ranges: ReadonlyArray<{ start: number; end: number }>, path = "a.ts"): Clash => ({
    id: "a|b",
    kind: "lines",
    environmentId: "env" as EnvironmentId,
    threadKeys: ["env:a", "env:b"],
    files: [{ path, detail: { type: "lines", ranges } }],
    fileCount: 0,
  });
  const first = clash([
    { start: 1, end: 2 },
    { start: 8, end: 9 },
  ]);

  it("holds while the overlap is the same or smaller, and ends with a new one", () => {
    const dismissed = dismissClash({}, first);
    expect(isClashDismissed(first, dismissed)).toBe(true);
    expect(isClashDismissed(clash([{ start: 1, end: 2 }]), dismissed)).toBe(true);
    expect(isClashDismissed(clash([{ start: 20, end: 21 }]), dismissed)).toBe(false);
    expect(isClashDismissed(clash([{ start: 1, end: 2 }], "b.ts"), dismissed)).toBe(false);
  });

  it("holds while a dismissed range shrinks, not when it grows", () => {
    const dismissed = dismissClash({}, clash([{ start: 11, end: 18 }]));
    expect(isClashDismissed(clash([{ start: 11, end: 15 }]), dismissed)).toBe(true);
    expect(isClashDismissed(clash([{ start: 11, end: 19 }]), dismissed)).toBe(false);
    expect(isClashDismissed(clash([{ start: 11, end: 15 }], "b.ts"), dismissed)).toBe(false);
  });

  it("keeps other dismissals up to a limit, oldest out first", () => {
    const full = Object.fromEntries(
      Array.from({ length: DISMISSED_CLASHES_KEPT }, (_, index) => [`id-${index}`, ["x"]]),
    );
    const next = Object.keys(dismissClash(full, first));
    expect([next.length, next[0], next.at(-1)]).toEqual([DISMISSED_CLASHES_KEPT, "id-1", "a|b"]);
  });

  it("names threads, files and lines in the warning", () => {
    const text = clashWarningPrompt(first, [
      { title: "One", branch: "t3/one" },
      { title: "Two", branch: null },
    ]);
    expect(text).toContain('- "One" (branch t3/one)\n- "Two"');
    expect(text).toContain("- a.ts (around lines 2, 9)");
    expect(clashWarningPrompt(clash([{ start: 1, end: 2 }]), [])).toContain("(around line 2)");
  });

  it("writes lines from 1", () => {
    expect(formatLineRange({ start: 11, end: 18 })).toBe("12–18");
    expect(formatLineRange({ start: 0, end: 0 })).toBe("1");
  });
});
