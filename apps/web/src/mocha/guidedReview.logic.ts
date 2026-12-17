import type { FileDiffMetadata } from "@pierre/diffs";
import { reviewTurnDiffText } from "@t3tools/client-runtime/state/thread-repositories";
import {
  CHECKPOINT_DIFF_TRUNCATED_MARKER,
  type OrchestrationGetTurnDiffResult,
} from "@t3tools/contracts";

import {
  buildFileDiffIdentityKey,
  getDiffLineStat,
  getRenderablePatch,
  resolveFileDiffPath,
} from "../lib/diffRendering";

export interface GuidedReviewFile {
  /** Unique per patch entry; `path` repeats when a file changes type. */
  readonly id: string;
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly fileDiff: FileDiffMetadata;
}

/**
 * `agent` sections come from the agent's review block, `folder` and `root` from the default
 * grouping, and `other` holds the files no agent section claimed. The view names `root` and
 * `other`; their `title` is empty.
 */
export interface GuidedReviewSection {
  readonly key: string;
  readonly kind: "agent" | "folder" | "root" | "other";
  readonly title: string;
  readonly summary: string;
  readonly files: ReadonlyArray<GuidedReviewFile>;
  readonly additions: number;
  readonly deletions: number;
}

export type GuidedReview =
  | {
      readonly kind: "sections";
      readonly sections: ReadonlyArray<GuidedReviewSection>;
      readonly fromAgent: boolean;
      readonly incomplete: boolean;
    }
  | { readonly kind: "raw"; readonly text: string; readonly incomplete: boolean }
  | { readonly kind: "empty"; readonly incomplete: boolean };

export interface ReviewBlockSection {
  readonly title: string;
  readonly summary: string;
  readonly paths: ReadonlyArray<string>;
}

const FENCE_OPEN = /^ {0,3}```review[ \t]*$/;
const FENCE_CLOSE = /^ {0,3}```[ \t]*$/;
const BLANK_LINE = /\r?\n[ \t]*(?:\r?\n)+/;
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;

function cleanPath(line: string): string {
  return line
    .replace(LIST_MARKER, "")
    .replace(/^`(.*)`$/, "$1")
    .replace(/^\.\//, "");
}

/**
 * The last ```review block of the agent's message: sections split by blank lines, each a title
 * line, a one-line summary, then paths. Null when there is none or it is malformed.
 */
export function parseReviewBlock(message: string | null): ReadonlyArray<ReviewBlockSection> | null {
  if (message === null) return null;
  // One pass over the lines: a regex with a lazy body is quadratic on many unclosed fences.
  let body: string | undefined;
  let open: string[] | null = null;
  for (const line of message.split(/\r?\n/)) {
    if (open === null) {
      if (FENCE_OPEN.test(line)) open = [];
    } else if (FENCE_CLOSE.test(line)) {
      body = open.join("\n");
      open = null;
    } else {
      open.push(line);
    }
  }
  if (body === undefined) return null;
  const sections: ReviewBlockSection[] = [];
  for (const chunk of body.split(BLANK_LINE)) {
    const lines = chunk
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (lines.length === 0) continue;
    const [title, summary, ...paths] = lines;
    if (title === undefined || summary === undefined || paths.length === 0) return null;
    sections.push({
      title: title.replace(/^#+\s*/, ""),
      summary,
      paths: paths.map(cleanPath),
    });
  }
  return sections.length === 0 ? null : sections;
}

function section(
  key: string,
  kind: GuidedReviewSection["kind"],
  title: string,
  summary: string,
  files: ReadonlyArray<GuidedReviewFile>,
): GuidedReviewSection {
  let additions = 0;
  let deletions = 0;
  for (const file of files) {
    additions += file.additions;
    deletions += file.deletions;
  }
  return { key, kind, title, summary, files, additions, deletions };
}

const byPath = (left: GuidedReviewFile, right: GuidedReviewFile) =>
  left.path < right.path ? -1 : left.path > right.path ? 1 : 0;

/** One section per top-level folder in path order, files at the top level first. */
export function groupByTopFolder(
  files: ReadonlyArray<GuidedReviewFile>,
): ReadonlyArray<GuidedReviewSection> {
  const groups = new Map<string, GuidedReviewFile[]>();
  for (const file of files.toSorted(byPath)) {
    const slash = file.path.indexOf("/");
    const folder = slash === -1 ? "" : file.path.slice(0, slash);
    const group = groups.get(folder);
    if (group === undefined) groups.set(folder, [file]);
    else group.push(file);
  }
  return [...groups.entries()]
    .toSorted(([left], [right]) => (left === "" ? -1 : right === "" ? 1 : left < right ? -1 : 1))
    .map(([folder, group]) =>
      folder === ""
        ? section("root", "root", "", "", group)
        : section(`folder:${folder}`, "folder", folder, "", group),
    );
}

/**
 * The agent's sections, kept to the files the patch holds; each file goes to the first section
 * that names it, and the rest to "Other files". Null when no section names a file in the patch.
 */
export function groupByReviewBlock(
  files: ReadonlyArray<GuidedReviewFile>,
  block: ReadonlyArray<ReviewBlockSection>,
): ReadonlyArray<GuidedReviewSection> | null {
  // A file that changes type is a delete and an add with the same path; both go together.
  const filesByPath = new Map<string, GuidedReviewFile[]>();
  for (const file of files) {
    const same = filesByPath.get(file.path);
    if (same === undefined) filesByPath.set(file.path, [file]);
    else same.push(file);
  }
  const claimed = new Set<string>();
  const sections = block.flatMap((entry, index) => {
    const own: GuidedReviewFile[] = [];
    for (const path of entry.paths) {
      const same = filesByPath.get(path);
      if (same === undefined || claimed.has(path)) continue;
      claimed.add(path);
      own.push(...same);
    }
    return own.length === 0
      ? []
      : [section(`agent:${index}`, "agent", entry.title, entry.summary, own)];
  });
  if (sections.length === 0) return null;
  const rest = files.filter((file) => !claimed.has(file.path)).toSorted(byPath);
  return rest.length === 0 ? sections : [...sections, section("other", "other", "", "", rest)];
}

/** The turn's patch split into review sections. The patch, not the checkpoint summary, lists the files. */
export function buildGuidedReview(
  diff: Pick<OrchestrationGetTurnDiffResult, "diff" | "repositories">,
  agentMessage: string | null,
): GuidedReview {
  const text = reviewTurnDiffText(diff);
  const incomplete = text.endsWith(CHECKPOINT_DIFF_TRUNCATED_MARKER);
  const patch = incomplete ? text.slice(0, -CHECKPOINT_DIFF_TRUNCATED_MARKER.length) : text;
  const parsed = getRenderablePatch(patch, "mocha-guided-review");
  if (parsed === null) return { kind: "empty", incomplete };
  if (parsed.kind === "raw") return { kind: "raw", text: parsed.text, incomplete };
  const files = parsed.files.map((fileDiff) => ({
    id: buildFileDiffIdentityKey(fileDiff),
    path: resolveFileDiffPath(fileDiff),
    ...getDiffLineStat([fileDiff]),
    fileDiff,
  }));
  const block = parseReviewBlock(agentMessage);
  const fromBlock = block === null ? null : groupByReviewBlock(files, block);
  return {
    kind: "sections",
    sections: fromBlock ?? groupByTopFolder(files),
    fromAgent: fromBlock !== null,
    incomplete,
  };
}
