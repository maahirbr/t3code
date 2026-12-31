import { EVENT_CODE_SHORTCUT_KEYS, isMacPlatform } from "@t3tools/shared/keybindings";
import { useSyncExternalStore } from "react";

/**
 * Mocha's own shortcuts. Global chords run on every route and must carry a modifier; Home keys
 * only run on Mocha Home. Specs are `+`-joined tokens: `mod`, `ctrl`, `alt`, `shift`, then a key.
 */
export type MochaKeybindScope = "global" | "home";

export const MOCHA_KEYBIND_DEFAULTS = {
  openHome: "mod+alt+h",
  nextThread: "mod+alt+j",
  quickCapture: "mod+alt+c",
  openBeside: "mod+alt+o",
  toggleLook: "mod+alt+l",
  toggleBroadcast: "mod+alt+shift+b",
  toggleFocus: "mod+alt+shift+f",
  openKeybinds: "mod+alt+k",
  launch: "n",
  capture: "/",
  next: "j",
  prev: "k",
  open: "enter",
  approve: "a",
  batchApprove: "shift+a",
  decline: "d",
  editPlan: "e",
  reply: "r",
  settle: "s",
  mute: "m",
  undo: "u",
  remind: "t",
  help: "?",
} as const;

export type MochaKeybindId = keyof typeof MOCHA_KEYBIND_DEFAULTS;
export type MochaKeybinds = Readonly<Record<MochaKeybindId, string>>;

export const MOCHA_GLOBAL_KEYBINDS = [
  "openHome",
  "nextThread",
  "quickCapture",
  "openBeside",
  "toggleLook",
  "toggleBroadcast",
  "toggleFocus",
  "openKeybinds",
] as const satisfies ReadonlyArray<MochaKeybindId>;

export const MOCHA_HOME_KEYBINDS = [
  "launch",
  "capture",
  "next",
  "prev",
  "open",
  "approve",
  "batchApprove",
  "decline",
  "editPlan",
  "reply",
  "settle",
  "mute",
  "undo",
  "remind",
  "help",
] as const satisfies ReadonlyArray<MochaKeybindId>;

const GLOBAL_IDS: ReadonlySet<MochaKeybindId> = new Set(MOCHA_GLOBAL_KEYBINDS);

export function keybindScope(id: MochaKeybindId): MochaKeybindScope {
  return GLOBAL_IDS.has(id) ? "global" : "home";
}

const MOCHA_KEYBINDS_STORAGE_KEY = "mocha:keybinds:v1";

const MODIFIER_TOKENS = ["mod", "ctrl", "alt", "shift"] as const;
const MODIFIER_KEYS = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph", "CapsLock", "OS"]);
const IGNORED_KEYS = new Set(["Dead", "Unidentified", "Process"]);

export function defaultIsMac(): boolean {
  return typeof navigator !== "undefined" && isMacPlatform(navigator.platform);
}

function isAsciiWord(key: string): boolean {
  return /^[a-z0-9]$/.test(key);
}

/**
 * The base key of an event, and whether it came from the physical key. With a modifier held,
 * macOS Option rewrites `key` (⌥H is `˙`, ⌥/ is `÷`), so read `code`.
 */
function eventKeyName(event: KeyboardEvent): { key: string; physical: boolean } | null {
  if (event.altKey || event.metaKey || event.ctrlKey) {
    const letter = /^Key([A-Z])$/.exec(event.code ?? "");
    if (letter?.[1]) return { key: letter[1].toLowerCase(), physical: true };
    const digit = /^Digit([0-9])$/.exec(event.code ?? "");
    if (digit?.[1]) return { key: digit[1], physical: true };
  }
  // Only Option rewrites symbols; other layouts' Cmd+symbol keeps the printed key.
  const symbol = event.altKey && event.code ? EVENT_CODE_SHORTCUT_KEYS[event.code] : undefined;
  if (symbol !== undefined) return { key: symbol, physical: true };
  const key = event.key;
  if (!key || MODIFIER_KEYS.has(key) || IGNORED_KEYS.has(key)) return null;
  if (key === " ") return { key: "space", physical: false };
  if (key === "+") return { key: "plus", physical: false };
  return { key: key.toLowerCase(), physical: false };
}

/** Normalized spec for an event, or null for a bare modifier, Escape, or a global chord with no modifier. */
export function eventToKeySpec(
  event: KeyboardEvent,
  scope: MochaKeybindScope,
  isMac: boolean = defaultIsMac(),
): string | null {
  const name = eventKeyName(event);
  if (name === null || name.key === "escape") return null;
  const { key } = name;
  if (!isMac && event.metaKey) return null;
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const ctrl = isMac && event.ctrlKey;
  // A printed symbol such as `?` already says Shift was held; a key read from `code` does not.
  const shift = event.shiftKey && (name.physical || key.length > 1 || isAsciiWord(key));
  if (scope === "global" && !mod && !ctrl && !event.altKey) return null;
  const tokens: Array<string> = [];
  if (mod) tokens.push("mod");
  if (ctrl) tokens.push("ctrl");
  if (event.altKey) tokens.push("alt");
  if (shift) tokens.push("shift");
  tokens.push(key);
  return tokens.join("+");
}

export function matchesKeySpec(
  event: KeyboardEvent,
  spec: string,
  isMac: boolean = defaultIsMac(),
): boolean {
  return eventToKeySpec(event, "home", isMac) === spec;
}

/** `1` to `9`, bare or with Shift, pick options on a Home card, so no Home key may take them. */
export function isReservedHomeSpec(spec: string): boolean {
  return /^(?:shift\+)?[1-9]$/.test(spec);
}

function isValidSpec(spec: unknown, scope: MochaKeybindScope): spec is string {
  if (typeof spec !== "string" || spec === "") return false;
  const tokens = spec.split("+");
  const key = tokens.pop();
  if (!key || key === "escape") return false;
  if (!tokens.every((token) => (MODIFIER_TOKENS as ReadonlyArray<string>).includes(token))) {
    return false;
  }
  if (scope === "home") return !isReservedHomeSpec(spec);
  return tokens.some((token) => token !== "shift");
}

const MAC_SYMBOLS: Readonly<Record<string, string>> = {
  mod: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
};
const PC_NAMES: Readonly<Record<string, string>> = {
  mod: "Ctrl",
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
};
const KEY_NAMES: Readonly<Record<string, string>> = {
  enter: "↵",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  space: "Space",
  plus: "+",
  tab: "Tab",
  backspace: "⌫",
  delete: "Del",
};

export function formatKeySpec(spec: string, isMac: boolean = defaultIsMac()): string {
  const tokens = spec.split("+");
  const key = tokens.pop() ?? "";
  const keyLabel =
    KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1));
  if (isMac) return tokens.map((token) => MAC_SYMBOLS[token] ?? token).join("") + keyLabel;
  return [...tokens.map((token) => PC_NAMES[token] ?? token), keyLabel].join("+");
}

/** The other binding in the same scope that already uses `spec`, if any. */
export function findKeybindConflict(
  bindings: MochaKeybinds,
  actionId: MochaKeybindId,
  spec: string,
): MochaKeybindId | null {
  const scope = keybindScope(actionId);
  for (const id of Object.keys(MOCHA_KEYBIND_DEFAULTS) as Array<MochaKeybindId>) {
    if (id !== actionId && keybindScope(id) === scope && bindings[id] === spec) return id;
  }
  return null;
}

export function isCustomKeybind(bindings: MochaKeybinds, id: MochaKeybindId): boolean {
  return bindings[id] !== MOCHA_KEYBIND_DEFAULTS[id];
}

function parse(raw: string | null): MochaKeybinds {
  const next: Record<MochaKeybindId, string> = { ...MOCHA_KEYBIND_DEFAULTS };
  if (raw === null) return next;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return next;
  }
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return next;
  for (const id of Object.keys(next) as Array<MochaKeybindId>) {
    const value = (stored as Record<string, unknown>)[id];
    if (isValidSpec(value, keybindScope(id))) next[id] = value;
  }
  return next;
}

function load(): MochaKeybinds {
  if (typeof window === "undefined") return parse(null);
  try {
    return parse(window.localStorage.getItem(MOCHA_KEYBINDS_STORAGE_KEY));
  } catch {
    return parse(null);
  }
}

const listeners = new Set<() => void>();
let bindings: MochaKeybinds | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function sameBindings(a: MochaKeybinds, b: MochaKeybinds): boolean {
  return (Object.keys(MOCHA_KEYBIND_DEFAULTS) as Array<MochaKeybindId>).every(
    (id) => a[id] === b[id],
  );
}

function commit(next: MochaKeybinds) {
  const overrides: Partial<Record<MochaKeybindId, string>> = {};
  for (const id of Object.keys(next) as Array<MochaKeybindId>) {
    if (isCustomKeybind(next, id)) overrides[id] = next[id];
  }
  try {
    if (Object.keys(overrides).length === 0) {
      window.localStorage.removeItem(MOCHA_KEYBINDS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MOCHA_KEYBINDS_STORAGE_KEY, JSON.stringify(overrides));
    }
  } catch {}
  const before = getMochaKeybinds();
  bindings = next;
  if (!sameBindings(before, next)) emit();
}

export function getMochaKeybinds(): MochaKeybinds {
  bindings ??= load();
  return bindings;
}

/** Stores `spec` for `id`; a spec that is invalid for the action's scope is ignored. */
export function setMochaKeybind(id: MochaKeybindId, spec: string): boolean {
  if (!isValidSpec(spec, keybindScope(id))) return false;
  commit({ ...getMochaKeybinds(), [id]: spec });
  return true;
}

export function resetMochaKeybind(id: MochaKeybindId): void {
  commit({ ...getMochaKeybinds(), [id]: MOCHA_KEYBIND_DEFAULTS[id] });
}

export function resetAllMochaKeybinds(): void {
  commit({ ...MOCHA_KEYBIND_DEFAULTS });
}

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_KEYBINDS_STORAGE_KEY && event.key !== null) return;
  const before = getMochaKeybinds();
  const next = load();
  if (sameBindings(before, next)) return;
  bindings = next;
  emit();
}

export function subscribeMochaKeybinds(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    bindings = load();
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useMochaKeybinds(): MochaKeybinds {
  return useSyncExternalStore(subscribeMochaKeybinds, getMochaKeybinds, getMochaKeybinds);
}

const openListeners = new Set<() => void>();
let dialogOpen = false;

function setDialogOpen(next: boolean) {
  if (next === dialogOpen) return;
  dialogOpen = next;
  for (const listener of openListeners) listener();
}

export function openMochaKeybinds(): void {
  setDialogOpen(true);
}

export function closeMochaKeybinds(): void {
  setDialogOpen(false);
}

export function isMochaKeybindsOpen(): boolean {
  return dialogOpen;
}

function subscribeMochaKeybindsOpen(listener: () => void): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

export function useMochaKeybindsOpen(): boolean {
  return useSyncExternalStore(subscribeMochaKeybindsOpen, isMochaKeybindsOpen, isMochaKeybindsOpen);
}
