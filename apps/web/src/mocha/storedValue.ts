/**
 * One localStorage key as an external store. It parses only when the stored text changes, so
 * snapshots stay stable for React, and it also hears other tabs, which share the same storage.
 * `serialize` returning null removes the key.
 */
export function createStoredValue<T>(
  key: string,
  initial: T,
  parse: (raw: string | null) => T,
  serialize: (value: T) => string | null,
) {
  const listeners = new Set<() => void>();
  let value = initial;
  let lastRaw: string | null | undefined;
  let unsubscribeStorage: (() => void) | null = null;

  const read = (): T => {
    if (typeof window === "undefined") return value;
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return value;
    }
    if (raw !== lastRaw) {
      lastRaw = raw;
      value = parse(raw);
    }
    return value;
  };

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const write = (next: T): void => {
    value = next;
    try {
      const raw = serialize(next);
      if (raw === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, raw);
      lastRaw = raw;
    } catch {}
    emit();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (unsubscribeStorage === null && typeof window !== "undefined") {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key && event.key !== null) return;
        const before = value;
        if (read() !== before) emit();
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
  };

  return { read, write, subscribe };
}
