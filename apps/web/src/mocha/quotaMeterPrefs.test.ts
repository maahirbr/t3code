import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:quota-pinned:v1";
const NEON_5H = "antigravity:session:gemini-5h";
const NEON_WEEKLY = "antigravity:weekly:gemini-weekly";
const CLAUDE_WEEKLY = "claudeAgent:weekly:seven_day";
const DETAILS = [NEON_5H, NEON_WEEKLY, CLAUDE_WEEKLY].map((key) => ({ key }));
const DEFAULTS = [NEON_WEEKLY, CLAUDE_WEEKLY];

let store: Map<string, string>;
let storageListeners: Array<(event: { key: string | null }) => void>;

beforeEach(() => {
  vi.resetModules();
  store = new Map();
  storageListeners = [];
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    addEventListener: (_type: string, listener: (event: { key: string | null }) => void) =>
      storageListeners.push(listener),
    removeEventListener: () => {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("quotaMeterPrefs", () => {
  it("defaults to auto and ignores malformed saved values", async () => {
    store.set(KEY, '{"not":"a list"}');
    const prefs = await import("./quotaMeterPrefs");
    expect(prefs.readPinnedQuotaKeys()).toBeNull();
  });

  it("seeds the first toggle from the auto lanes so an extra row is added", async () => {
    const prefs = await import("./quotaMeterPrefs");
    prefs.togglePinnedQuotaKey(NEON_5H, DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual([NEON_WEEKLY, CLAUDE_WEEKLY, NEON_5H]);
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual([NEON_WEEKLY, CLAUDE_WEEKLY, NEON_5H]);
  });

  it("removes only the clicked default on the first toggle", async () => {
    const prefs = await import("./quotaMeterPrefs");
    prefs.togglePinnedQuotaKey(CLAUDE_WEEKLY, DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual([NEON_WEEKLY]);
  });

  it("can unpin every row, then reset back to auto", async () => {
    const prefs = await import("./quotaMeterPrefs");
    prefs.togglePinnedQuotaKey(NEON_WEEKLY, DETAILS, DEFAULTS);
    prefs.togglePinnedQuotaKey(CLAUDE_WEEKLY, DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual([]);
    prefs.togglePinnedQuotaKey(NEON_5H, DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual([NEON_5H]);
    prefs.resetPinnedQuotaKeys();
    expect(prefs.readPinnedQuotaKeys()).toBeNull();
    expect(store.has(KEY)).toBe(false);
  });

  it("ignores toggles for rows that are not on screen and keeps saved stale keys", async () => {
    store.set(KEY, JSON.stringify(["gone:weekly:x"]));
    const prefs = await import("./quotaMeterPrefs");
    prefs.togglePinnedQuotaKey("unknown", DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual(["gone:weekly:x"]);
    prefs.togglePinnedQuotaKey(NEON_5H, DETAILS, DEFAULTS);
    expect(prefs.readPinnedQuotaKeys()).toEqual(["gone:weekly:x", NEON_5H]);
  });

  it("follows other tabs through the storage event", async () => {
    const prefs = await import("./quotaMeterPrefs");
    const listener = vi.fn();
    const unsubscribe = prefs.subscribePinnedQuotaKeys(listener);
    store.set(KEY, JSON.stringify([NEON_5H]));
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(prefs.readPinnedQuotaKeys()).toEqual([NEON_5H]);
    for (const onStorage of storageListeners) onStorage({ key: "other" });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
