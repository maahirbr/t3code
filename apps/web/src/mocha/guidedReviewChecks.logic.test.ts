import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import { RunId } from "@t3tools/contracts";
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
  ["S=/tmp/x; cd web && vp test 2>&1 | grep -v css | tail -5; echo done", true],
  ["vp run check > a.log 2>&1; tail a.log", true],
  ["vp test | tail; git log", false],
  ["cat notes.md; vp test | tail", false],
])("tells whether only the check prints in %j", (input, ownsOutput) => {
  expect(readCheckCommand(input)?.ownsOutput).toBe(ownsOutput);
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

describe("checkVerdict", () => {
  it.each([
    ["exit code 0", { exitCode: 0, outputOmitted: true }, true, "passed"],
    ["exit code 1", { exitCode: 1 }, true, "failed"],
    ["a failed command", { status: "failed" }, true, "failed"],
    ["no exit code, output read", { output: "3 passed" }, true, "passed"],
    ["no exit code, output not loaded", { outputOmitted: true }, true, "unclear"],
    [
      "a background start",
      { output: "Command running in background with ID: b1." },
      true,
      "unclear",
    ],
    ["an exit status from a pipe", { exitCode: 0, output: "1 failed" }, false, "failed"],
    ["grep finding no failures", { status: "failed" }, false, "unclear"],
    ["a running command", { status: "running" }, true, "running"],
    ["an interrupted command", { status: "interrupted" }, true, "stopped"],
  ] as const)("reads %s", (_name, extra, ownsExit, verdict) => {
    expect(checkVerdict(itemOf(extra), { ownsExit, ownsOutput: true, single: true })).toBe(verdict);
  });

  it.each([
    ["      Tests  2 failed | 1807 passed (1809)", "failed"],
    ["      Tests  45 passed (45)", "passed"],
    ["\u001b[1m12 passed\u001b[0m in 1.20s", "passed"],
    ["1 of 85 FAILED", "failed"],
    ["src/a.ts(3,1): error TS2322: Type mismatch", "failed"],
    ["All checks passed!", "passed"],
    ["Found 0 errors", "passed"],
    ["wrote report\nexit 1", "failed"],
    ["tsc exit 0", "passed"],
    ["wrote 85 files", "unclear"],
    ["Exit code 1\nwrote 85 files", "unclear"],
  ])("reads the summary %j when a pipe hides the exit status", (output, verdict) => {
    const item = itemOf({ output });
    expect(checkVerdict(item, { ownsExit: false, ownsOutput: true, single: true })).toBe(verdict);
    // One summary does not prove that every chained check passed.
    expect(checkVerdict(item, { ownsExit: false, ownsOutput: true, single: false })).toBe(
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
