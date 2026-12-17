import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import { getClientSettings } from "../hooks/useSettings";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { buildSidebarProjectSnapshots } from "../sidebarProjectGrouping";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { environmentProjects } from "../state/projects";
import { environmentThreadShells } from "../state/threads";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { useUiStateStore } from "../uiStateStore";
import {
  closeFocusScope,
  extendFocusTunnel,
  FOCUS_OFF,
  parseFocusState,
  pickFocusProject,
  planFocusChange,
  serializeFocusState,
  type FocusProjectGroup,
  type FocusState,
  type FocusThread,
  type FocusTunnel,
} from "./mochaFocus.logic";
import { readThreadMutes, replaceThreadMutes } from "./threadMute";

export const MOCHA_FOCUS_STORAGE_KEY = "mocha:focus:v1";
/** sessionStorage, so each window restores its own sidebar scope, across reloads too. */
const SCOPE_BEFORE_KEY = "mocha:focus:scope-before:v1";

const listeners = new Set<() => void>();
let state: FocusState | null = null;
let lastOpenThread: ScopedThreadRef | null = null;

function readState(): FocusState {
  if (state !== null) return state;
  try {
    state = parseFocusState(window.localStorage.getItem(MOCHA_FOCUS_STORAGE_KEY));
  } catch {
    state = FOCUS_OFF;
  }
  return state;
}

function read(): boolean {
  return readState().on;
}

/** True while a Focus tunnel narrows the sidebar: notifications then ignore that scope. */
export function isMochaFocusTunnelOn(): boolean {
  return readState().tunnel !== null;
}

function applyToDocument(on: boolean) {
  if (typeof document === "undefined") return;
  if (on) document.documentElement.dataset.mochaFocus = "";
  else delete document.documentElement.dataset.mochaFocus;
}

/** The thread the user last opened in this window; Focus narrows to its project. */
export function noteMochaFocusThread(ref: ScopedThreadRef | null): void {
  if (ref !== null) lastOpenThread = ref;
}

function readScopeBefore(): ReadonlyArray<string> | null {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(SCOPE_BEFORE_KEY) ?? "null");
    return Array.isArray(saved) && saved.every((key) => typeof key === "string") ? saved : null;
  } catch {
    return null;
  }
}

function writeScopeBefore(keys: ReadonlyArray<string> | null) {
  try {
    if (keys === null) window.sessionStorage.removeItem(SCOPE_BEFORE_KEY);
    else window.sessionStorage.setItem(SCOPE_BEFORE_KEY, JSON.stringify(keys));
  } catch {}
}

function focusGroups(): Array<FocusProjectGroup> {
  return buildSidebarProjectSnapshots({
    projects: appAtomRegistry.get(environmentProjects.projectsAtom),
    settings: selectProjectGroupingSettings(getClientSettings()),
    groupScratchProjects: true,
    primaryEnvironmentId: appAtomRegistry.get(primaryEnvironmentIdAtom),
    resolveEnvironmentLabel: () => null,
  }).map((group) => ({
    projectKey: group.projectKey,
    memberRefs: group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
  }));
}

function focusThreads(): Array<FocusThread> {
  const time = (iso: string | null | undefined) => {
    const parsed = iso ? Date.parse(iso) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
  };
  return appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom).map((shell) => ({
    key: scopedThreadKey({ environmentId: shell.environmentId, threadId: shell.id }),
    projectRef: `${shell.environmentId}:${shell.projectId}`,
    lastVisitedAt: time(shell.lastVisitedAt),
    createdAt: time(shell.createdAt),
  }));
}

function pickTunnelProject() {
  const groups = focusGroups();
  const threads = focusThreads();
  const open =
    lastOpenThread === null
      ? null
      : appAtomRegistry.get(environmentThreadShells.quietThreadShellAtom(lastOpenThread));
  const group = pickFocusProject(
    open ? `${open.environmentId}:${open.projectId}` : null,
    threads,
    groups,
  );
  return group === null ? null : { group, threads };
}

function setScope(keys: ReadonlyArray<string>) {
  // A multi-selection can hold threads the new scope hides.
  useThreadSelectionStore.getState().clearSelection();
  useUiStateStore.getState().setSidebarProjectScopeKeys([...keys]);
}

/** Narrows this window's sidebar to the tunnel, saving its own scope first. */
function narrow(tunnel: FocusTunnel) {
  writeScopeBefore(useUiStateStore.getState().sidebarProjectScopeKeys);
  setScope([tunnel.projectKey]);
}

function widen(scope: ReadonlyArray<string> | null) {
  writeScopeBefore(null);
  if (scope !== null) setScope(scope);
}

function closeScopeFor(tunnel: FocusTunnel): ReadonlyArray<string> | null {
  return closeFocusScope(
    useUiStateStore.getState().sidebarProjectScopeKeys,
    tunnel,
    readScopeBefore() ?? tunnel.scopeBefore,
  );
}

function publish(next: FocusState) {
  state = next;
  applyToDocument(next.on);
  for (const listener of listeners) listener();
}

function commit(next: FocusState) {
  const raw = serializeFocusState(next);
  try {
    if (raw === null) window.localStorage.removeItem(MOCHA_FOCUS_STORAGE_KEY);
    else window.localStorage.setItem(MOCHA_FOCUS_STORAGE_KEY, raw);
  } catch {}
  publish(next);
}

/**
 * Rereads storage, which another window may have changed, and narrows or restores this window's
 * sidebar to match. Returns the fresh state.
 */
function refresh(): FocusState {
  const before = state;
  state = null;
  const next = readState();
  if (before === null) return next;
  const same = (a: FocusTunnel | null, b: FocusTunnel | null) => a?.stamp === b?.stamp;
  if (before.on === next.on && same(before.tunnel, next.tunnel)) return next;
  if (before.tunnel !== null && !same(before.tunnel, next.tunnel))
    widen(closeScopeFor(before.tunnel));
  if (next.tunnel !== null && !same(before.tunnel, next.tunnel)) narrow(next.tunnel);
  publish(next);
  return next;
}

/**
 * On: narrows the sidebar to the current project, mutes every other thread, and hides unread
 * dots. Off: restores what Focus changed and the user has not changed since.
 */
export function setMochaFocus(next: boolean): void {
  if (typeof window === "undefined") return;
  const stored = refresh();
  const ui = useUiStateStore.getState();
  const change = planFocusChange(stored, next, {
    mutes: readThreadMutes(),
    scopeKeys: ui.sidebarProjectScopeKeys,
    scopeBefore: readScopeBefore(),
    stamp: new Date().toISOString(),
    pick: pickTunnelProject,
  });
  if (change === null) return;
  // On: the restore record lands before the mutes it can undo. Both ways, Focus is committed
  // before the scope changes, since the scope change re-syncs notifications that read it.
  if (next) {
    commit(change.state);
    replaceThreadMutes(change.mutes);
    if (change.state.tunnel !== null) narrow(change.state.tunnel);
    return;
  }
  replaceThreadMutes(change.mutes);
  commit(change.state);
  if (stored.tunnel !== null) widen(change.scope);
}

export function toggleMochaFocus(): void {
  setMochaFocus(!read());
}

/** Gives threads created outside the project during Focus the same mute, recorded to restore. */
function muteNewThreads() {
  if (readState().tunnel === null) return;
  const { tunnel } = refresh();
  if (tunnel === null) return;
  const group = focusGroups().find((candidate) => candidate.projectKey === tunnel.projectKey);
  if (group === undefined) return;
  const extended = extendFocusTunnel({
    tunnel,
    group,
    threads: focusThreads(),
    mutes: readThreadMutes(),
  });
  if (extended === null) return;
  commit({ on: true, tunnel: extended.tunnel });
  replaceThreadMutes(extended.mutes);
}

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_FOCUS_STORAGE_KEY && event.key !== null) return;
  refresh();
}

/** Stamps `html[data-mocha-focus]` and follows Focus turned on or off in other windows. */
export function initMochaFocus(): () => void {
  if (typeof window === "undefined") return () => {};
  applyToDocument(read());
  window.addEventListener("storage", onStorage);
  const stopThreads = appAtomRegistry.subscribe(
    environmentThreadShells.quietThreadShellsAtom,
    muteNewThreads,
  );
  return () => {
    window.removeEventListener("storage", onStorage);
    stopThreads();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMochaFocus(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
