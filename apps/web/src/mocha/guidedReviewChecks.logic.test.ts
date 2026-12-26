import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  checkOutputSnippet,
  checkVerdict,
  deferredRunWork,
  readCheckCommand,
  reviewChecks,
  type ReviewCheck,
} from "./guidedReviewChecks.logic";

const runId = RunId.make("run-1");

const command = (id: string, input: string, extra: Partial<ReviewCheck["item"]> = {}) =>
  ({
    sourceItemId: id,
    item: { id, type: "command_execution", runId, status: "completed", input, ...extra },
  }) as OrchestrationV2ProjectedTurnItem;

const claude = {
  startedAt: DateTime.makeUnsafe("2026-12-23T00:00:00Z"),
  nativeItemRef: {
    driver: ProviderDriverKind.make("claudeAgent"),
    nativeId: "x",
    strength: "strong",
  },
} as const;

const itemOf = (extra: Partial<ReviewCheck["item"]>) =>
  command("item", "vp test", extra).item as ReviewCheck["item"];

describe("readCheckCommand", () => {
  it.each([
    ["vp test run src/a.test.ts", "vp test run src/a.test.ts", true],
    [
      "cd web && CI=1 pnpm --filter web run typecheck 2>&1",
      "CI=1 pnpm --filter web run typecheck 2>&1",
      true,
    ],
    ["npm run typecheck && npm test", "npm run typecheck, npm test", true],
    ["/repo/.venv/bin/python -m pytest -q", "/repo/.venv/bin/python -m pytest -q", true],
    ["zsh -lc 'cargo clippy'", "cargo clippy", true],
    ["node test/run.mjs", "node test/run.mjs", true],
    ["vp test 2>&1 | tail -5", "vp test 2>&1", false],
    ["(npx tsc --noEmit; echo $?) | tail", "npx tsc --noEmit", false],
    ["(cd web && npm test) | tail", "npm test", false],
    ["./build.sh || true", "./build.sh", false],
    ["npm test &", "npm test", false],
    ["cat > a.sh <<'E'\nnpm run lint\nE\nnpm test", "npm test", true],
    ["# don't skip\nmake clean test", "make clean test", true],
  ])("reads %j", (input, label, ownsExit) => {
    expect(readCheckCommand(input)).toMatchObject({ label, ownsExit });
  });

  it.each([
    "grep -rn 'npm test' docs",
    "cat src/a.test.ts",
    "test -f package.json",
    "npm install vitest",
    "git commit -m 'fix; npm test'",
    "cat > a.sh <<'E'\nnpm test\nE",
    "swift build --show-bin-path",
  ])("ignores %j", (input) => {
    expect(readCheckCommand(input)).toBeNull();
  });
});

it.each([
  ["cd web && vp test && echo ok", true],
  ["npm run typecheck && npm test", true],
  ["git status; cd web && vp test", true],
  ["vp test && git commit -m x", false],
  ["npm install && npm test", false],
])("tells whether a failure is the check's in %j", (input, ownsFailure) => {
  expect(readCheckCommand(input)).toMatchObject({ ownsExit: true, ownsFailure });
});

it.each([
  ['npx tsc --noEmit > a.log; echo "tsc exit $?"', true],
  ["vp test | tail; echo exit $?", false],
  ["vp test; git push; echo exit $?", false],
])("tells whether the script prints the check's exit status in %j", (input, echoesExit) => {
  expect(readCheckCommand(input)?.echoesExit).toBe(echoesExit);
});

describe("reviewChecks", () => {
  it("keeps this turn's checks that ran, and only the latest run of a repeated command", () => {
    const rows = [
      command("first", "vp test", { status: "failed" }),
      command("lint", "vp lint"),
      command("read", "ls"),
      command("other", "vp build", { runId: RunId.make("run-0") }),
      command("declined", "npm test", { toolNonExecutionKind: "declined" }),
      command("again", "vp test"),
    ];
    expect(reviewChecks(rows, runId).map((check) => check.row.sourceItemId)).toEqual([
      "lint",
      "again",
    ]);
  });

  it("finds the work the server left out of this turn", () => {
    const deferredWork = { cursor: "next", itemCount: 200, lastOrdinal: 300 };
    const rows = [
      command("here", "ls", { deferredWork }),
      command("other", "ls", { deferredWork, runId: RunId.make("run-0") }),
    ];
    expect(deferredRunWork(rows, runId)).toEqual([{ anchorId: "here", cursor: "next" }]);
  });
});

const verdictOf = (input: string, extra: Partial<ReviewCheck["item"]>) =>
  checkVerdict(itemOf({ ...claude, ...extra }), readCheckCommand(input)!);

describe("checkVerdict", () => {
  it.each([
    ["vp test", { exitCode: 0, outputOmitted: true, nativeItemRef: null }, "passed"],
    ["vp test", { exitCode: 1 }, "failed"],
    ["vp test", { status: "failed" }, "failed"],
    ["vp test", { status: "running" }, "running"],
    ["vp test", { status: "interrupted" }, "stopped"],
    ["vp test", { outputOmitted: true }, "unclear"],
    ["vp test", { output: "Command running in background with ID: b1." }, "unclear"],
    // Without an exit code, only Claude's completed status proves a pass.
    ["vp test", { output: "done" }, "passed"],
    ["vp test", { output: "done", nativeItemRef: null }, "unclear"],
    ["vp test", { output: "Tests  3 passed (3)", nativeItemRef: null }, "passed"],
    // A neighbour in the chain failed, not the check.
    ["vp test && git commit -m x", { status: "failed", output: "hook failed" }, "unclear"],
    ["vp test && git commit -m x", { exitCode: 1, output: "Tests  3 passed (3)" }, "passed"],
    ["npm install && npm test", { status: "failed", output: "npm error" }, "unclear"],
    ["vp test | grep FAIL", { status: "failed", output: "Exit code 1" }, "unclear"],
    ["vp test | tail; echo exit $?", { output: "exit 0" }, "unclear"],
    ["npx tsc; echo tsc exit $?", { output: "tsc exit 0" }, "passed"],
    ["npx tsc; echo tsc exit $?", { output: "tsc exit 2" }, "failed"],
  ] as const)("reads %j with %j as %s", (input, extra, verdict) => {
    expect(verdictOf(input, extra as Partial<ReviewCheck["item"]>)).toBe(verdict);
  });

  it.each([
    [" Test Files  1 failed | 4 passed (5)\n      Tests  2 failed | 1807 passed (1809)", "failed"],
    ["      Tests  45 passed (45)", "passed"],
    ["Tests:       1 skipped, 2 failed, 3 passed, 6 total", "failed"],
    ["=========== 3 failed, 12 passed in 1.20s ===========", "failed"],
    ["\u001b[1m12 passed\u001b[0m in 1.20s", "passed"],
    ["src/a.ts(3,1): error TS2322: Type mismatch", "failed"],
    ["Found 11 errors and 0 warnings in 168 files", "failed"],
    ["pass: Found no warnings, lint errors, or type errors in 7 files", "passed"],
    ["All checks passed!", "passed"],
    [" ✓ reports 3 errors when input is bad\n ✓ 2 failed logins lock the account", "unclear"],
    [" ✓ reports 3 errors when input is bad\n      Tests  1 passed (1)", "passed"],
    ["wrote 85 files", "unclear"],
  ])("reads the summary in %j beside other commands", (output, verdict) => {
    expect(verdictOf("git status; vp test | tail; git log", { output })).toBe(verdict);
    // One summary does not prove that every check passed.
    expect(verdictOf("vp lint | tail; vp test | tail", { output })).toBe(
      verdict === "passed" ? "unclear" : verdict,
    );
  });
});

it("shows the end of the output without colour codes", () => {
  const output = `${"line\n".repeat(20)}\n\u001b[32mTests  3 passed\u001b[0m\n`;
  const lines = checkOutputSnippet(itemOf({ output })).split("\n");
  expect(lines).toHaveLength(6);
  expect(lines.at(-1)).toBe("Tests  3 passed");
});
