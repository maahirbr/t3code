import { useSyncExternalStore } from "react";

/** `null` is auto: the smart Neon + Fable lanes. A list pins those detail row keys instead. */
export type PinnedQuotaKeys = readonly string[] | null;

export const PINNED_QUOTA_STORAGE_KEY = "mocha:quota-pinned:v1";

const listeners = new Set<() => void>();
let pinned: PinnedQuotaKeys = null;
let lastRaw: string | null | undefined;

function parse(raw: string | null): PinnedQuotaKeys {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return null;
    return saved.filter((key): key is string => typeof key === "string");
  } catch {
    return null;
  }
}

/** Reads localStorage only when its text changed, so snapshots stay stable for React. */
function load(): PinnedQuotaKeys {
  if (typeof window === "undefined") return pinned;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PINNED_QUOTA_STORAGE_KEY);
  } catch {
    return pinned;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    pinned = parse(raw);
  }
  return pinned;
}

function emit() {
  for (const listener of listeners) listener();
}

function save(next: PinnedQuotaKeys) {
  pinned = next;
  try {
    const raw = next === null ? null : JSON.stringify(next);
    if (raw === null) window.localStorage.removeItem(PINNED_QUOTA_STORAGE_KEY);
    else window.localStorage.setItem(PINNED_QUOTA_STORAGE_KEY, raw);
    lastRaw = raw;
  } catch {}
  emit();
}

export function readPinnedQuotaKeys(): PinnedQuotaKeys {
  return load();
}

/**
 * In auto mode the first toggle starts from the lanes on screen, so pinning one more row adds it
 * beside the defaults. Saved keys for limits that are missing right now are kept.
 */
export function togglePinnedQuotaKey(
  key: string,
  availableDetails: readonly { readonly key: string }[],
  currentDefaultKeys: readonly string[],
): void {
  if (!availableDetails.some((row) => row.key === key)) return;
  const base = load() ?? currentDefaultKeys;
  save(base.includes(key) ? base.filter((pinnedKey) => pinnedKey !== key) : [...base, key]);
}

export function resetPinnedQuotaKeys(): void {
  if (load() === null) return;
  save(null);
}

let unsubscribeStorage: (() => void) | null = null;

/** Also hears other tabs, which share the same localStorage. */
export function subscribePinnedQuotaKeys(listener: () => void): () => void {
  listeners.add(listener);
  if (unsubscribeStorage === null && typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PINNED_QUOTA_STORAGE_KEY && event.key !== null) return;
      const before = pinned;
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

export function usePinnedQuotaKeys(): PinnedQuotaKeys {
  return useSyncExternalStore(subscribePinnedQuotaKeys, readPinnedQuotaKeys, () => null);
}
