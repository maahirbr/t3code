import { useSyncExternalStore } from "react";

export const MOCHA_BRAND_VARIANTS = [
  "paw",
  "ears",
  "bandbank",
  "waveset",
  "encoder",
  "corridor",
] as const;
export type MochaBrandVariant = (typeof MOCHA_BRAND_VARIANTS)[number];
export type MochaBrand = { readonly variant: MochaBrandVariant; readonly label: string };

export const MOCHA_BRAND_STORAGE_KEY = "mocha:brand:v1";
export const MOCHA_BRAND_LABEL_MAX = 16;
// oxlint-disable-next-line t3code/no-untranslated-copy -- product name, a user-editable wordmark
export const DEFAULT_MOCHA_BRAND: MochaBrand = { variant: "paw", label: "Mocha" };

export function sanitizeMochaBrandLabel(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_MOCHA_BRAND.label;
  const label = raw.trim().slice(0, MOCHA_BRAND_LABEL_MAX).trim();
  return label === "" ? DEFAULT_MOCHA_BRAND.label : label;
}

function parse(raw: string | null): MochaBrand {
  if (raw === null) return DEFAULT_MOCHA_BRAND;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_MOCHA_BRAND;
    const { variant, label } = value as Record<string, unknown>;
    return {
      // Retired marks (monogram, prism, bracket) and unknown values fall back to the default.
      variant:
        MOCHA_BRAND_VARIANTS.find((known) => known === variant) ?? DEFAULT_MOCHA_BRAND.variant,
      label: sanitizeMochaBrandLabel(label),
    };
  } catch {
    return DEFAULT_MOCHA_BRAND;
  }
}

const listeners = new Set<() => void>();
let brand: MochaBrand | null = null;

function load(): MochaBrand {
  try {
    return parse(window.localStorage.getItem(MOCHA_BRAND_STORAGE_KEY));
  } catch {
    return DEFAULT_MOCHA_BRAND;
  }
}

export function readMochaBrand(): MochaBrand {
  brand ??= typeof window === "undefined" ? DEFAULT_MOCHA_BRAND : load();
  return brand;
}

function write(next: MochaBrand) {
  const current = readMochaBrand();
  try {
    window.localStorage.setItem(MOCHA_BRAND_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  if (next.variant === current.variant && next.label === current.label) return;
  brand = next;
  for (const listener of listeners) listener();
}

export function setMochaBrandVariant(variant: MochaBrandVariant): void {
  write({ ...readMochaBrand(), variant });
}

export function setMochaBrandLabel(label: string): void {
  write({ ...readMochaBrand(), label: sanitizeMochaBrandLabel(label) });
}

export function resetMochaBrand(): void {
  write(DEFAULT_MOCHA_BRAND);
}

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_BRAND_STORAGE_KEY && event.key !== null) return;
  const before = brand;
  const next = load();
  if (next.variant === before?.variant && next.label === before.label) return;
  brand = next;
  for (const listener of listeners) listener();
}

/** Follows other tabs while anything is subscribed. */
export function subscribeMochaBrand(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useMochaBrand(): MochaBrand {
  return useSyncExternalStore(subscribeMochaBrand, readMochaBrand, () => DEFAULT_MOCHA_BRAND);
}
