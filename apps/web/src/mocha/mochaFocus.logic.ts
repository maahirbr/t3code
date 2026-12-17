import type { ThreadMuteEntry, ThreadMutes } from "./threadMute";

/** What Focus changed when it turned on, so turning it off can put back exactly that. */
export interface FocusTunnel {
  readonly projectKey: string;
  /** The opening window's scope; each window keeps its own in sessionStorage and prefers that. */
  readonly scopeBefore: ReadonlyArray<string>;
  /** The mute each thread had before Focus, keyed by thread; null means it had none. */
  readonly muted: Readonly<Record<string, ThreadMuteEntry | null>>;
  /** The `setAt` Focus wrote, so a mute the user set by hand since is told apart. */
  readonly stamp: string;
}

export interface FocusState {
  readonly on: boolean;
  readonly tunnel: FocusTunnel | null;
}

export const FOCUS_OFF: FocusState = { on: false, tunnel: null };

export interface FocusThread {
  readonly key: string;
  /** `environmentId:projectId`, as sidebar groups list their members. */
  readonly projectRef: string;
  readonly lastVisitedAt: number;
  readonly createdAt: number;
}

export interface FocusProjectGroup {
  readonly projectKey: string;
  readonly memberRefs: ReadonlyArray<string>;
}

/** The open thread's project, else the last opened one; null when there is none. */
export function pickFocusProject(
  openProjectRef: string | null,
  threads: ReadonlyArray<FocusThread>,
  groups: ReadonlyArray<FocusProjectGroup>,
): FocusProjectGroup | null {
  let anchor = openProjectRef;
  if (anchor === null) {
    let latest = Number.NEGATIVE_INFINITY;
    for (const thread of threads) {
      if (thread.lastVisitedAt > latest) {
        latest = thread.lastVisitedAt;
        anchor = thread.projectRef;
      }
    }
  }
  if (anchor === null) return null;
  return groups.find((group) => group.memberRefs.includes(anchor)) ?? null;
}

/** `until-done` and `all` hold back at least what `until-needs-me` does. */
function alreadyQuiet(entry: ThreadMuteEntry | null): boolean {
  return entry !== null && entry.level !== "sound";
}

/**
 * Mutes every thread outside `group` to `until-needs-me`. A thread already at `until-needs-me`,
 * `until-done` or `all` is as quiet or quieter, so it is left alone and not recorded.
 */
export function openFocusTunnel(input: {
  readonly group: FocusProjectGroup;
  readonly threads: ReadonlyArray<FocusThread>;
  readonly mutes: ThreadMutes;
  readonly scopeKeys: ReadonlyArray<string>;
  readonly stamp: string;
}): { readonly tunnel: FocusTunnel; readonly mutes: ThreadMutes } {
  const inside = new Set(input.group.memberRefs);
  const next: Record<string, ThreadMuteEntry> = { ...input.mutes };
  const muted: Record<string, ThreadMuteEntry | null> = {};
  for (const thread of input.threads) {
    if (inside.has(thread.projectRef)) continue;
    const before = input.mutes[thread.key] ?? null;
    if (alreadyQuiet(before)) continue;
    muted[thread.key] = before;
    next[thread.key] = { level: "until-needs-me", setAt: input.stamp };
  }
  return {
    tunnel: {
      projectKey: input.group.projectKey,
      scopeBefore: [...input.scopeKeys],
      muted,
      stamp: input.stamp,
    },
    mutes: Object.keys(muted).length === 0 ? input.mutes : next,
  };
}

/** Puts back each mute Focus wrote that is still Focus's own; a mute the user changed stays. */
export function closeFocusMutes(mutes: ThreadMutes, tunnel: FocusTunnel): ThreadMutes {
  const next: Record<string, ThreadMuteEntry> = { ...mutes };
  let changed = false;
  for (const [key, before] of Object.entries(tunnel.muted)) {
    const current = mutes[key];
    if (current?.level !== "until-needs-me" || current.setAt !== tunnel.stamp) continue;
    changed = true;
    if (before === null) delete next[key];
    else next[key] = before;
  }
  return changed ? next : mutes;
}

/**
 * Mutes threads created outside `group` since Focus turned on, as opening the tunnel did for the
 * rest, and records them so turning Focus off restores them too. Null when there is none.
 */
export function extendFocusTunnel(input: {
  readonly tunnel: FocusTunnel;
  readonly group: FocusProjectGroup;
  readonly threads: ReadonlyArray<FocusThread>;
  readonly mutes: ThreadMutes;
}): { readonly tunnel: FocusTunnel; readonly mutes: ThreadMutes } | null {
  const { tunnel } = input;
  const openedAt = Date.parse(tunnel.stamp);
  const inside = new Set(input.group.memberRefs);
  const next: Record<string, ThreadMuteEntry> = { ...input.mutes };
  const muted: Record<string, ThreadMuteEntry | null> = { ...tunnel.muted };
  let changed = false;
  for (const thread of input.threads) {
    // A recorded thread was handled once; what the user did with it since stays theirs.
    if (!(thread.createdAt > openedAt) || inside.has(thread.projectRef) || thread.key in muted) {
      continue;
    }
    const before = input.mutes[thread.key] ?? null;
    if (alreadyQuiet(before)) continue;
    changed = true;
    muted[thread.key] = before;
    next[thread.key] = { level: "until-needs-me", setAt: tunnel.stamp };
  }
  return changed ? { tunnel: { ...tunnel, muted }, mutes: next } : null;
}

/**
 * The sidebar scope to restore: while it is still Focus's project or was cleared, else null
 * because the user moved it elsewhere.
 */
export function closeFocusScope(
  scopeKeys: ReadonlyArray<string>,
  tunnel: FocusTunnel,
  scopeBefore: ReadonlyArray<string> = tunnel.scopeBefore,
): ReadonlyArray<string> | null {
  const untouched =
    scopeKeys.length === 0 || (scopeKeys.length === 1 && scopeKeys[0] === tunnel.projectKey);
  return untouched ? scopeBefore : null;
}

export interface FocusChange {
  readonly state: FocusState;
  readonly mutes: ThreadMutes;
  /** The sidebar scope to set, or null to leave it. */
  readonly scope: ReadonlyArray<string> | null;
}

/**
 * What turning Focus on or off does, judged against the state storage holds now, so a second
 * window's stale "off" cannot open a second tunnel over the first. Null when Focus is already so.
 */
export function planFocusChange(
  stored: FocusState,
  on: boolean,
  now: {
    readonly mutes: ThreadMutes;
    readonly scopeKeys: ReadonlyArray<string>;
    readonly scopeBefore: ReadonlyArray<string> | null;
    readonly stamp: string;
    readonly pick: () => {
      readonly group: FocusProjectGroup;
      readonly threads: ReadonlyArray<FocusThread>;
    } | null;
  },
): FocusChange | null {
  if (on === stored.on) return null;
  if (!on) {
    const { tunnel } = stored;
    if (tunnel === null) return { state: FOCUS_OFF, mutes: now.mutes, scope: null };
    return {
      state: FOCUS_OFF,
      mutes: closeFocusMutes(now.mutes, tunnel),
      scope: closeFocusScope(now.scopeKeys, tunnel, now.scopeBefore ?? tunnel.scopeBefore),
    };
  }
  const picked = now.pick();
  if (picked === null) return { state: { on: true, tunnel: null }, mutes: now.mutes, scope: null };
  const opened = openFocusTunnel({
    ...picked,
    mutes: now.mutes,
    scopeKeys: now.scopeKeys,
    stamp: now.stamp,
  });
  return {
    state: { on: true, tunnel: opened.tunnel },
    mutes: opened.mutes,
    scope: [picked.group.projectKey],
  };
}

function isEntry(value: unknown): value is ThreadMuteEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "level" in value &&
    typeof value.level === "string" &&
    "setAt" in value &&
    typeof value.setAt === "string"
  );
}

function parseTunnel(value: unknown): FocusTunnel | null {
  if (typeof value !== "object" || value === null) return null;
  const { projectKey, scopeBefore, muted, stamp } = value as Record<string, unknown>;
  if (typeof projectKey !== "string" || typeof stamp !== "string") return null;
  if (!Array.isArray(scopeBefore) || !scopeBefore.every((key) => typeof key === "string")) {
    return null;
  }
  if (typeof muted !== "object" || muted === null) return null;
  const entries: Record<string, ThreadMuteEntry | null> = {};
  for (const [key, entry] of Object.entries(muted)) {
    if (entry === null || isEntry(entry)) entries[key] = entry;
  }
  return { projectKey, scopeBefore, muted: entries, stamp };
}

/** `"1"` is the pre-tunnel format: on, with nothing to restore. */
export function parseFocusState(raw: string | null): FocusState {
  if (raw === null) return FOCUS_OFF;
  if (raw === "1") return { on: true, tunnel: null };
  try {
    return { on: true, tunnel: parseTunnel(JSON.parse(raw)) };
  } catch {
    return { on: true, tunnel: null };
  }
}

export function serializeFocusState(state: FocusState): string | null {
  if (!state.on) return null;
  return state.tunnel === null ? "1" : JSON.stringify(state.tunnel);
}
