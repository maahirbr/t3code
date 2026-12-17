import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

/** `sound` drops only the cue; the `until-*` levels drop completions; `all` drops everything. */
export type ThreadMuteLevel = "sound" | "until-needs-me" | "until-done" | "all";

export const THREAD_MUTE_LEVELS: ReadonlyArray<ThreadMuteLevel> = [
  "sound",
  "until-needs-me",
  "until-done",
  "all",
];

export const THREAD_MUTES_STORAGE_KEY = "mocha:thread-mutes:v1";

export interface ThreadMuteEntry {
  readonly level: ThreadMuteLevel;
  readonly setAt: string;
}

export type ThreadMutes = Readonly<Record<string, ThreadMuteEntry>>;

const EMPTY: ThreadMutes = {};
const listeners = new Set<() => void>();
let mutes: ThreadMutes = EMPTY;
let lastRaw: string | null | undefined;

function isLevel(value: unknown): value is ThreadMuteLevel {
  return THREAD_MUTE_LEVELS.includes(value as ThreadMuteLevel);
}

function parse(raw: string | null): ThreadMutes {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!saved || typeof saved !== "object") return EMPTY;
    const parsed: Record<string, ThreadMuteEntry> = {};
    for (const [key, entry] of Object.entries(saved)) {
      if (entry && typeof entry === "object" && "level" in entry && isLevel(entry.level)) {
        parsed[key] = {
          level: entry.level,
          setAt: "setAt" in entry && typeof entry.setAt === "string" ? entry.setAt : "",
        };
      }
    }
    return parsed;
  } catch {
    return EMPTY;
  }
}

/** Reads localStorage only when its text changed, so snapshots stay stable for React. */
function load(): ThreadMutes {
  if (typeof window === "undefined") return mutes;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(THREAD_MUTES_STORAGE_KEY);
  } catch {
    return mutes;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    mutes = parse(raw);
  }
  return mutes;
}

function emit() {
  for (const listener of listeners) listener();
}

function save(next: ThreadMutes) {
  if (next === mutes) return;
  mutes = next;
  try {
    const raw = Object.keys(next).length === 0 ? null : JSON.stringify(next);
    if (raw === null) window.localStorage.removeItem(THREAD_MUTES_STORAGE_KEY);
    else window.localStorage.setItem(THREAD_MUTES_STORAGE_KEY, raw);
    lastRaw = raw;
  } catch {}
  emit();
}

export function readThreadMute(ref: ScopedThreadRef): ThreadMuteLevel | null {
  return load()[scopedThreadKey(ref)]?.level ?? null;
}

/** Every mute by thread key; the same object until a mute changes. */
export function readThreadMutes(): ThreadMutes {
  return load();
}

export function readMutedThreadCount(): number {
  return Object.keys(load()).length;
}

/** Restamps even an unchanged level: a hand re-mute must outlive Focus turning off. */
export function setThreadMute(ref: ScopedThreadRef, level: ThreadMuteLevel): void {
  const current = load();
  const key = scopedThreadKey(ref);
  save({ ...current, [key]: { level, setAt: new Date().toISOString() } });
}

export function clearThreadMute(ref: ScopedThreadRef): void {
  const current = load();
  const key = scopedThreadKey(ref);
  if (!(key in current)) return;
  const { [key]: _cleared, ...rest } = current;
  save(rest);
}

/** Writes a whole mute map at once, for changes that touch many threads. */
export function replaceThreadMutes(next: ThreadMutes): void {
  load();
  save(next);
}

export function clearAllThreadMutes(): void {
  load();
  save(EMPTY);
}

let unsubscribeStorage: (() => void) | null = null;

/** Also hears other tabs, which share the same localStorage. */
export function subscribeThreadMutes(listener: () => void): () => void {
  listeners.add(listener);
  if (unsubscribeStorage === null && typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THREAD_MUTES_STORAGE_KEY && event.key !== null) return;
      const before = mutes;
      if (load() !== before) emit();
    };
    window.addEventListener("storage", onStorage);
    unsubscribeStorage = () => window.removeEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      unsubscribeStorage?.();
      unsubscribeStorage = null;
    }
  };
}

export function useThreadMute(ref: ScopedThreadRef | null): ThreadMuteLevel | null {
  const key = ref === null ? null : scopedThreadKey(ref);
  return useSyncExternalStore(subscribeThreadMutes, () =>
    key === null ? null : (load()[key]?.level ?? null),
  );
}

export function useThreadMutes(): ThreadMutes {
  return useSyncExternalStore(subscribeThreadMutes, readThreadMutes, readThreadMutes);
}

export function useMutedThreadCount(): number {
  return useSyncExternalStore(subscribeThreadMutes, readMutedThreadCount);
}
