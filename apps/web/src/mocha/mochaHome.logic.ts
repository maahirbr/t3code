import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  PendingThreadRequests,
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  type OrchestrationV2LimitRecovery,
} from "@t3tools/contracts/orchestrationV2";

import { isLatestRunSettled } from "../session-logic";
import type { FinishedAsk } from "./finishedAsk";
import { needsYouCost, type NeedsYouCost } from "./mochaDecision.logic";
import type { QuotaLane } from "./quotaMeter.logic";
import {
  resolveModelFamily,
  resolveModelHue,
  ASK_HUE,
  FAILED_HUE,
  type ModelFamily,
} from "./threadStatusMark.logic";
import type { ThreadMuteLevel } from "./threadMute";
import { isSameLocalDay, minutesBetween, parseIsoMs } from "./localTime.logic";

/** One listed thread, flattened so Home's rules never touch the full shell. */
export interface MochaHomeThread {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly projectName: string | null;
  readonly projectKey: string;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  /** The project's folder, where a thread without a worktree runs. */
  readonly projectRoot: string | null;
  readonly status: ThreadListStatus;
  readonly muteLevel: ThreadMuteLevel | null;
  readonly model: string;
  readonly family: ModelFamily;
  readonly runtimeMode: EnvironmentThreadShell["runtimeMode"];
  readonly interactionMode: EnvironmentThreadShell["interactionMode"];
  /** When the thread started to wait on a person, or last changed. */
  readonly waitingSince: string;
  /** When the current run started; null when nothing runs. */
  readonly runStartedAt: string | null;
  readonly runCompletedAt: string | null;
  /** The latest run was stopped before its end. */
  readonly runStopped: boolean;
  readonly latestMessageAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly settledAt: string | null;
  readonly snoozedUntil: string | null;
  /** A finished run the user has not opened since: T3's `Done` row status. */
  readonly readyForReview: boolean;
  /** What an unseen finished run ends on; null when it asks nothing or is not read yet. */
  readonly ask: FinishedAsk | null;
  /** The sidebar's `Plan Ready`: a plan-mode thread whose proposed plan waits on a decision. */
  readonly planReady: boolean;
  /** The failed run's error, as the server wrote it. */
  readonly lastError: string | null;
  /** A question that no open run waits on: the agent asked and carried on, or its turn ended. */
  readonly asyncQuestion: boolean;
  /** Set while a usage limit stopped the latest run: what the recovery toggle needs. */
  readonly limit: MochaLimit | null;
  /** Subagents the thread runs, and its own child threads that run or ask. */
  readonly subagents: number;
  readonly runningChildren: number;
  readonly askingChildren: number;
}

export interface MochaLimit {
  readonly runId: RunId;
  readonly resetAt: string | null;
  readonly stoppedAt: string;
  readonly recovery: OrchestrationV2LimitRecovery | null;
  /** The server refuses recovery changes while a request is pending. */
  readonly requestPending: boolean;
}

/** The sidebar's `Plan Ready` rule, so Home and the sidebar never disagree. */
export function isPlanReady(
  shell: Pick<
    EnvironmentThreadShell,
    | "interactionMode"
    | "hasActionableProposedPlan"
    | "hasPendingUserInput"
    | "latestRun"
    | "runtime"
  >,
): boolean {
  return (
    shell.interactionMode === "plan" &&
    shell.hasActionableProposedPlan &&
    !shell.hasPendingUserInput &&
    isLatestRunSettled(shell.latestRun, shell.runtime)
  );
}

/** Null for archived threads and threads that surface on a parent (subagents, side chats). */
export function toMochaHomeThread(
  shell: EnvironmentThreadShell,
  projectName: string | null,
  muteLevel: ThreadMuteLevel | null,
  projectRoot: string | null = null,
): MochaHomeThread | null {
  if (shell.archivedAt !== null || !isListedThreadLineage(shell.lineage)) return null;
  const run = shell.latestRun;
  return {
    key: scopedThreadKey({ environmentId: shell.environmentId, threadId: shell.id }),
    environmentId: shell.environmentId,
    threadId: shell.id,
    title: shell.title,
    projectName,
    projectKey: scopedProjectKey({
      environmentId: shell.environmentId,
      projectId: shell.projectId,
    }),
    branch: shell.branch,
    worktreePath: shell.worktreePath,
    projectRoot,
    status: resolveThreadListRowStatus(shell),
    muteLevel,
    model: shell.modelSelection.model,
    family: resolveModelFamily(
      shell.modelSelection.model,
      shell.modelSelection.instanceId,
      shell.runtime?.providerInstanceId,
    ),
    runtimeMode: shell.runtimeMode,
    interactionMode: shell.interactionMode,
    waitingSince: shell.pendingUserInputAt ?? shell.runtime?.updatedAt ?? shell.updatedAt,
    runStartedAt: shell.runtime?.activityStartedAt ?? run?.startedAt ?? run?.requestedAt ?? null,
    runCompletedAt: run?.completedAt ?? null,
    runStopped:
      run?.status === "interrupted" || run?.status === "cancelled" || run?.status === "failed",
    latestMessageAt: shell.latestUserMessageAt,
    createdAt: shell.createdAt,
    updatedAt: shell.updatedAt,
    settledAt: shell.settledAt,
    snoozedUntil: shell.snoozedUntil,
    readyForReview: shell.settledAt === null && hasUnseenCompletion(shell),
    ask: null,
    planReady: isPlanReady(shell),
    lastError: shell.runtime?.lastError ?? null,
    asyncQuestion: shell.hasPendingUserInput && isLatestRunSettled(shell.latestRun, shell.runtime),
    limit:
      shell.runtime?.status === "failed" &&
      shell.runtime.lastErrorClass === "usage_limit" &&
      run !== null
        ? {
            runId: run.runId,
            resetAt: shell.runtime.usageLimitResetAt ?? null,
            stoppedAt: run.completedAt ?? shell.updatedAt,
            recovery: shell.limitRecovery ?? null,
            requestPending: shell.hasPendingApprovals || shell.hasPendingUserInput,
          }
        : null,
    subagents: shell.runningSubagentCount ?? 0,
    runningChildren: 0,
    askingChildren: 0,
  };
}

const RUNNING: ReadonlySet<ThreadListStatus> = new Set(["working", "preparing", "waiting"]);

/** Child threads by parent key: how many run, and how many wait on you. */
export type ChildTally = Map<string, { running: number; asking: number }>;

/** Counts a subagent child thread toward its parent; anything else is left out. */
export function tallyChild(
  tally: ChildTally,
  shell: Pick<EnvironmentThreadShell, "environmentId" | "lineage" | "archivedAt">,
  status: ThreadListStatus,
): void {
  const parentThreadId = shell.lineage.parentThreadId;
  if (
    shell.archivedAt !== null ||
    shell.lineage.relationshipToParent !== "subagent" ||
    parentThreadId === null
  ) {
    return;
  }
  const running = RUNNING.has(status);
  const asking =
    status === "approval" || status === "input" || status === "action" || status === "request";
  if (!running && !asking) return;
  const key = scopedThreadKey({ environmentId: shell.environmentId, threadId: parentThreadId });
  const counts = tally.get(key) ?? { running: 0, asking: 0 };
  tally.set(key, {
    running: counts.running + (running ? 1 : 0),
    asking: counts.asking + (asking ? 1 : 0),
  });
}

export type NeedsYouKind =
  | "approval"
  | "input"
  | "action"
  | "request"
  | "plan"
  | "ask"
  | "failed"
  | "limited";

const NEEDS_YOU_STATUSES: ReadonlySet<ThreadListStatus> = new Set<ThreadListStatus>([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);

/** Settled threads and threads snoozed into the future are parked: Home leaves them alone. */
export function isParked(
  thread: Pick<MochaHomeThread, "settledAt" | "snoozedUntil">,
  now: number,
): boolean {
  if (thread.settledAt !== null) return true;
  const wakesAt = parseIsoMs(thread.snoozedUntil);
  return wakesAt !== null && wakesAt > now;
}

/** What a thread asks of you, or null. A ready plan only counts once nothing else is going on. */
export function needsYouKind(
  thread: Pick<MochaHomeThread, "status" | "planReady" | "ask">,
): NeedsYouKind | null {
  if (NEEDS_YOU_STATUSES.has(thread.status)) return thread.status as NeedsYouKind;
  if (thread.status !== "ready") return null;
  return thread.planReady ? "plan" : thread.ask !== null ? "ask" : null;
}

/** A finished run nobody has opened. Whether it asks something decides which list it is in. */
export function isUnseenFinish(
  thread: Pick<MochaHomeThread, "readyForReview" | "status" | "planReady" | "muteLevel">,
): boolean {
  return (
    thread.readyForReview &&
    thread.status === "ready" &&
    !thread.planReady &&
    thread.muteLevel !== "all"
  );
}

function isNeedsYou(thread: MochaHomeThread, now: number): boolean {
  // A full mute silences a thread even when it asks; lighter mutes still let it through.
  return needsYouKind(thread) !== null && thread.muteLevel !== "all" && !isParked(thread, now);
}

export function isRunning(thread: Pick<MochaHomeThread, "status">): boolean {
  return RUNNING.has(thread.status);
}

const FAMILY_NAMES: Record<ModelFamily, string | null> = {
  fable: "Fable",
  neon: "Neon",
  sonnet: "Sonnet",
  opus: "Opus",
  unknown: null,
};

// `claude-opus-5-5`, never the date in `claude-sonnet-4-20250514`.
const MODEL_VERSION = /(?:fable|opus|sonnet)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/;

/** The family alone, for a quota lane: every version of a family draws on the same one. */
export function laneLabel(thread: Pick<MochaHomeThread, "family" | "model">): string {
  return FAMILY_NAMES[thread.family] ?? thread.model;
}

/** `Opus 5.5` when the model's id carries a version, else its family, else the id. */
export function modelLabel(thread: Pick<MochaHomeThread, "family" | "model">): string {
  const name = FAMILY_NAMES[thread.family];
  if (name === null) return thread.model;
  const [, major, minor] = MODEL_VERSION.exec(thread.model) ?? [];
  if (major === undefined) return name;
  return `${name} ${minor === undefined ? major : `${major}.${minor}`}`;
}

export function minutesSince(iso: string | null, now: number): number {
  const at = parseIsoMs(iso);
  return at === null ? 0 : minutesBetween(at, now);
}

export interface NeedsYouItem {
  readonly thread: MochaHomeThread;
  readonly kind: NeedsYouKind;
  readonly waitingMinutes: number;
  /** The level's hue: amber while an agent waits on you, red once a run stopped. */
  readonly hue: string;
  readonly cost: NeedsYouCost;
}

export const NEEDS_YOU_SORTS = ["priority", "newest", "oldest"] as const;
export type NeedsYouSort = (typeof NEEDS_YOU_SORTS)[number];
export const NEEDS_YOU_SORT_STORAGE_KEY = "mocha:home-sort:v1";
/** Priority took the place of these two, and a browser can still hold either. */
export const RETIRED_SORTS = ["cost", "urgent"] as const;

export function resolveSort(stored: NeedsYouSort | (typeof RETIRED_SORTS)[number]): NeedsYouSort {
  return stored === "cost" || stored === "urgent" ? "priority" : stored;
}

const isAsk = (kind: NeedsYouKind) =>
  kind === "approval" ||
  kind === "input" ||
  kind === "action" ||
  kind === "request" ||
  kind === "plan" ||
  kind === "ask";

/** Which quota lanes are out, as one string, so a subscriber re-renders only when a lane flips. */
export function quotaStatesKey(readouts: ReadonlyArray<ResetReadout>): string {
  return readouts.map((readout) => `${readout.name}:${readout.exhausted ? "out" : "ok"}`).join(",");
}

/** `ok` or `out` for a model with a quota lane (Neon, Fable), null for the rest. */
export function quotaState(family: ModelFamily, quotaKey: string): "ok" | "out" | null {
  const name = family === "neon" ? "Neon" : family === "fable" ? "Fable" : null;
  const entry = quotaKey.split(",").find((part) => name !== null && part.startsWith(`${name}:`));
  return entry === undefined ? null : entry.endsWith(":out") ? "out" : "ok";
}

/**
 * `priority`: every ask above every failure and limit, then what waiting costs, highest first (see
 * `needsYouCost`). `newest` and `oldest` order by `waitingSince` alone.
 */
export function deriveNeedsYou(
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
  sort: NeedsYouSort = "priority",
  quotaKey = "",
): ReadonlyArray<NeedsYouItem> {
  const since = (item: NeedsYouItem) => parseIsoMs(item.thread.waitingSince) ?? 0;
  return threads
    .flatMap((thread): NeedsYouItem[] => {
      const kind = needsYouKind(thread);
      if (kind === null || !isNeedsYou(thread, now)) return [];
      const waitingMinutes = minutesSince(thread.waitingSince, now);
      return [
        {
          thread,
          kind,
          waitingMinutes,
          hue: isAsk(kind) ? ASK_HUE : FAILED_HUE,
          cost: needsYouCost({ kind, waitingMinutes, thread }, quotaState(thread.family, quotaKey)),
        },
      ];
    })
    .toSorted((a, b) => {
      const order =
        sort === "oldest"
          ? since(a) - since(b)
          : (sort === "priority"
              ? Number(isAsk(b.kind)) - Number(isAsk(a.kind)) || b.cost.score - a.cost.score
              : 0) || since(b) - since(a);
      return order || a.thread.key.localeCompare(b.thread.key);
    });
}

export function countNeedsYou(threads: ReadonlyArray<MochaHomeThread>, now = Date.now()): number {
  let count = 0;
  for (const thread of threads) if (isNeedsYou(thread, now)) count += 1;
  return count;
}

export interface ReadyToReviewItem {
  readonly thread: MochaHomeThread;
  readonly finishedMinutes: number;
  readonly hue: string;
}

/** Unread `Done` threads that ask nothing and are not parked or fully muted, newest finish first. */
export function deriveReadyToReview(
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
): ReadonlyArray<ReadyToReviewItem> {
  return threads
    .filter((thread) => isUnseenFinish(thread) && thread.ask === null && !isParked(thread, now))
    .map((thread) => ({
      thread,
      finishedMinutes: minutesSince(thread.runCompletedAt, now),
      hue: resolveModelHue(thread.family),
    }))
    .toSorted(
      (a, b) =>
        (parseIsoMs(b.thread.runCompletedAt) ?? 0) - (parseIsoMs(a.thread.runCompletedAt) ?? 0) ||
        a.thread.key.localeCompare(b.thread.key),
    );
}

export function countDone(threads: ReadonlyArray<MochaHomeThread>, now = Date.now()): number {
  return deriveReadyToReview(threads, now).length;
}

export interface RunningItem {
  readonly thread: MochaHomeThread;
  readonly elapsedMinutes: number;
  readonly hue: string;
  /** Percent of the lane: a stable start per thread and a length that grows with run time. */
  readonly laneOffset: number;
  readonly laneWidth: number;
}

function hashKey(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

/** Width grows from 14% to 64% over about two hours, so long runs read as long. */
export function runningLane(key: string, elapsedMinutes: number) {
  const laneWidth = Math.round(14 + 50 * Math.min(1, Math.log1p(elapsedMinutes) / Math.log1p(120)));
  const laneOffset = Math.min(hashKey(key) % 37, 100 - laneWidth);
  return { laneOffset, laneWidth };
}

/** Longest running first, so the oldest work sits at the top of the lanes. */
export function deriveRunning(
  threads: ReadonlyArray<MochaHomeThread>,
  now: number,
): ReadonlyArray<RunningItem> {
  return threads
    .filter(isRunning)
    .map((thread) => {
      const elapsedMinutes = minutesSince(thread.runStartedAt ?? thread.waitingSince, now);
      return {
        thread,
        elapsedMinutes,
        hue: resolveModelHue(thread.family),
        ...runningLane(thread.key, elapsedMinutes),
      };
    })
    .toSorted(
      (a, b) => b.elapsedMinutes - a.elapsedMinutes || a.thread.key.localeCompare(b.thread.key),
    );
}

export type MomentumForm = "done" | "running" | "need";

export interface MomentumSquare {
  readonly key: string;
  readonly form: MomentumForm;
  readonly hue: string;
}

export interface Momentum {
  readonly squares: ReadonlyArray<MomentumSquare>;
  readonly closed: number;
  readonly open: number;
}

/** Today's work: closed runs as outlines first, then open threads, solid or striped. */
export function deriveMomentum(threads: ReadonlyArray<MochaHomeThread>, now: number): Momentum {
  const closed: MomentumSquare[] = [];
  const open: MomentumSquare[] = [];
  for (const thread of threads) {
    if (thread.muteLevel === "all") continue;
    const hue = resolveModelHue(thread.family);
    if (isRunning(thread)) {
      open.push({ key: thread.key, form: "running", hue });
      continue;
    }
    const touchedToday =
      isSameLocalDay(parseIsoMs(thread.runCompletedAt), now) ||
      isSameLocalDay(parseIsoMs(thread.createdAt), now);
    if (!touchedToday) continue;
    if (isNeedsYou(thread, now)) {
      open.push({
        key: thread.key,
        form: "need",
        hue: thread.status === "failed" || thread.status === "limited" ? FAILED_HUE : hue,
      });
    } else if (isSameLocalDay(parseIsoMs(thread.runCompletedAt), now)) {
      closed.push({ key: thread.key, form: "done", hue });
    }
  }
  return { squares: [...closed, ...open], closed: closed.length, open: open.length };
}

export function formatWaiting(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  if (hours < 48) return `1d ${hours - 24}h`;
  return `${Math.floor(hours / 24)}d`;
}

export interface ResetReadout {
  readonly name: "Neon" | "Fable";
  readonly hue: string;
  readonly exhausted: boolean;
  readonly usedPercent: number;
  readonly resetLabel: string | null;
}

/** Neon and the Claude lane (Fable's allowance) from the quota meter's automatic lanes. */
export function deriveResetReadouts(lanes: ReadonlyArray<QuotaLane>): ReadonlyArray<ResetReadout> {
  const readouts: ResetReadout[] = [];
  const neon = lanes.find((lane) => lane.model === "neon");
  const fable = lanes.find((lane) => lane.model === "fable" || lane.model === "claude");
  if (neon) readouts.push({ name: "Neon", hue: resolveModelHue("neon"), ...pick(neon) });
  if (fable) readouts.push({ name: "Fable", hue: resolveModelHue("fable"), ...pick(fable) });
  return readouts;
}

function pick(lane: QuotaLane) {
  return {
    exhausted: lane.exhausted,
    usedPercent: lane.usedPercent,
    resetLabel: lane.resetLabel,
  };
}

/** `42%` or `OUT` for the Neon and Fable lanes; other models carry no badge. */
export function quotaBadge(
  family: ModelFamily,
  readouts: ReadonlyArray<ResetReadout>,
): string | null {
  const name = family === "neon" ? "Neon" : family === "fable" ? "Fable" : null;
  const readout = readouts.find((candidate) => candidate.name === name);
  if (!readout) return null;
  return readout.exhausted ? "OUT" : `${readout.usedPercent}%`;
}

/** What a Needs You card can do in place; `open` when only the full thread view can answer. */
export type NeedsYouAction =
  | { readonly type: "approve"; readonly approval: ThreadPendingApproval; readonly preview: string }
  | { readonly type: "question"; readonly input: ThreadPendingUserInput }
  | { readonly type: "message" }
  | { readonly type: "open" };

const PREVIEW_MAX = 120;

/** The first non-empty line, whitespace folded, cut at a word near the limit. */
export function approvalPreview(text: string): string {
  const line =
    text
      .split(/\r?\n/)
      .map((part) => part.replace(/\s+/g, " ").trim())
      .find((part) => part !== "") ?? "";
  if (line.length <= PREVIEW_MAX) return line;
  const cut = line.slice(0, PREVIEW_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > PREVIEW_MAX * 0.6 ? cut.slice(0, space) : cut}…`;
}

export function canApproveInPlace(approval: ThreadPendingApproval): boolean {
  if (approval.responseCapability !== "live") return false;
  // Provider-authored choices may not map to a plain approve and decline.
  if (approval.options === undefined) return true;
  const decisions = new Set(approval.options.map((option) => option.decision));
  return decisions.has("accept") && decisions.has("decline");
}

/**
 * One live approval, or one live request with its questions, can be answered on the card. Failures
 * and limits take a follow-up message. A message-mode request, or a draft that holds attachments,
 * opens the thread instead of a partial form.
 */
export function resolveNeedsYouAction(
  kind: NeedsYouKind,
  pending: PendingThreadRequests | null,
  draftHasAttachments = false,
): NeedsYouAction {
  if (kind === "failed" || kind === "limited") return { type: "message" };
  if (pending === null) return { type: "open" };
  if (kind === "approval") {
    const approval = pending.approvals[0];
    if (pending.approvals.length !== 1 || !approval || !canApproveInPlace(approval)) {
      return { type: "open" };
    }
    return {
      type: "approve",
      approval,
      preview: approvalPreview(approval.detail || approval.requestKind),
    };
  }
  if (kind === "input") {
    const input = pending.userInputs[0];
    if (
      pending.userInputs.length !== 1 ||
      !input ||
      input.responseCapability !== "live" ||
      input.responseMode !== undefined ||
      input.questions.length === 0 ||
      input.questions.some(
        (question) => question.options.length === 0 && question.allowCustomAnswer === false,
      ) ||
      draftHasAttachments
    ) {
      return { type: "open" };
    }
    return { type: "question", input };
  }
  return { type: "open" };
}

/** The value a digit picks: option N of the question, counted from 1. */
export function questionOptionValue(
  question: ThreadPendingUserInput["questions"][number],
  digit: number,
): string | null {
  const option = question.options[digit - 1];
  return option ? (option.value ?? option.label) : null;
}

/** `1` to `9` pick an option on the selected card; they never submit. */
export function digitOf(key: string): number | null {
  return /^[1-9]$/.test(key) ? Number(key) : null;
}

const STALE_SCRATCH_TITLE = /^scratch-\d{4}-\d{2}-\d{2}-/i;

/** Dated `scratch-YYYY-MM-DD-*` folders are leftover scratch space, never a repo to pick. */
export function isStaleScratchTitle(title: string): boolean {
  return STALE_SCRATCH_TITLE.test(title);
}

/** Most recent thread activity first, falling back to the project's own timestamps. */
export function rankProjectsByActivity<
  P extends { readonly key: string; readonly updatedAt: string; readonly createdAt: string },
>(projects: ReadonlyArray<P>, lastActivityByKey: ReadonlyMap<string, number>): ReadonlyArray<P> {
  const activity = (project: P) =>
    lastActivityByKey.get(project.key) ??
    parseIsoMs(project.updatedAt) ??
    parseIsoMs(project.createdAt) ??
    0;
  return projects.toSorted((a, b) => activity(b) - activity(a) || a.key.localeCompare(b.key));
}

export interface NeedsYouSelection {
  readonly key: string | null;
  readonly index: number;
}

/**
 * The selection follows its card's key through any reorder. Only when that card leaves the list
 * does it fall back to the card now at its last index.
 */
export function resolveSelection(
  keys: ReadonlyArray<string>,
  selection: NeedsYouSelection,
): NeedsYouSelection {
  const at = selection.key === null ? -1 : keys.indexOf(selection.key);
  if (at !== -1) return at === selection.index ? selection : { key: selection.key, index: at };
  const index = Math.min(selection.index, Math.max(0, keys.length - 1));
  const key = keys[index] ?? null;
  return key === selection.key && index === selection.index ? selection : { key, index };
}

/** Wraps instead of stopping at the ends, so j and k never strand the selection. */
export function moveSelection(index: number, delta: 1 | -1, length: number): number {
  if (length === 0) return 0;
  return (((index + delta) % length) + length) % length;
}

/** One step through Needs you and then Done. `at` is null while nothing is selected. */
export function stepQueue(at: number | null, delta: 1 | -1, length: number): number {
  return at === null
    ? delta === 1
      ? 0
      : Math.max(0, length - 1)
    : moveSelection(at, delta, length);
}

/** The thread a person opened from Home's list, as it stood then. */
export interface HomeVisit {
  readonly key: string;
  /** The run whose closing question was open. Opening the thread clears the question itself. */
  readonly askedRun: string | null;
}

export function toHomeVisit(thread: MochaHomeThread): HomeVisit {
  return { key: thread.key, askedRun: thread.ask === null ? null : thread.runCompletedAt };
}

/** Whether a thread is in Needs you or Done, so opening it starts a visit. */
export function isQueued(thread: MochaHomeThread, now: number): boolean {
  return isNeedsYou(thread, now) || (isUnseenFinish(thread) && !isParked(thread, now));
}

/**
 * True once the visited thread wants nothing more: answered, settled, muted or snoozed. A finished
 * thread wants nothing from the start, because reading it was the whole job.
 */
export function isVisitOver(
  visit: HomeVisit,
  thread: MochaHomeThread | undefined,
  now: number,
): boolean {
  if (thread === undefined || thread.muteLevel === "all" || isParked(thread, now)) return true;
  if (isNeedsYou(thread, now)) return false;
  return (
    visit.askedRun === null ||
    // Not "anything but ready": a dropped connection answers nothing.
    isRunning(thread) ||
    thread.runCompletedAt !== visit.askedRun
  );
}

/** Keys typed into a field belong to the field. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return (
    target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") !==
    null
  );
}
