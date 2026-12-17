import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

import type {
  createThreadNotificationGate,
  ThreadNotificationKind,
} from "../components/ThreadNotificationCoordinator.logic";
import { clearThreadMute, readThreadMute } from "./threadMute";

interface ObserveOptions {
  readonly archived: boolean;
  readonly quiet: boolean;
  readonly snoozed: boolean;
}

/**
 * Folds the mute into the options `observe()` takes, so the gate marks suppressed alerts as
 * handled and unmuting never replays them. `until-done` stays out: its completion must reach
 * `threadMuteBlocks`, after the gate's background-wake grace, to end the mute.
 */
function withThreadMute(ref: ScopedThreadRef, options: ObserveOptions): ObserveOptions {
  const level = readThreadMute(ref);
  if (level === "all") return { ...options, archived: true };
  if (level === "until-needs-me") return { ...options, quiet: true };
  return options;
}

type NotificationGate = ReturnType<typeof createThreadNotificationGate<ThreadId>>;

export function withThreadMuteGate(
  environmentId: EnvironmentId,
  gate: NotificationGate,
): NotificationGate {
  return {
    ...gate,
    observe: (threadId, prior, next, options) =>
      gate.observe(threadId, prior, next, withThreadMute({ environmentId, threadId }, options)),
  };
}

/**
 * Whether the mute drops this notification, read when it presents so a grace timer that fires
 * after a mute change obeys the new level. The completion an `until-done` mute waits for ends it.
 */
export function threadMuteBlocks(ref: ScopedThreadRef, kind: ThreadNotificationKind): boolean {
  const level = readThreadMute(ref);
  if (level === "all") return true;
  if (kind === "input") return false;
  if (level === "until-done") {
    clearThreadMute(ref);
    return true;
  }
  return level === "until-needs-me";
}

export function threadMuteAllowsSound(environmentId: EnvironmentId, threadId: ThreadId): boolean {
  return readThreadMute({ environmentId, threadId }) !== "sound";
}

export function threadMutedAll(ref: ScopedThreadRef): boolean {
  return readThreadMute(ref) === "all";
}
