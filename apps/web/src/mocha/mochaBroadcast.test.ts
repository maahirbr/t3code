import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:broadcast:v1";

let store: Map<string, string>;
let dataset: Record<string, string>;
let storageListeners: Array<(event: { key: string | null }) => void>;

beforeEach(() => {
  vi.resetModules();
  store = new Map();
  dataset = {};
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
  vi.stubGlobal("document", { documentElement: { dataset } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mochaBroadcast", () => {
  it("defaults to off without setting html[data-mocha-broadcast]", async () => {
    const mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    expect(mod.readMochaBroadcast()).toBe(false);
    expect("mochaBroadcast" in dataset).toBe(false);
  });

  it("restores saved on state and ignores unknown values", async () => {
    store.set(KEY, "1");
    let mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    expect(mod.readMochaBroadcast()).toBe(true);
    expect(dataset.mochaBroadcast).toBe("");

    vi.resetModules();
    store.set(KEY, "maybe");
    delete dataset.mochaBroadcast;
    mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    expect(mod.readMochaBroadcast()).toBe(false);
    expect("mochaBroadcast" in dataset).toBe(false);
  });

  it("toggles, persists, updates dataset attribute, and notifies once per change", async () => {
    const mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    const listener = vi.fn();
    const unsubscribe = mod.subscribeMochaBroadcast(listener);

    expect(mod.toggleMochaBroadcast()).toBe(true);
    expect(store.get(KEY)).toBe("1");
    expect(dataset.mochaBroadcast).toBe("");
    mod.setMochaBroadcast(true);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(mod.toggleMochaBroadcast()).toBe(false);
    expect(store.has(KEY)).toBe(false);
    expect("mochaBroadcast" in dataset).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("follows another tab through the storage event", async () => {
    const mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    const listener = vi.fn();
    mod.subscribeMochaBroadcast(listener);

    store.set(KEY, "1");
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(mod.readMochaBroadcast()).toBe(true);
    expect(dataset.mochaBroadcast).toBe("");
    expect(listener).toHaveBeenCalledTimes(1);

    for (const onStorage of storageListeners) onStorage({ key: "other" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("survives throwing localStorage", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("denied");
        },
        removeItem: () => {
          throw new Error("denied");
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const mod = await import("./mochaBroadcast");
    mod.initMochaBroadcast();
    expect(mod.readMochaBroadcast()).toBe(false);
    expect(mod.toggleMochaBroadcast()).toBe(true);
    expect(dataset.mochaBroadcast).toBe("");
  });
});
