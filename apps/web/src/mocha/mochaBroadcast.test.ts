import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";

import * as settings from "../hooks/useSettings";
import {
  initMochaBroadcast,
  readMochaBroadcast,
  subscribeMochaBroadcast,
  toggleMochaBroadcast,
} from "./mochaBroadcast";

const OLD_KEY = "mocha:broadcast:v1";
let store: Map<string, string>;
let stamped: boolean;

beforeEach(() => {
  store = new Map();
  stamped = false;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal("document", {
    documentElement: {
      toggleAttribute: (_name: string, on: boolean) => {
        stamped = on;
      },
    },
  });
});

afterEach(() => {
  settings.__resetClientSettingsPersistenceForTests();
  vi.unstubAllGlobals();
});

describe("mochaBroadcast", () => {
  it("masks until settings load, then follows T3 Code's own switch", () => {
    expect(readMochaBroadcast()).toBe(true);
    settings.__setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    const stop = initMochaBroadcast();
    const listener = vi.fn();
    const unsubscribe = subscribeMochaBroadcast(listener);
    expect(stamped).toBe(false);

    expect(toggleMochaBroadcast()).toBe(true);
    expect(settings.getClientSettings().broadcastMode).toBe(true);
    expect(stamped).toBe(true);
    expect(listener).toHaveBeenCalled();

    expect(toggleMochaBroadcast()).toBe(false);
    expect(stamped).toBe(false);
    unsubscribe();
    stop();
  });

  it("carries over a switch that an older Mocha left on", async () => {
    settings.__setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    store.set(OLD_KEY, "1");
    const stop = initMochaBroadcast();
    await vi.waitFor(() => expect(store.has(OLD_KEY)).toBe(false));
    expect(readMochaBroadcast()).toBe(true);
    stop();
  });

  it("keeps every mask on, and the old switch, when the save fails", async () => {
    settings.__setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    store.set(OLD_KEY, "1");
    const save = vi
      .spyOn(settings, "persistClientSettingsUpdate")
      .mockRejectedValue(new Error("disk full"));
    const stop = initMochaBroadcast();
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(settings.getClientSettings().broadcastMode).toBe(true);
    expect(stamped).toBe(true);
    expect(store.has(OLD_KEY)).toBe(true);
    stop();
    save.mockRestore();
  });
});
