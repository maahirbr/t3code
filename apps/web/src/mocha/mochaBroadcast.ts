import { useSyncExternalStore } from "react";

import {
  ensureClientSettingsHydrated,
  getClientSettings,
  isClientSettingsHydrated,
  persistClientSettingsUpdate,
  subscribeClientSettings,
  subscribeClientSettingsHydration,
  updateClientSettings,
} from "../hooks/useSettings";
import { redactSensitiveTextCached } from "./redact.logic";

/** Before T3 Code had its own Broadcast mode, Mocha saved the switch here. */
const OLD_STORAGE_KEY = "mocha:broadcast:v1";

/** True from start until the old switch is saved in T3 Code's setting, so nothing shows in between. */
let oldSwitchOn = false;

/**
 * T3 Code's own Broadcast setting. Its mask covers emails, addresses, keys and money in every
 * window; Mocha adds blurred panes and slots, and home paths in chat. On until settings load.
 */
export function readMochaBroadcast(): boolean {
  return oldSwitchOn || !isClientSettingsHydrated() || getClientSettings().broadcastMode;
}

export function setMochaBroadcast(next: boolean): void {
  oldSwitchOn = false;
  void updateClientSettings({ broadcastMode: next });
}

export function toggleMochaBroadcast(): boolean {
  const next = !readMochaBroadcast();
  setMochaBroadcast(next);
  return next;
}

export function subscribeMochaBroadcast(listener: () => void): () => void {
  const stops = [subscribeClientSettings(listener), subscribeClientSettingsHydration(listener)];
  return () => {
    for (const stop of stops) stop();
  };
}

function stampDocument() {
  document.documentElement.toggleAttribute("data-mocha-broadcast", readMochaBroadcast());
}

async function adoptOldSwitch() {
  try {
    const saved = window.localStorage.getItem(OLD_STORAGE_KEY);
    if (saved === null) return;
    oldSwitchOn = saved === "1" || saved === "true";
    if (oldSwitchOn) {
      await ensureClientSettingsHydrated();
      // Shows in memory at once, so T3 Code's own mask stays on even when the save fails.
      const saving = updateClientSettings({ broadcastMode: true });
      oldSwitchOn = false;
      await saving;
      // Saves again only to learn if it worked. A throw keeps the key, and the next start retries.
      await persistClientSettingsUpdate((current) => current);
    }
    window.localStorage.removeItem(OLD_STORAGE_KEY);
  } catch {}
}

/** Stamps `html[data-mocha-broadcast]` and keeps it in step with the setting. */
export function initMochaBroadcast(): () => void {
  void adoptOldSwitch();
  stampDocument();
  return subscribeMochaBroadcast(stampDocument);
}

export function useMochaBroadcast(): boolean {
  return useSyncExternalStore(subscribeMochaBroadcast, readMochaBroadcast, readMochaBroadcast);
}

/** Non-React read for text shown outside the tree (window titles, notifications). */
export function mochaBroadcastText(text: string): string {
  return readMochaBroadcast() ? redactSensitiveTextCached(text) : text;
}

/** Zero-cost passthrough when Broadcast is off; cached redaction when on. */
export function useMochaBroadcastText(text: string): string {
  return useMochaBroadcast() ? redactSensitiveTextCached(text) : text;
}
