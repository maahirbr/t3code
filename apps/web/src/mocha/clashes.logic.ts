import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ReviewDiffFileStat,
  ReviewDiffPreviewResult,
  ReviewDiffPreviewSource,
} from "@t3tools/contracts/review";
import * as Schema from "effect/Schema";

import { parseIsoMs } from "./localTime.logic";
import { isParked, isRunning, type MochaHomeThread } from "./mochaHome.logic";
import { mapWithLimit } from "./worktreeJanitor.logic";

const FOLDER_READS_AT_ONCE = 3;
/** Half of the four permits that the Review panel reads its patches with too. */
const PATCH_READS_AT_ONCE = 2;
/** Shared files past this are still listed, without a line comparison. */
export const PATCH_READS_PER_SCAN = 60;

export type ClashThread = Pick<
  MochaHomeThread,
  | "key"
  | "environmentId"
  | "projectKey"
  | "worktreePath"
  | "projectRoot"
  | "status"
  | "muteLevel"
  | "asyncQuestion"
  | "runningChildren"
  | "runCompletedAt"
  | "updatedAt"
  | "settledAt"
  | "snoozedUntil"
>;

/** One folder agents work in: a worktree, or the project's own folder. */
export interface ClashFolder {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectKey: string;
  readonly cwd: string;
  /** Every open thread in the folder, the one at work or touched last first. */
  readonly threadKeys: ReadonlyArray<string>;
  /** Those with an open run, which can write to the folder now. */
  readonly activeKeys: ReadonlyArray<string>;
  /** Changes when a run in the folder starts or ends, so its last read is out of date. */
  readonly stamp: string;
}

/** What a folder changed since the commit it branched from, committed or not. */
export interface FolderChanges {
  /** That commit, or `HEAD` when the server found no base branch. */
  readonly mergeBase: string;
  readonly files: ReadonlyArray<ReviewDiffFileStat>;
  readonly uncommittedCount: number;
}

/** 0-based lines, end exclusive. An empty range is an insertion before `start`. */
interface LineRange {
  readonly start: number;
  readonly end: number;
}

/** One run of changed lines, without the unchanged lines Git prints around it. */
interface DiffChange {
  readonly old: LineRange;
  readonly new: LineRange;
  /** The removed and added lines, to tell the same edit made twice from two edits. */
  readonly text: string;
}

interface FilePatch {
  readonly changes: ReadonlyArray<DiffChange>;
  readonly truncated: boolean;
}

type SharedFileDetail =
  | { readonly type: "lines"; readonly ranges: ReadonlyArray<LineRange> }
  | { readonly type: "both-new" }
  | { readonly type: "other-lines" }
  /** A binary file, a cut-off diff, a failed read, or no common commit to count lines from. */
  | { readonly type: "not-compared" };

export interface SharedFile {
  readonly path: string;
  readonly detail: SharedFileDetail;
}

type ClashKind = "lines" | "file" | "folder";

export interface Clash {
  readonly id: string;
  readonly kind: ClashKind;
  readonly environmentId: EnvironmentId;
  /** The threads to open and to warn. */
  readonly threadKeys: ReadonlyArray<string>;
  /** Files both worktrees changed, line clashes first. Empty for a shared folder. */
  readonly files: ReadonlyArray<SharedFile>;
  /** Uncommitted files in a shared folder, else 0. */
  readonly fileCount: number;
}

const OPEN_RUN_STATUSES: ReadonlySet<ClashThread["status"]> = new Set([
  "approval",
  "input",
  "action",
  "request",
]);
const UNREACHABLE_STATUSES: ReadonlySet<ClashThread["status"]> = new Set([
  "connecting",
  "reconnecting",
  "offline",
]);

function hasOpenRun(thread: ClashThread): boolean {
  return (
    isRunning(thread) ||
    thread.runningChildren > 0 ||
    (OPEN_RUN_STATUSES.has(thread.status) && !thread.asyncQuestion)
  );
}

function folderKey(environmentId: EnvironmentId, cwd: string): string {
  return `${environmentId}\u0000${cwd}`;
}

/**
 * The folders worth reading, by project. A project needs open threads in two folders, or two
 * threads at work in one; every other project is left out, so it costs no request.
 */
export function deriveClashFolders(
  threads: ReadonlyArray<ClashThread>,
  now: number,
): ReadonlyArray<ReadonlyArray<ClashFolder>> {
  const projects = new Map<string, Map<string, ClashThread[]>>();
  for (const thread of threads) {
    const folder = (thread.worktreePath ?? thread.projectRoot)?.replace(/(?<=.)[\\/]+$/, "");
    if (!folder || thread.muteLevel === "all" || isParked(thread, now)) continue;
    if (UNREACHABLE_STATUSES.has(thread.status)) continue;
    const folders = projects.get(thread.projectKey) ?? new Map<string, ClashThread[]>();
    projects.set(thread.projectKey, folders);
    folders.set(folder, [...(folders.get(folder) ?? []), thread]);
  }
  const touchedAt = (thread: ClashThread) => parseIsoMs(thread.updatedAt) ?? 0;
  return [...projects.values()].flatMap((folders) => {
    const project = [...folders]
      .map(([cwd, members]): ClashFolder => {
        const { environmentId, projectKey } = members[0]!;
        const sorted = members.toSorted(
          (a, b) =>
            Number(hasOpenRun(b)) - Number(hasOpenRun(a)) ||
            touchedAt(b) - touchedAt(a) ||
            a.key.localeCompare(b.key),
        );
        return {
          key: folderKey(environmentId, cwd),
          environmentId,
          projectKey,
          cwd,
          threadKeys: sorted.map((thread) => thread.key),
          activeKeys: sorted
            .filter(hasOpenRun)
            .map((thread) => thread.key)
            .toSorted(),
          stamp: members
            .map((thread) => `${thread.key} ${hasOpenRun(thread)} ${thread.runCompletedAt ?? ""}`)
            .toSorted()
            .join("\n"),
        };
      })
      .toSorted((a, b) => a.key.localeCompare(b.key));
    const isWorthReading =
      project.length > 1 || project.some((folder) => folder.activeKeys.length > 1);
    return isWorthReading ? [project] : [];
  });
}

/** Null when the folder is no Git repository or the server could not list its files. */
export function readFolderChanges(result: ReviewDiffPreviewResult): FolderChanges | null {
  const branch = result.sources.find((source) => source.kind === "branch-range");
  const workingTree = result.sources.find((source) => source.kind === "working-tree");
  // The branch comparison ends at the working tree, so it holds the uncommitted files too.
  const files = branch?.files ?? workingTree?.files;
  if (files === undefined) return null;
  return {
    mergeBase: branch?.files === undefined ? "HEAD" : (branch.mergeBase ?? "HEAD"),
    files,
    uncommittedCount: workingTree?.files?.length ?? 0,
  };
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** The changed lines of a one-file unified diff. */
export function parseDiffHunkRanges(diff: string): ReadonlyArray<DiffChange> {
  const changes: DiffChange[] = [];
  let oldLine = 0;
  let newLine = 0;
  let oldLeft = 0;
  let newLeft = 0;
  let open: { oldStart: number; newStart: number; lines: string[] } | null = null;
  const close = () => {
    if (open === null) return;
    changes.push({
      old: { start: open.oldStart, end: oldLine },
      new: { start: open.newStart, end: newLine },
      text: open.lines.join("\n"),
    });
    open = null;
  };
  for (const line of diff.split("\n")) {
    // Counted, not matched: a removed line can itself look like a header, such as `--- a`.
    if (oldLeft === 0 && newLeft === 0) {
      const header = HUNK_HEADER.exec(line);
      if (header === null) continue;
      close();
      oldLeft = Number(header[2] ?? 1);
      newLeft = Number(header[4] ?? 1);
      // With no lines on a side, Git names the line before the gap.
      oldLine = Number(header[1]) - (oldLeft === 0 ? 0 : 1);
      newLine = Number(header[3]) - (newLeft === 0 ? 0 : 1);
      continue;
    }
    const mark = line[0];
    if (mark === "-" || mark === "+") {
      open ??= { oldStart: oldLine, newStart: newLine, lines: [] };
      open.lines.push(line);
      if (mark === "-") {
        oldLine += 1;
        oldLeft -= 1;
      } else {
        newLine += 1;
        newLeft -= 1;
      }
    } else if (mark === " ") {
      close();
      oldLine += 1;
      newLine += 1;
      oldLeft -= 1;
      newLeft -= 1;
    } else if (mark !== "\\") {
      // The server cut the diff here.
      break;
    }
  }
  close();
  return changes;
}

/** Whether Git would conflict on them: ranges that only touch do, as nothing separates the edits. */
export function rangesOverlap(a: LineRange, b: LineRange): boolean {
  return a.start <= b.end && b.start <= a.end;
}

/**
 * A side's own changes, on the line numbers of another commit. `fromOtherBase` is the diff from
 * that commit to the same file, so it also holds edits that are not this side's own.
 */
export function rebaseChanges(
  changes: ReadonlyArray<DiffChange>,
  fromOtherBase: ReadonlyArray<DiffChange>,
): ReadonlyArray<DiffChange> {
  return fromOtherBase.filter((other) =>
    changes.some((change) => rangesOverlap(change.new, other.new)),
  );
}

const isSameEdit = (a: DiffChange, b: DiffChange) =>
  a.text === b.text && a.old.start === b.old.start && a.old.end === b.old.end;

/** The lines two edits of one file meet on, or null when one side has no edit of its own. */
function overlappingLines(
  a: ReadonlyArray<DiffChange>,
  b: ReadonlyArray<DiffChange>,
): ReadonlyArray<LineRange> | null {
  // An edit on both sides came from a shared commit, and Git merges it as one.
  const ownA = a.filter((change) => !b.some((other) => isSameEdit(change, other)));
  const ownB = b.filter((change) => !a.some((other) => isSameEdit(change, other)));
  if (ownA.length === 0 || ownB.length === 0) return null;
  const met = ownA
    .flatMap((change) =>
      ownB
        .filter((other) => rangesOverlap(change.old, other.old))
        .map((other) => ({
          start: Math.max(change.old.start, other.old.start),
          end: Math.min(change.old.end, other.old.end),
        })),
    )
    .toSorted((x, y) => x.start - y.start || x.end - y.end);
  const merged: LineRange[] = [];
  for (const range of met) {
    const last = merged.at(-1);
    if (last !== undefined && range.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else merged.push(range);
  }
  return merged;
}

interface PatchRead {
  readonly folder: ClashFolder;
  readonly file: ReviewDiffFileStat;
  readonly mergeBase: string;
}

/** Two worktrees and a file both changed, with the reads that tell which lines. */
interface SharedFilePair {
  readonly a: ClashFolder;
  readonly b: ClashFolder;
  readonly path: string;
  readonly bothNew: boolean;
  readonly readA: PatchRead;
  readonly readB: PatchRead;
  readonly sameBase: boolean;
  /** `a`'s file against `b`'s base, and the reverse; null when that base is not a known commit. */
  readonly readAFromB: PatchRead | null;
  readonly readBFromA: PatchRead | null;
}

function patchReadKey(read: PatchRead): string {
  return [read.folder.key, read.mergeBase, read.file.path].join("\u0000");
}

/** Every file that two folders of one project both changed. Files with equal content are left out. */
export function findSharedFiles(
  project: ReadonlyArray<ClashFolder>,
  changes: ReadonlyMap<string, FolderChanges>,
): ReadonlyArray<SharedFilePair> {
  const pairs: SharedFilePair[] = [];
  project.forEach((a, index) => {
    const changesA = changes.get(a.key);
    if (changesA === undefined) return;
    const byPath = new Map<string, ReviewDiffFileStat>();
    for (const file of changesA.files) {
      byPath.set(file.path, file);
      // One side can rename a file the other side edits.
      if (file.previousPath !== null) byPath.set(file.previousPath, file);
    }
    for (const b of project.slice(index + 1)) {
      const changesB = changes.get(b.key);
      if (changesB === undefined) continue;
      const sameBase = changesA.mergeBase === changesB.mergeBase && changesA.mergeBase !== "HEAD";
      for (const fileB of changesB.files) {
        const fileA =
          byPath.get(fileB.path) ??
          (fileB.previousPath === null ? undefined : byPath.get(fileB.previousPath));
        if (fileA === undefined) continue;
        if (sameBase && fileA.fingerprint !== undefined && fileA.fingerprint === fileB.fingerprint)
          continue;
        const readA = { folder: a, file: fileA, mergeBase: changesA.mergeBase };
        const readB = { folder: b, file: fileB, mergeBase: changesB.mergeBase };
        pairs.push({
          a,
          b,
          path: fileB.path,
          bothNew: fileA.changeType === "new" && fileB.changeType === "new",
          readA,
          readB,
          sameBase,
          // `HEAD` names a different commit in each worktree, so only a real commit can be shared.
          readAFromB:
            sameBase || changesB.mergeBase === "HEAD"
              ? null
              : { ...readA, mergeBase: changesB.mergeBase },
          readBFromA:
            sameBase || changesA.mergeBase === "HEAD"
              ? null
              : { ...readB, mergeBase: changesA.mergeBase },
        });
      }
    }
  });
  return pairs;
}

/** Every read a pair needs, or none when no commit is known to count lines from. */
function pairReads(pair: SharedFilePair): ReadonlyArray<PatchRead> {
  const rebased = [pair.readAFromB, pair.readBFromA].filter((read) => read !== null);
  return pair.sameBase || rebased.length > 0 ? [pair.readA, pair.readB, ...rebased] : [];
}

function compareSharedFile(
  pair: SharedFilePair,
  patches: ReadonlyMap<string, FilePatch>,
): SharedFileDetail | null {
  const reads = pairReads(pair);
  const read = reads.flatMap((entry) => patches.get(patchReadKey(entry)) ?? []);
  if (reads.length === 0 || read.length < reads.length) return { type: "not-compared" };
  const [patchA, patchB] = read as [FilePatch, FilePatch];
  if (patchA.changes.length === 0 || patchB.changes.length === 0) return { type: "not-compared" };
  if (read.slice(2).some((patch) => patch.truncated)) return { type: "not-compared" };
  const changesFrom = (entry: PatchRead) => patches.get(patchReadKey(entry))!.changes;
  const views = pair.sameBase
    ? [overlappingLines(patchA.changes, patchB.changes)]
    : [
        ...(pair.readAFromB === null
          ? []
          : [
              overlappingLines(
                rebaseChanges(patchA.changes, changesFrom(pair.readAFromB)),
                patchB.changes,
              ),
            ]),
        ...(pair.readBFromA === null
          ? []
          : [
              overlappingLines(
                patchA.changes,
                rebaseChanges(patchB.changes, changesFrom(pair.readBFromA)),
              ),
            ]),
      ];
  // Counted from the older base, commits the other side already has look like edits against it.
  // Which base is older is not known, so a clash must show from both.
  const ranges = views.includes(null)
    ? null
    : (views.find((view) => view?.length === 0) ?? views[0]);
  if (ranges && ranges.length > 0)
    return pair.bothNew ? { type: "both-new" } : { type: "lines", ranges };
  if (patchA.truncated || patchB.truncated) return { type: "not-compared" };
  return ranges === null ? null : { type: "other-lines" };
}

const isLineClash = (file: SharedFile) =>
  file.detail.type === "lines" || file.detail.type === "both-new";

/** One clash for each two worktrees that changed the same file, with what is known of the lines. */
function detectWorktreeClashes(
  pairs: ReadonlyArray<SharedFilePair>,
  patches: ReadonlyMap<string, FilePatch>,
): ReadonlyArray<Clash> {
  const found = new Map<string, { readonly pair: SharedFilePair; readonly files: SharedFile[] }>();
  for (const pair of pairs) {
    const detail = compareSharedFile(pair, patches);
    if (detail === null) continue;
    const id = `${pair.a.key}\u0000${pair.b.key}`;
    const entry = found.get(id) ?? { pair, files: [] };
    entry.files.push({ path: pair.path, detail });
    found.set(id, entry);
  }
  return [...found].map(([id, { pair, files }]) => ({
    id,
    kind: files.some(isLineClash) ? "lines" : "file",
    environmentId: pair.a.environmentId,
    threadKeys: [pair.a.threadKeys[0]!, pair.b.threadKeys[0]!],
    files: files.toSorted(
      (x, y) => Number(isLineClash(y)) - Number(isLineClash(x)) || x.path.localeCompare(y.path),
    ),
    fileCount: 0,
  }));
}

/** Folders with uncommitted files where two or more threads are at work, so each can overwrite. */
export function detectSharedFolderOverlaps(
  folders: ReadonlyArray<ClashFolder>,
  changes: ReadonlyMap<string, FolderChanges>,
): ReadonlyArray<Clash> {
  return folders.flatMap((folder): Clash[] => {
    const fileCount = changes.get(folder.key)?.uncommittedCount ?? 0;
    if (folder.activeKeys.length < 2 || fileCount === 0) return [];
    return [
      {
        id: folder.key,
        kind: "folder",
        environmentId: folder.environmentId,
        threadKeys: folder.activeKeys,
        files: [],
        fileCount,
      },
    ];
  });
}

interface ClashReaders {
  readonly folder: (folder: ClashFolder) => Promise<FolderChanges | null>;
  readonly patch: (
    folder: ClashFolder,
    file: ReviewDiffFileStat,
    mergeBase: string,
  ) => Promise<Pick<ReviewDiffPreviewSource, "diff" | "truncated"> | null>;
}

const KIND_ORDER: Record<ClashKind, number> = { lines: 0, folder: 1, file: 2 };

/** Reads file lists first, and patches only for files that two worktrees share. */
export async function scanClashes(
  projects: ReadonlyArray<ReadonlyArray<ClashFolder>>,
  read: ClashReaders,
): Promise<ReadonlyArray<Clash>> {
  const folders = projects.flat();
  const changes = new Map<string, FolderChanges>();
  await mapWithLimit(folders, FOLDER_READS_AT_ONCE, async (folder) => {
    const result = await read.folder(folder);
    if (result !== null) changes.set(folder.key, result);
  });
  const pairs = projects.flatMap((project) => findSharedFiles(project, changes));
  const reads = new Map<string, PatchRead>();
  for (const pair of pairs) {
    const missing = pairReads(pair).filter((entry) => !reads.has(patchReadKey(entry)));
    // A pair is read whole or not at all: half of it says nothing about lines.
    if (reads.size + missing.length > PATCH_READS_PER_SCAN) continue;
    for (const entry of missing) reads.set(patchReadKey(entry), entry);
  }
  const patches = new Map<string, FilePatch>();
  await mapWithLimit([...reads], PATCH_READS_AT_ONCE, async ([key, entry]) => {
    const source = await read.patch(entry.folder, entry.file, entry.mergeBase);
    // A rename Git did not pair comes back as two files, whose line numbers do not mix.
    if (source === null || (source.diff.match(/^diff --git /gm)?.length ?? 0) > 1) return;
    patches.set(key, { changes: parseDiffHunkRanges(source.diff), truncated: source.truncated });
  });
  return [
    ...detectWorktreeClashes(pairs, patches),
    ...detectSharedFolderOverlaps(folders, changes),
  ].toSorted((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id.localeCompare(b.id));
}

/** Clash id to the overlaps that were on screen when it was dismissed. */
export const DismissedClashesSchema = Schema.Record(Schema.String, Schema.Array(Schema.String));
export type DismissedClashes = typeof DismissedClashesSchema.Type;
export const DISMISSED_CLASHES_STORAGE_KEY = "mocha:clashes-dismissed:v1";

/** One entry for each overlap, so a clash that only shrinks stays dismissed. */
function clashFingerprint(clash: Clash): ReadonlyArray<string> {
  if (clash.kind === "folder") return clash.threadKeys;
  return clash.files.flatMap(({ path, detail }) => [
    path,
    ...(detail.type === "lines"
      ? detail.ranges.map((range) => `${path}:${range.start}-${range.end}`)
      : detail.type === "both-new"
        ? [`${path}:new`]
        : []),
  ]);
}

const RANGE_ENTRY = /^(.*):(\d+)-(\d+)$/s;

function isEntrySeen(entry: string, seen: ReadonlyArray<string>): boolean {
  if (seen.includes(entry)) return true;
  const range = RANGE_ENTRY.exec(entry);
  if (range === null) return false;
  return seen.some((other) => {
    const outer = RANGE_ENTRY.exec(other);
    return (
      outer !== null &&
      outer[1] === range[1] &&
      Number(outer[2]) <= Number(range[2]) &&
      Number(range[3]) <= Number(outer[3])
    );
  });
}

export function isClashDismissed(clash: Clash, dismissed: DismissedClashes): boolean {
  const seen = dismissed[clash.id];
  return seen !== undefined && clashFingerprint(clash).every((entry) => isEntrySeen(entry, seen));
}

export const DISMISSED_CLASHES_KEPT = 100;

/** Keeps the newest dismissals. A clash that is missing now can be on a host that is offline. */
export function dismissClash(dismissed: DismissedClashes, clash: Clash): DismissedClashes {
  return Object.fromEntries(
    [
      ...Object.entries(restoreClash(dismissed, clash.id)),
      [clash.id, clashFingerprint(clash)] as const,
    ].slice(-DISMISSED_CLASHES_KEPT),
  );
}

export function restoreClash(dismissed: DismissedClashes, id: string): DismissedClashes {
  return Object.fromEntries(Object.entries(dismissed).filter(([other]) => other !== id));
}

/** `12` or `12–18`, from 1 as editors count. */
export function formatLineRange(range: LineRange): string {
  const first = range.end > range.start ? range.start + 1 : Math.max(1, range.start);
  const last = Math.max(first, range.end);
  return first === last ? `${first}` : `${first}–${last}`;
}

export function isSingleLine(ranges: ReadonlyArray<LineRange>): boolean {
  const [range] = ranges;
  return ranges.length === 1 && range !== undefined && range.end - range.start <= 1;
}

const MESSAGE_FILE_LIMIT = 8;

/** The message both threads get. English, like every prompt to an agent. */
export function clashWarningPrompt(
  clash: Clash,
  threads: ReadonlyArray<Pick<MochaHomeThread, "title" | "branch">>,
): string {
  const names = threads.map(({ title, branch }) =>
    branch === null ? `- "${title}"` : `- "${title}" (branch ${branch})`,
  );
  if (clash.kind === "folder") {
    return [
      "These threads are working in the same folder at the same time, so one can overwrite the other:",
      ...names,
      "",
      "Before you write to a file, read it again and keep changes you did not make. Do not reset, stash or check out files in this folder. Tell me which files you still need to change.",
    ].join("\n");
  }
  const shown = clash.files.slice(0, MESSAGE_FILE_LIMIT).map(({ path, detail }) => {
    if (detail.type === "both-new") return `- ${path} (both add this file)`;
    if (detail.type !== "lines") return `- ${path}`;
    const noun = isSingleLine(detail.ranges) ? "line" : "lines";
    return `- ${path} (around ${noun} ${detail.ranges.map(formatLineRange).join(", ")})`;
  });
  const more = clash.files.length - shown.length;
  return [
    clash.kind === "lines"
      ? "These threads are changing the same lines in separate worktrees, so their branches will conflict:"
      : "These threads are changing the same files in separate worktrees:",
    ...names,
    "",
    "Files:",
    ...shown,
    ...(more > 0 ? [`- and ${more} more`] : []),
    "",
    "Keep your changes to these files as small as you can, and leave out edits your task does not need. Tell me what you changed in them, so the branches can be merged.",
  ].join("\n");
}
