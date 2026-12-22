import type { EnvironmentId, RunId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import type { AtomRegistry } from "effect/reactivity";
import { useEffect, useSyncExternalStore } from "react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadDetails } from "../state/threads";
import { threadBrief, type ThreadAsk } from "./threadBrief.logic";

export type FinishedAsk = Pick<ThreadAsk, "question" | "count">;

/** A finished run whose last words may be a question. */
export interface FinishedRun {
  readonly ref: ScopedThreadRef;
  readonly runId: RunId;
}

const READ_TIMEOUT_MS = 10_000;

const runKey = ({ ref, runId }: FinishedRun) =>
  JSON.stringify([ref.environmentId, ref.threadId, runId]);

function parseRunKey(key: string): FinishedRun {
  const [environmentId, threadId, runId] = JSON.parse(key) as [EnvironmentId, ThreadId, RunId];
  return { ref: { environmentId, threadId }, runId };
}

/** By run, and a finished run never changes, so each is read once. Null: it ends on no question. */
const asks = new Map<string, FinishedAsk | null>();
const reads = new Set<string>();
const listeners = new Set<() => void>();
let queue: Promise<unknown> = Promise.resolve();

/** Undefined when the thread did not load in time, so a later look reads it again. */
function readOnce(
  registry: AtomRegistry.AtomRegistry,
  { ref, runId }: FinishedRun,
): Promise<FinishedAsk | null | undefined> {
  return new Promise((resolve) => {
    let stop = () => {};
    let isDone = false;
    const finish = (ask: FinishedAsk | null | undefined) => {
      if (isDone) return;
      isDone = true;
      clearTimeout(timer);
      resolve(ask);
      // The first value can arrive before `subscribe` returns.
      queueMicrotask(() => stop());
    };
    const timer = setTimeout(() => finish(undefined), READ_TIMEOUT_MS);
    stop = registry.subscribe(
      environmentThreadDetails.threadAtom(ref),
      (thread) => {
        // A saved copy shows first, and it can be from before this run ended.
        const run = thread?.projection.runs.find((candidate) => candidate.id === runId);
        if (thread === null || run === undefined || run.completedAt === null) return;
        const ask = threadBrief(thread.projection.turnItems)?.ask ?? null;
        finish(ask === null ? null : { question: ask.question, count: ask.count });
      },
      { immediate: true },
    );
  });
}

function readRun(
  registry: AtomRegistry.AtomRegistry,
  run: FinishedRun,
  turn: Promise<unknown>,
): Promise<FinishedAsk | null> {
  const key = runKey(run);
  const known = asks.get(key);
  if (known !== undefined) return Promise.resolve(known);
  const read = turn.then(async () => {
    const ask = asks.has(key) ? asks.get(key) : await readOnce(registry, run);
    reads.delete(key);
    if (ask === undefined) return null;
    asks.set(key, ask);
    for (const listener of listeners) listener();
    return ask;
  });
  reads.add(key);
  return read;
}

const whenIdle = () =>
  new Promise<void>((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: 2_000 });
    } else setTimeout(resolve, 200);
  });

/**
 * Finds out what a finished run asks. The thread list carries no message text, so this opens the
 * thread once and lets go of it: one thread at a time, while the page has nothing else to do.
 */
function requestAsk(run: FinishedRun): void {
  const key = runKey(run);
  if (asks.has(key) || reads.has(key)) return;
  queue = readRun(appAtomRegistry, run, queue.then(whenIdle)).catch(() => null);
}

const ALERT_WAIT_MS = 3_000;

/** The same for an alert: ahead of the queue, and null rather than late. */
export function readFinishedAskSoon(
  registry: AtomRegistry.AtomRegistry,
  run: FinishedRun,
): Promise<FinishedAsk | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ALERT_WAIT_MS);
    void readRun(registry, run, Promise.resolve()).then((ask) => {
      clearTimeout(timer);
      resolve(ask);
    });
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface FinishedThread {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly latestRun: { readonly runId: RunId } | null;
}

/** Whether one of these finished threads ends on a question. Pass only the ones a row calls done. */
export function useAsksQuestion(threads: ReadonlyArray<FinishedThread>): boolean {
  // Joined, so the effect below runs only when a run comes or goes.
  const keys = threads
    .flatMap(({ environmentId, id, latestRun }) =>
      latestRun === null
        ? []
        : [runKey({ ref: { environmentId, threadId: id }, runId: latestRun.runId })],
    )
    .join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the finished threads' last words from their servers
  useEffect(() => {
    if (keys === "") return;
    for (const key of keys.split("\n")) requestAsk(parseRunKey(key));
  }, [keys]);
  const isAsking = () => keys.split("\n").some((key) => (asks.get(key) ?? null) !== null);
  return useSyncExternalStore(subscribe, isAsking, isAsking);
}
