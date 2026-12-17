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
import { useUiStateStore } from "../uiStateStore";
import {
  closeFocusMutes,
  closeFocusScope,
  FOCUS_OFF,
  openFocusTunnel,
  parseFocusState,
  pickFocusProject,
  serializeFocusState,
  type FocusState,
  type FocusTunnel,
} from "./mochaFocus.logic";
import { readThreadMutes, replaceThreadMutes } from "./threadMute";

export const MOCHA_FOCUS_STORAGE_KEY = "mocha:focus:v1";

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

function applyToDocument(on: boolean) {
  if (typeof document === "undefined") return;
  if (on) document.documentElement.dataset.mochaFocus = "";
  else delete document.documentElement.dataset.mochaFocus;
}

/** The thread the user last opened in this window; Focus narrows to its project. */
export function noteMochaFocusThread(ref: ScopedThreadRef | null): void {
  if (ref !== null) lastOpenThread = ref;
}

function tunnelIn(): FocusTunnel | null {
  const settings = selectProjectGroupingSettings(getClientSettings());
  const groups = buildSidebarProjectSnapshots({
    projects: appAtomRegistry.get(environmentProjects.projectsAtom),
    settings,
    groupScratchProjects: true,
    primaryEnvironmentId: appAtomRegistry.get(primaryEnvironmentIdAtom),
    resolveEnvironmentLabel: () => null,
  }).map((group) => ({
    projectKey: group.projectKey,
    memberRefs: group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
  }));
  const threads = appAtomRegistry
    .get(environmentThreadShells.quietThreadShellsAtom)
    .map((shell) => ({
      key: scopedThreadKey({ environmentId: shell.environmentId, threadId: shell.id }),
      projectRef: `${shell.environmentId}:${shell.projectId}`,
      lastVisitedAt: shell.lastVisitedAt
        ? Date.parse(shell.lastVisitedAt)
        : Number.NEGATIVE_INFINITY,
    }));
  const open =
    lastOpenThread === null
      ? null
      : appAtomRegistry.get(environmentThreadShells.quietThreadShellAtom(lastOpenThread));
  const group = pickFocusProject(
    open ? `${open.environmentId}:${open.projectId}` : null,
    threads,
    groups,
  );
  if (group === null) return null;
  const ui = useUiStateStore.getState();
  const result = openFocusTunnel({
    group,
    threads,
    mutes: readThreadMutes(),
    scopeKeys: ui.sidebarProjectScopeKeys,
    stamp: new Date().toISOString(),
  });
  replaceThreadMutes(result.mutes);
  ui.setSidebarProjectScopeKeys([group.projectKey]);
  return result.tunnel;
}

/** Every window narrows and restores its own sidebar; mutes live in shared storage. */
function syncSidebar(next: FocusState, before: FocusState) {
  const ui = useUiStateStore.getState();
  if (next.tunnel !== null) {
    ui.setSidebarProjectScopeKeys([next.tunnel.projectKey]);
  } else if (before.tunnel !== null) {
    const restore = closeFocusScope(ui.sidebarProjectScopeKeys, before.tunnel);
    if (restore !== null) ui.setSidebarProjectScopeKeys(restore);
  }
}

function commit(next: FocusState) {
  const raw = serializeFocusState(next);
  try {
    if (raw === null) window.localStorage.removeItem(MOCHA_FOCUS_STORAGE_KEY);
    else window.localStorage.setItem(MOCHA_FOCUS_STORAGE_KEY, raw);
  } catch {}
  state = next;
  applyToDocument(next.on);
  for (const listener of listeners) listener();
}

/**
 * On: narrows the sidebar to the current project, mutes every other thread, and hides unread
 * dots. Off: restores what Focus changed and the user has not changed since.
 */
export function setMochaFocus(next: boolean): void {
  const before = readState();
  if (next === before.on) return;
  if (next) {
    commit({ on: true, tunnel: tunnelIn() });
    return;
  }
  if (before.tunnel !== null) {
    replaceThreadMutes(closeFocusMutes(readThreadMutes(), before.tunnel));
    syncSidebar(FOCUS_OFF, before);
  }
  commit(FOCUS_OFF);
}

export function toggleMochaFocus(): void {
  setMochaFocus(!read());
}

function onStorage(event: StorageEvent) {
  if (event.key !== MOCHA_FOCUS_STORAGE_KEY && event.key !== null) return;
  const before = readState();
  state = null;
  const next = readState();
  if (next.on === before.on) return;
  syncSidebar(next, before);
  applyToDocument(next.on);
  for (const listener of listeners) listener();
}

/** Stamps `html[data-mocha-focus]` and follows Focus turned on or off in other windows. */
export function initMochaFocus(): () => void {
  if (typeof window === "undefined") return () => {};
  applyToDocument(read());
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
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
