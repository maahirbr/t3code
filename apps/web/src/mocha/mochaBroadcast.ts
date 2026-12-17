import { useSyncExternalStore } from "react";

import { redactSensitiveTextCached } from "./redact.logic";

export const MOCHA_BROADCAST_STORAGE_KEY = "mocha:broadcast:v1";

const listeners = new Set<() => void>();
let broadcast = false;

function parse(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function applyToDocument(next: boolean) {
  if (typeof document === "undefined") return;
  if (next) document.documentElement.dataset.mochaBroadcast = "";
  else delete document.documentElement.dataset.mochaBroadcast;
}

function load(): boolean {
  if (typeof window === "undefined") return broadcast;
  try {
    broadcast = parse(window.localStorage.getItem(MOCHA_BROADCAST_STORAGE_KEY));
  } catch {}
  return broadcast;
}

function emit() {
  for (const listener of listeners) listener();
}

export function readMochaBroadcast(): boolean {
  return broadcast;
}

export function setMochaBroadcast(next: boolean): void {
  try {
    if (next) window.localStorage.setItem(MOCHA_BROADCAST_STORAGE_KEY, "1");
    else window.localStorage.removeItem(MOCHA_BROADCAST_STORAGE_KEY);
  } catch {}
  applyToDocument(next);
  if (next === broadcast) return;
  broadcast = next;
  emit();
}

export function toggleMochaBroadcast(): boolean {
  const next = !broadcast;
  setMochaBroadcast(next);
  return next;
}

let unsubscribeStorage: (() => void) | null = null;

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_BROADCAST_STORAGE_KEY && event.key !== null) return;
  const before = broadcast;
  applyToDocument(load());
  if (broadcast !== before) emit();
}

/** Reads saved Broadcast state, stamps `html[data-mocha-broadcast]`, and follows other tabs. */
export function initMochaBroadcast(): () => void {
  applyToDocument(load());
  if (unsubscribeStorage === null && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    unsubscribeStorage = () => window.removeEventListener("storage", onStorage);
  }
  return () => {
    unsubscribeStorage?.();
    unsubscribeStorage = null;
  };
}

export function subscribeMochaBroadcast(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMochaBroadcast(): boolean {
  return useSyncExternalStore(subscribeMochaBroadcast, readMochaBroadcast, readMochaBroadcast);
}

/** Non-React read for text shown outside the tree (window titles, notifications). */
export function mochaBroadcastText(text: string): string {
  return broadcast ? redactSensitiveTextCached(text) : text;
}

/** Zero-cost passthrough when Broadcast is off; cached redaction when on. */
export function useMochaBroadcastText(text: string): string {
  return useMochaBroadcast() ? redactSensitiveTextCached(text) : text;
}
