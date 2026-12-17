import { describe, expect, it } from "vite-plus/test";

import { latestTurnDiff } from "./turnDiff.logic";

const file = (path: string, additions: number, deletions: number) => ({
  path,
  kind: "modified",
  additions,
  deletions,
});

describe("latestTurnDiff", () => {
  it("reads only the newest turn", () => {
    expect(
      latestTurnDiff([
        { files: [file("old.ts", 9, 9)] },
        { files: [file("a.ts", 3, 1), file("b.ts", 2, 0)] },
      ]),
    ).toEqual({
      files: [
        { path: "a.ts", kind: "modified", additions: 3, deletions: 1 },
        { path: "b.ts", kind: "modified", additions: 2, deletions: 0 },
      ],
      fileCount: 2,
      additions: 5,
      deletions: 1,
    });
  });

  it("prefers the server's totals when files is a prefix", () => {
    const diff = latestTurnDiff([
      { files: [file("a.ts", 1, 1)], filesTotal: { count: 40, additions: 900, deletions: 12 } },
    ]);
    expect(diff).toMatchObject({ fileCount: 40, additions: 900, deletions: 12 });
  });

  it("is null when the turn changed nothing or no turn finished", () => {
    expect(latestTurnDiff([])).toBeNull();
    expect(latestTurnDiff([{ files: [file("a.ts", 1, 0)] }, { files: [] }])).toBeNull();
  });
});
