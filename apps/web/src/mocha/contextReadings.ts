import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useEffect, useSyncExternalStore } from "react";

import { parseIsoMs } from "./localTime.logic";
import { createStoredValue } from "./storedValue";

export const CONTEXT_FULL_PERCENT = 80;
const MAX_READINGS = 50;

/** Thread key to the context use last seen while the thread was open. Only full ones are kept. */
const ContextReadingsSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ usedPercent: Schema.Number, at: Schema.Number }),
);
export type ContextReadings = typeof ContextReadingsSchema.Type;

/** The same object when nothing changes, so a caller can skip the write. */
export function noteContextReading(
  readings: ContextReadings,
  key: string,
  usedPercent: number,
  at: number,
): ContextReadings {
  if (usedPercent < CONTEXT_FULL_PERCENT) {
    if (readings[key] === undefined) return readings;
    const { [key]: _compacted, ...rest } = readings;
    return rest;
  }
  const known = readings[key];
  if (known?.usedPercent === usedPercent && known.at === at) return readings;
  const kept = Object.entries({ ...readings, [key]: { usedPercent, at } })
    .toSorted(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_READINGS);
  return Object.fromEntries(kept);
}

const NO_READINGS: ContextReadings = {};
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(ContextReadingsSchema));
const store = createStoredValue<ContextReadings>(
  "mocha:context-readings:v1",
  NO_READINGS,
  (raw) => (raw === null ? NO_READINGS : Option.getOrElse(decode(raw), () => NO_READINGS)),
  (readings) => (Object.keys(readings).length === 0 ? null : JSON.stringify(readings)),
);

export function useContextReadings(): ContextReadings {
  return useSyncExternalStore(store.subscribe, store.read, store.read);
}

/** Thread lists carry no context use, so the open thread leaves its last reading for Home. */
export function useNoteContextReading(
  thread: ScopedThreadRef | null,
  context: { readonly usedPercentage: number | null; readonly updatedAt: string } | null,
): void {
  const key = thread === null ? null : scopedThreadKey(thread);
  const usedPercent =
    context === null || context.usedPercentage === null ? null : Math.floor(context.usedPercentage);
  // The report's own time: the turn times it is compared with come from the same server.
  const at = parseIsoMs(context?.updatedAt);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Saves a reading of the loaded thread to localStorage, where Home finds it after the thread unmounts.
  useEffect(() => {
    if (key === null || usedPercent === null || at === null) return;
    const readings = store.read();
    const next = noteContextReading(readings, key, usedPercent, at);
    if (next !== readings) store.write(next);
  }, [key, usedPercent, at]);
}
