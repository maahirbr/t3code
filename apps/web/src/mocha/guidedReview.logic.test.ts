import { CHECKPOINT_DIFF_TRUNCATED_MARKER } from "@t3tools/contracts/checkpointDiff";
import { describe, expect, it } from "vite-plus/test";

import { buildGuidedReview } from "./guidedReview.logic";
import { parseReviewBlock } from "./reviewBlock.logic";

const filePatch = (path: string, added: number) =>
  [
    `diff --git a/${path} b/${path}`,
    "--- a/" + path,
    "+++ b/" + path,
    `@@ -1,1 +1,${added + 1} @@`,
    " keep",
    ...Array.from({ length: added }, (_, index) => `+line ${index}`),
    "",
  ].join("\n");

const patch = (...paths: string[]) =>
  paths.map((path, index) => filePatch(path, index + 1)).join("");

const outline = (review: ReturnType<typeof buildGuidedReview>) =>
  review.kind === "sections"
    ? review.sections.map((entry) => [entry.kind, entry.title, entry.files.map((f) => f.path)])
    : review.kind;

describe("buildGuidedReview", () => {
  it("groups by top-level folder in path order, top-level files first", () => {
    const review = buildGuidedReview(
      { diff: patch("web/b.ts", "server/a.ts", "README.md", "web/a.ts") },
      null,
    );
    expect(outline(review)).toEqual([
      ["root", "", ["README.md"]],
      ["folder", "server", ["server/a.ts"]],
      ["folder", "web", ["web/a.ts", "web/b.ts"]],
    ]);
    expect(review.kind === "sections" && review.sections[2]?.additions).toBe(5);
  });

  it("uses the agent's review block and puts unclaimed files under Other files", () => {
    const message = [
      "Done.",
      "```review",
      "Contract",
      "Adds the field.",
      "- `server/a.ts`",
      "missing/gone.ts",
      "",
      "UI",
      "Shows it.",
      "./web/a.ts",
      "server/a.ts",
      "```",
    ].join("\n");
    const review = buildGuidedReview(
      { diff: patch("server/a.ts", "web/a.ts", "web/b.ts") },
      message,
    );
    expect(outline(review)).toEqual([
      ["agent", "Contract", ["server/a.ts"]],
      ["agent", "UI", ["web/a.ts"]],
      ["other", "", ["web/b.ts"]],
    ]);
    expect(review.kind === "sections" && review.sections[0]?.summary).toBe("Adds the field.");
    expect(review.kind === "sections" && review.fromAgent).toBe(true);
  });

  it("falls back to folders when the block is malformed or names no patch file", () => {
    const diff = { diff: patch("web/a.ts") };
    const malformed = "```review\nTitle only\n\nUI\nShows it.\nweb/a.ts\n```";
    const unmatched = "```review\nUI\nShows it.\nelsewhere.ts\n```";
    for (const message of [malformed, unmatched]) {
      const review = buildGuidedReview(diff, message);
      expect(outline(review)).toEqual([["folder", "web", ["web/a.ts"]]]);
      expect(review.kind === "sections" && review.fromAgent).toBe(false);
    }
  });

  it("marks a truncated patch incomplete and still lists its files", () => {
    const review = buildGuidedReview(
      { diff: `${patch("web/a.ts")}${CHECKPOINT_DIFF_TRUNCATED_MARKER}` },
      null,
    );
    expect(review.incomplete).toBe(true);
    expect(outline(review)).toEqual([["folder", "web", ["web/a.ts"]]]);
  });

  it("names repository files from the thread's folder", () => {
    const review = buildGuidedReview(
      {
        diff: "",
        repositories: [
          { name: "lib", repositoryPath: "/p/lib", relativePath: "lib", diff: patch("src/x.ts") },
        ],
      },
      null,
    );
    expect(outline(review)).toEqual([["folder", "lib", ["lib/src/x.ts"]]]);
  });

  it("keeps both entries of a file that becomes a symlink, under distinct ids", () => {
    const typeChange = [
      "diff --git a/web/link b/web/link",
      "deleted file mode 100644",
      "--- a/web/link",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-text",
      "diff --git a/web/link b/web/link",
      "new file mode 120000",
      "--- /dev/null",
      "+++ b/web/link",
      "@@ -0,0 +1 @@",
      "+target",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    const message = "```review\nLink\nPoints it at the target.\nweb/link\n```";
    for (const review of [
      buildGuidedReview({ diff: typeChange }, null),
      buildGuidedReview({ diff: typeChange }, message),
    ]) {
      if (review.kind !== "sections") throw new Error(`expected sections, got ${review.kind}`);
      const files = review.sections.flatMap((entry) => entry.files);
      expect(files.map((file) => file.path)).toEqual(["web/link", "web/link"]);
      expect(new Set(files.map((file) => file.id)).size).toBe(2);
    }
  });

  it("is empty for an empty patch", () => {
    expect(buildGuidedReview({ diff: "" }, null)).toEqual({ kind: "empty", incomplete: false });
  });
});

describe("parseReviewBlock", () => {
  it("reads the last block and ignores an unclosed one", () => {
    expect(
      parseReviewBlock("```review\nA\nfirst\na.ts\n```\n```review\nB\nsecond\nb.ts\n```"),
    ).toEqual([{ title: "B", summary: "second", paths: ["b.ts"] }]);
    expect(parseReviewBlock("```review\nA\nfirst\na.ts\n")).toBeNull();
    expect(parseReviewBlock(null)).toBeNull();
  });

  // No timing assertion (the lint bans them): at this size a quadratic scan runs past the
  // project's test timeout, while one pass takes milliseconds.
  it("reads 1.28 MB of unclosed fences in one pass", () => {
    const message = "```review\n".repeat(128_000);
    expect(parseReviewBlock(message)).toBeNull();
  });
});
