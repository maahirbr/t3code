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
  it("defaults to the paw mark with the Mocha wordmark", async () => {
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "paw", label: "Mocha" });
  });

  it("offers the six marks and round-trips each through storage", async () => {
    const brand = await import("./mochaBrand");
    expect(brand.MOCHA_BRAND_VARIANTS).toEqual([
      "paw",
      "ears",
      "bandbank",
      "waveset",
      "encoder",
      "corridor",
    ]);
    for (const variant of brand.MOCHA_BRAND_VARIANTS) {
      store.set(KEY, JSON.stringify({ variant, label: "Desk" }));
      vi.resetModules();
      const fresh = await import("./mochaBrand");
      expect(fresh.readMochaBrand()).toEqual({ variant, label: "Desk" });
    }
  });

  it.each(["monogram", "prism", "bracket", "hexagon"])(
    "moves a saved %s mark to the paw and keeps the custom label",
    async (variant) => {
      store.set(KEY, JSON.stringify({ variant, label: "  STUDIO " }));
      const brand = await import("./mochaBrand");
      expect(brand.readMochaBrand()).toEqual({ variant: "paw", label: "STUDIO" });
    },
  );

  it("switches variant, persists it and notifies once per change", async () => {
    const brand = await import("./mochaBrand");
    const listener = vi.fn();
    brand.subscribeMochaBrand(listener);

    brand.setMochaBrandVariant("encoder");
    brand.setMochaBrandVariant("encoder");
    expect(brand.readMochaBrand().variant).toBe("encoder");
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ variant: "encoder", label: "Mocha" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("trims the label, caps it at 16 characters and falls back when blank", async () => {
    const brand = await import("./mochaBrand");
    brand.setMochaBrandLabel("  Desk  ");
    expect(brand.readMochaBrand().label).toBe("Desk");
    brand.setMochaBrandLabel("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(brand.readMochaBrand().label).toBe("ABCDEFGHIJKLMNOP");
    brand.setMochaBrandLabel("   ");
    expect(brand.readMochaBrand().label).toBe("Mocha");
  });

  it("resets to the defaults", async () => {
    const brand = await import("./mochaBrand");
    brand.setMochaBrandVariant("waveset");
    brand.setMochaBrandLabel("Studio");
    brand.resetMochaBrand();
    expect(brand.readMochaBrand()).toEqual({ variant: "paw", label: "Mocha" });
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ variant: "paw", label: "Mocha" });
  });

  it.each([
    ["not json", "{oops"],
    ["a non-object", "42"],
    ["null", "null"],
  ])("recovers from %s in storage", async (_name, raw) => {
    store.set(KEY, raw);
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "paw", label: "Mocha" });
  });

  it("keeps the valid half of a partly malformed entry", async () => {
    store.set(KEY, JSON.stringify({ variant: "bandbank", label: 42 }));
    const brand = await import("./mochaBrand");
    expect(brand.readMochaBrand()).toEqual({ variant: "bandbank", label: "Mocha" });
  });

  it("follows another tab and stops listening after the last unsubscribe", async () => {
    const brand = await import("./mochaBrand");
    const listener = vi.fn();
    const unsubscribe = brand.subscribeMochaBrand(listener);

    store.set(KEY, JSON.stringify({ variant: "ears", label: "Desk" }));
    for (const onStorage of storageListeners) onStorage({ key: KEY });
    expect(brand.readMochaBrand()).toEqual({ variant: "ears", label: "Desk" });
    expect(listener).toHaveBeenCalledTimes(1);

    for (const onStorage of storageListeners) onStorage({ key: "other" });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(storageListeners.size).toBe(0);
  });
});
