import { describe, expect, it } from "vite-plus/test";

import { MAX_READ_RUNS, parseReadRuns, withReadFiles, type ReadRun } from "./guidedReviewReadStore";

const full = Array.from({ length: MAX_READ_RUNS }, (_, index) => ({
  key: `run-${index}`,
  files: ["a.ts"],
}));

describe("guided review read store", () => {
  it("keeps the most recently changed turns and drops the oldest past the cap", () => {
    const added = withReadFiles(full, "new", ["b.ts"]);
    expect(added).toHaveLength(MAX_READ_RUNS);
    expect(added[0]).toEqual({ key: "new", files: ["b.ts"] });
    expect(added.some((run) => run.key === `run-${MAX_READ_RUNS - 1}`)).toBe(false);

    const touched = withReadFiles(full, `run-${MAX_READ_RUNS - 1}`, ["a.ts", "b.ts"]);
    expect(touched).toHaveLength(MAX_READ_RUNS);
    expect(touched[0]?.files).toEqual(["a.ts", "b.ts"]);
  });

  it("forgets a turn once none of its files are read", () => {
    const runs: ReadonlyArray<ReadRun> = [{ key: "one", files: ["a.ts"] }];
    expect(withReadFiles(runs, "one", [])).toEqual([]);
  });

  it("survives damaged storage", () => {
    expect(parseReadRuns("{oops")).toEqual([]);
    expect(parseReadRuns('[null,{"key":"a","files":[1]},{"key":"b","files":["x"]}]')).toEqual([
      { key: "b", files: ["x"] },
    ]);
  });
});
