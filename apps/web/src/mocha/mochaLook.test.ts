import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:look:v1";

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
    },
    addEventListener: (_type: string, listener: (event: { key: string | null }) => void) =>
      storageListeners.push(listener),
    removeEventListener: () => {},
  });
  vi.stubGlobal("document", {
    documentElement: { dataset, style: { setProperty: () => {} } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mochaLook", () => {
  it("defaults to mocha and stamps it on <html>", async () => {
    const look = await import("./mochaLook");
    look.initMochaLook();
    expect(look.readMochaLook()).toBe("mocha");
    expect(dataset.mochaLook).toBe("mocha");
  });

  it("ignores an unknown saved value", async () => {
    store.set(KEY, "neon");
    const look = await import("./mochaLook");
    look.initMochaLook();
    expect(look.readMochaLook()).toBe("mocha");
  });

  it("reads the old saved value as the Mocha look", async () => {
    store.set(KEY, "sim");
    const look = await import("./mochaLook");
    look.initMochaLook();
    expect(look.readMochaLook()).toBe("mocha");
    expect(dataset.mochaLook).toBe("mocha");
  });

  it("restores a saved t3 look", async () => {
    store.set(KEY, "t3");
    const look = await import("./mochaLook");
    look.initMochaLook();
    expect(look.readMochaLook()).toBe("t3");
    expect(dataset.mochaLook).toBe("t3");
  });

  it("toggles, persists, syncs the attribute and notifies once per change", async () => {
    const look = await import("./mochaLook");
    look.initMochaLook();
    const listener = vi.fn();
    const unsubscribe = look.subscribeMochaLook(listener);

    expect(look.toggleMochaLook()).toBe("t3");
    expect(store.get(KEY)).toBe("t3");
    expect(dataset.mochaLook).toBe("t3");
    look.setMochaLook("t3");
    expect(listener).toHaveBeenCalledTimes(1);

    expect(look.toggleMochaLook()).toBe("mocha");
    expect(dataset.mochaLook).toBe("mocha");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("follows another tab through the storage event", async () => {
    const look = await import("./mochaLook");
    look.initMochaLook();
    const listener = vi.fn();
    look.subscribeMochaLook(listener);

    store.set(KEY, "t3");
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(look.readMochaLook()).toBe("t3");
    expect(dataset.mochaLook).toBe("t3");
    expect(listener).toHaveBeenCalledTimes(1);

    for (const onStorage of storageListeners) onStorage({ key: "other" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
