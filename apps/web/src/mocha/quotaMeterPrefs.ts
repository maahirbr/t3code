import { useSyncExternalStore } from "react";

import { createStoredValue } from "./storedValue";

/** `null` is auto: the smart Neon + Fable lanes. A list pins those detail row keys instead. */
export type PinnedQuotaKeys = readonly string[] | null;

export const PINNED_QUOTA_STORAGE_KEY = "mocha:quota-pinned:v1";

function parse(raw: string | null): PinnedQuotaKeys {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return null;
    return saved.filter((key): key is string => typeof key === "string");
  } catch {
    return null;
  }
}

const store = createStoredValue<PinnedQuotaKeys>(PINNED_QUOTA_STORAGE_KEY, null, parse, (next) =>
  next === null ? null : JSON.stringify(next),
);
const load = store.read;
const save = store.write;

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

export const subscribePinnedQuotaKeys = store.subscribe;

export function usePinnedQuotaKeys(): PinnedQuotaKeys {
  return useSyncExternalStore(subscribePinnedQuotaKeys, readPinnedQuotaKeys, () => null);
}
