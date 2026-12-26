import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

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
 * handled and unmuting never replays them. The other levels wait for `threadMuteBlocks`: a
 * completion ends an `until-done` mute, and one that asks something passes `until-needs-me`.
 */
function withThreadMute(ref: ScopedThreadRef, options: ObserveOptions): ObserveOptions {
  return readThreadMute(ref) === "all" ? { ...options, archived: true } : options;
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
export function threadMuteBlocks(
  ref: ScopedThreadRef,
  kind: ThreadNotificationKind,
  asksQuestion: boolean,
): boolean {
  const level = readThreadMute(ref);
  if (level === "all") return true;
  if (kind === "input") return false;
  if (level === "until-done") {
    clearThreadMute(ref);
    return !asksQuestion;
  }
  return level === "until-needs-me" && !asksQuestion;
}

export function threadMuteAllowsSound(environmentId: EnvironmentId, threadId: ThreadId): boolean {
  return readThreadMute({ environmentId, threadId }) !== "sound";
}

export function threadMutedAll(ref: ScopedThreadRef): boolean {
  return readThreadMute(ref) === "all";
}
