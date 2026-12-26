import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

import { createStoredValue } from "./storedValue";

/** The files read in one turn's review. Lists hold the most recently changed turn first. */
export interface ReadRun {
  readonly key: string;
  readonly files: ReadonlyArray<string>;
}

export const MAX_READ_RUNS = 50;

const NONE: ReadonlyArray<ReadRun> = [];
const NO_FILES: ReadonlyArray<string> = [];

export function reviewRunKey(ref: ScopedThreadRef, runId: RunId): string {
  return `${scopedThreadKey(ref)}:${runId}`;
}

export function parseReadRuns(raw: string | null): ReadonlyArray<ReadRun> {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return NONE;
    return saved
      .filter(
        (entry): entry is ReadRun =>
          typeof entry?.key === "string" &&
          Array.isArray(entry.files) &&
          entry.files.every((file: unknown) => typeof file === "string"),
      )
      .slice(0, MAX_READ_RUNS);
  } catch {
    return NONE;
  }
}

/** Replaces one turn's files and moves it to the front; the oldest turns past the cap drop out. */
export function withReadFiles(
  runs: ReadonlyArray<ReadRun>,
  key: string,
  files: ReadonlyArray<string>,
): ReadonlyArray<ReadRun> {
  const others = runs.filter((run) => run.key !== key);
  return files.length === 0 ? others : [{ key, files }, ...others].slice(0, MAX_READ_RUNS);
}

const store = createStoredValue<ReadonlyArray<ReadRun>>(
  "mocha:guided-review-read:v1",
  NONE,
  parseReadRuns,
  (runs) => (runs.length === 0 ? null : JSON.stringify(runs)),
);

const filesOf = (runs: ReadonlyArray<ReadRun>, key: string) =>
  runs.find((run) => run.key === key)?.files ?? NO_FILES;

export function setFileRead(key: string, file: string, read: boolean): void {
  const runs = store.read();
  const others = filesOf(runs, key).filter((entry) => entry !== file);
  store.write(withReadFiles(runs, key, read ? [...others, file] : others));
}

export function clearReadFiles(key: string): void {
  store.write(withReadFiles(store.read(), key, NO_FILES));
}

export function useReadFiles(key: string | null): ReadonlyArray<string> {
  const runs = useSyncExternalStore(store.subscribe, store.read, () => NONE);
  return key === null ? NO_FILES : filesOf(runs, key);
}
