import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:brand:v1";

let store: Map<string, string>;
let storageListeners: Set<(event: { key: string | null }) => void>;

beforeEach(() => {
  vi.resetModules();
  store = new Map();
  storageListeners = new Set();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
    addEventListener: (_type: string, listener: (event: { key: string | null }) => void) =>
      storageListeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { key: string | null }) => void) =>
      storageListeners.delete(listener),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mochaBrand", () => {
  it("defaults to the monogram mark with the MOCHA wordmark", async () => {
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "monogram", label: "MOCHA" });
  });

  it("switches variant, persists it and notifies once per change", async () => {
    const brand = await import("./mochaBrand");
    const listener = vi.fn();
    brand.subscribeMochaBrand(listener);

    brand.setMochaBrandVariant("prism");
    brand.setMochaBrandVariant("prism");
    expect(brand.readMochaBrand().variant).toBe("prism");
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ variant: "prism", label: "MOCHA" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("trims the label, caps it at 16 characters and falls back when blank", async () => {
    const brand = await import("./mochaBrand");
    brand.setMochaBrandLabel("  Desk  ");
    expect(brand.readMochaBrand().label).toBe("Desk");
    brand.setMochaBrandLabel("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(brand.readMochaBrand().label).toBe("ABCDEFGHIJKLMNOP");
    brand.setMochaBrandLabel("   ");
    expect(brand.readMochaBrand().label).toBe("MOCHA");
  });

  it("resets to the defaults", async () => {
    const brand = await import("./mochaBrand");
    brand.setMochaBrandVariant("bracket");
    brand.setMochaBrandLabel("STUDIO");
    brand.resetMochaBrand();
    expect(brand.readMochaBrand()).toEqual({ variant: "monogram", label: "MOCHA" });
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ variant: "monogram", label: "MOCHA" });
  });

  it.each([
    ["not json", "{oops"],
    ["a non-object", "42"],
    ["null", "null"],
  ])("recovers from %s in storage", async (_name, raw) => {
    store.set(KEY, raw);
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "monogram", label: "MOCHA" });
  });

  it("keeps the valid half of a partly malformed entry", async () => {
    store.set(KEY, JSON.stringify({ variant: "hexagon", label: "  CORE " }));
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "monogram", label: "CORE" });
  });

  it("follows another tab and stops listening after the last unsubscribe", async () => {
    const brand = await import("./mochaBrand");
    const listener = vi.fn();
    const unsubscribe = brand.subscribeMochaBrand(listener);

    store.set(KEY, JSON.stringify({ variant: "corridor", label: "DESK" }));
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(brand.readMochaBrand()).toEqual({ variant: "corridor", label: "DESK" });
    expect(listener).toHaveBeenCalledTimes(1);

    for (const onStorage of storageListeners) onStorage({ key: "other" });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(storageListeners.size).toBe(0);
  });
});
