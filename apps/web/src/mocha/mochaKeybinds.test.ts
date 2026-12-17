import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const KEY = "mocha:keybinds:v1";

let store: Map<string, string>;
let storageListeners: Set<(event: { key: string | null }) => void>;

function key(
  init: Partial<
    Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">
  >,
): KeyboardEvent {
  return {
    key: "",
    code: "",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  } as KeyboardEvent;
}

function fireStorage(eventKey: string | null) {
  for (const listener of storageListeners) listener({ key: eventKey });
}

beforeEach(() => {
  vi.resetModules();
  store = new Map();
  storageListeners = new Set();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, value: string) => store.set(k, value),
      removeItem: (k: string) => store.delete(k),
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

describe("mochaKeybinds store", () => {
  it("starts from the defaults", async () => {
    const kb = await import("./mochaKeybinds");
    const bindings = kb.getMochaKeybinds();
    expect(bindings).toEqual(kb.MOCHA_KEYBIND_DEFAULTS);
    expect(bindings.openHome).toBe("mod+alt+h");
    expect(bindings.help).toBe("?");
    expect(kb.isCustomKeybind(bindings, "settle")).toBe(false);
  });

  it("stores only overrides and reads them back", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.setMochaKeybind("settle", "x")).toBe(true);
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ settle: "x" });

    vi.resetModules();
    const fresh = await import("./mochaKeybinds");
    const bindings = fresh.getMochaKeybinds();
    expect(bindings.settle).toBe("x");
    expect(fresh.isCustomKeybind(bindings, "settle")).toBe(true);
  });

  it("falls back to defaults for malformed storage, field by field", async () => {
    store.set(KEY, "{not json");
    let kb = await import("./mochaKeybinds");
    expect(kb.getMochaKeybinds()).toEqual(kb.MOCHA_KEYBIND_DEFAULTS);

    vi.resetModules();
    store.set(
      KEY,
      JSON.stringify({ openHome: "h", toggleLook: 4, settle: "x", next: "hyper+j", bogus: "q" }),
    );
    kb = await import("./mochaKeybinds");
    const bindings = kb.getMochaKeybinds();
    expect(bindings.openHome).toBe("mod+alt+h");
    expect(bindings.toggleLook).toBe("mod+alt+l");
    expect(bindings.next).toBe("j");
    expect(bindings.settle).toBe("x");

    vi.resetModules();
    store.set(KEY, "[1,2]");
    kb = await import("./mochaKeybinds");
    expect(kb.getMochaKeybinds()).toEqual(kb.MOCHA_KEYBIND_DEFAULTS);
  });

  it("rejects a global spec with no modifier", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.setMochaKeybind("openHome", "h")).toBe(false);
    expect(kb.setMochaKeybind("openHome", "shift+h")).toBe(false);
    expect(kb.getMochaKeybinds().openHome).toBe("mod+alt+h");
    expect(store.has(KEY)).toBe(false);
  });

  it("reserves 1 to 9 for card options, so no Home key takes a digit", async () => {
    const kb = await import("./mochaKeybinds");
    for (const spec of ["1", "9", "shift+5"]) {
      expect(kb.isReservedHomeSpec(spec)).toBe(true);
      expect(kb.setMochaKeybind("approve", spec)).toBe(false);
    }
    expect(kb.isReservedHomeSpec("0")).toBe(false);
    expect(kb.isReservedHomeSpec("mod+alt+1")).toBe(false);
    expect(kb.setMochaKeybind("openHome", "mod+alt+1")).toBe(true);
    store.set(KEY, JSON.stringify({ settle: "3" }));
    vi.resetModules();
    const reloaded = await import("./mochaKeybinds");
    expect(reloaded.getMochaKeybinds().settle).toBe("s");
  });

  it("resets one binding, then all, and notifies only on change", async () => {
    const kb = await import("./mochaKeybinds");
    const listener = vi.fn();
    const unsubscribe = kb.subscribeMochaKeybinds(listener);
    kb.setMochaKeybind("settle", "x");
    kb.setMochaKeybind("openHome", "mod+alt+o");
    expect(listener).toHaveBeenCalledTimes(2);

    kb.resetMochaKeybind("settle");
    expect(kb.getMochaKeybinds().settle).toBe("s");
    expect(JSON.parse(store.get(KEY) ?? "null")).toEqual({ openHome: "mod+alt+o" });

    kb.resetAllMochaKeybinds();
    expect(kb.getMochaKeybinds()).toEqual(kb.MOCHA_KEYBIND_DEFAULTS);
    expect(store.has(KEY)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(4);

    kb.resetAllMochaKeybinds();
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it("follows another tab and drops the storage listener with the last subscriber", async () => {
    const kb = await import("./mochaKeybinds");
    const listener = vi.fn();
    const unsubscribe = kb.subscribeMochaKeybinds(listener);
    expect(storageListeners.size).toBe(1);

    store.set(KEY, JSON.stringify({ mute: "u" }));
    fireStorage(KEY);
    expect(kb.getMochaKeybinds().mute).toBe("u");
    expect(listener).toHaveBeenCalledTimes(1);

    fireStorage("other");
    fireStorage(KEY);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(storageListeners.size).toBe(0);
  });
});

describe("eventToKeySpec and matchesKeySpec", () => {
  it("reads macOS Option chords from event.code", async () => {
    const kb = await import("./mochaKeybinds");
    const optionH = key({ key: "˙", code: "KeyH", metaKey: true, altKey: true });
    expect(kb.eventToKeySpec(optionH, "global", true)).toBe("mod+alt+h");
    expect(kb.matchesKeySpec(optionH, "mod+alt+h", true)).toBe(true);
    const optionDigit = key({ key: "º", code: "Digit0", altKey: true });
    expect(kb.eventToKeySpec(optionDigit, "home", true)).toBe("alt+0");
  });

  it("reads Option+symbol from event.code and keeps its Shift", async () => {
    const kb = await import("./mochaKeybinds");
    const optionSlash = key({ key: "÷", code: "Slash", metaKey: true, altKey: true });
    expect(kb.eventToKeySpec(optionSlash, "global", true)).toBe("mod+alt+/");
    const optionShiftSlash = key({ key: "¿", code: "Slash", altKey: true, shiftKey: true });
    expect(kb.eventToKeySpec(optionShiftSlash, "home", true)).toBe("alt+shift+/");
  });

  it("maps Ctrl to mod off macOS and ignores Meta there", async () => {
    const kb = await import("./mochaKeybinds");
    const ctrlAltH = key({ key: "h", code: "KeyH", ctrlKey: true, altKey: true });
    expect(kb.eventToKeySpec(ctrlAltH, "global", false)).toBe("mod+alt+h");
    expect(kb.matchesKeySpec(ctrlAltH, "mod+alt+h", true)).toBe(false);
    expect(kb.eventToKeySpec(key({ key: "h", code: "KeyH", metaKey: true }), "global", false)).toBe(
      null,
    );
  });

  it("captures and matches Shift+/ as ?", async () => {
    const kb = await import("./mochaKeybinds");
    const question = key({ key: "?", code: "Slash", shiftKey: true });
    expect(kb.eventToKeySpec(question, "home", true)).toBe("?");
    expect(kb.matchesKeySpec(question, "?", true)).toBe(true);
    expect(kb.matchesKeySpec(key({ key: "/", code: "Slash" }), "?", true)).toBe(false);
  });

  it("keeps Shift on letters and named keys", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.eventToKeySpec(key({ key: "S", code: "KeyS", shiftKey: true }), "home", true)).toBe(
      "shift+s",
    );
    expect(kb.matchesKeySpec(key({ key: "S", code: "KeyS", shiftKey: true }), "s", true)).toBe(
      false,
    );
    expect(kb.eventToKeySpec(key({ key: "Enter", code: "Enter" }), "home", true)).toBe("enter");
  });

  it("rejects bare modifiers, Escape, and unmodified global keys", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.eventToKeySpec(key({ key: "Meta", metaKey: true }), "global", true)).toBe(null);
    expect(kb.eventToKeySpec(key({ key: "Shift", shiftKey: true }), "home", true)).toBe(null);
    expect(kb.eventToKeySpec(key({ key: "Escape" }), "home", true)).toBe(null);
    expect(kb.eventToKeySpec(key({ key: "h", code: "KeyH" }), "global", true)).toBe(null);
    expect(kb.eventToKeySpec(key({ key: "H", code: "KeyH", shiftKey: true }), "global", true)).toBe(
      null,
    );
    expect(kb.eventToKeySpec(key({ key: "h", code: "KeyH" }), "home", true)).toBe("h");
  });
});

describe("findKeybindConflict and formatKeySpec", () => {
  it("finds a clash only within the same scope", async () => {
    const kb = await import("./mochaKeybinds");
    const bindings = kb.getMochaKeybinds();
    expect(kb.findKeybindConflict(bindings, "settle", "j")).toBe("next");
    expect(kb.findKeybindConflict(bindings, "settle", "s")).toBe(null);
    expect(kb.findKeybindConflict(bindings, "openHome", "mod+alt+k")).toBe("openKeybinds");
    expect(kb.findKeybindConflict(bindings, "openHome", "k")).toBe(null);
  });

  it("formats for macOS and other platforms", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.formatKeySpec("mod+alt+h", true)).toBe("⌘⌥H");
    expect(kb.formatKeySpec("mod+alt+h", false)).toBe("Ctrl+Alt+H");
    expect(kb.formatKeySpec("enter", true)).toBe("↵");
    expect(kb.formatKeySpec("s", false)).toBe("S");
    expect(kb.formatKeySpec("?", true)).toBe("?");
    expect(kb.formatKeySpec("/", true)).toBe("/");
    expect(kb.formatKeySpec("shift+s", false)).toBe("Shift+S");
  });
});

describe("keybinds dialog bus", () => {
  it("opens and closes", async () => {
    const kb = await import("./mochaKeybinds");
    expect(kb.isMochaKeybindsOpen()).toBe(false);
    kb.openMochaKeybinds();
    expect(kb.isMochaKeybindsOpen()).toBe(true);
    kb.closeMochaKeybinds();
    expect(kb.isMochaKeybindsOpen()).toBe(false);
  });
});
