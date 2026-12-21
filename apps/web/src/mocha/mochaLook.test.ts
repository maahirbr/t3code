import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:look:v1";
const SKIN_KEY = "mocha:skin:v1";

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
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() {
        return store.size;
      },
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

  it("persists look and skin, syncs the attributes and notifies once per change", async () => {
    const look = await import("./mochaLook");
    look.initMochaLook();
    const listener = vi.fn();
    const unsubscribe = look.subscribeMochaLook(listener);

    look.setMochaSkin("chrome");
    expect(store.get(SKIN_KEY)).toBe("chrome");
    // Chrome is the Mocha layout in another material, so components keep their Mocha branch.
    expect(dataset).toEqual({ mochaLook: "mocha", mochaSkin: "chrome" });
    expect(look.readMochaLook()).toBe("mocha");

    look.toggleMochaLook();
    expect(store.get(KEY)).toBe("t3");
    expect(dataset.mochaLook).toBe("t3");
    look.setMochaLook("t3");
    expect(listener).toHaveBeenCalledTimes(2);

    look.toggleMochaLook();
    expect(dataset).toEqual({ mochaLook: "mocha", mochaSkin: "chrome" });
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });

  it("reads Chrome saved under the look key, until a skin is picked", async () => {
    store.set(KEY, "chrome");
    const look = await import("./mochaLook");
    look.initMochaLook();
    expect(dataset).toEqual({ mochaLook: "mocha", mochaSkin: "chrome" });
    look.setMochaSkin("default");
    look.initMochaLook();
    expect(dataset).toEqual({ mochaLook: "mocha", mochaSkin: "default" });
  });

  it("restores a saved Ink skin and ignores an unknown one", async () => {
    const look = await import("./mochaLook");
    store.set(SKIN_KEY, "ink");
    look.initMochaLook();
    expect(dataset.mochaSkin).toBe("ink");
    store.set(SKIN_KEY, "brass");
    look.initMochaLook();
    expect(dataset.mochaSkin).toBe("default");
  });

  it("follows a skin picked in another tab", async () => {
    const look = await import("./mochaLook");
    look.initMochaLook();
    store.set(SKIN_KEY, "chrome");
    for (const onStorage of storageListeners) onStorage({ key: SKIN_KEY });
    expect(dataset.mochaSkin).toBe("chrome");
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

  it("gives a new browser the starter sections, and keeps every section where Mocha ran before", async () => {
    const look = await import("./mochaLook");
    const { HOME_HIDDEN_STORAGE_KEY, isStarterSet } = await import("./homeSections.logic");
    const hidden = () => JSON.parse(store.get(HOME_HIDDEN_STORAGE_KEY)!);
    look.initMochaLook();
    expect(isStarterSet(hidden())).toBe(true);

    store.clear();
    store.set(SKIN_KEY, "ink");
    look.initMochaLook();
    expect(hidden()).toEqual([]);

    store.set(HOME_HIDDEN_STORAGE_KEY, '["mail"]');
    look.initMochaLook();
    expect(hidden()).toEqual(["mail"]);
  });
});
