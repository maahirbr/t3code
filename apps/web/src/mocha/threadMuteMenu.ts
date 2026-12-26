import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import {
  clearThreadMute,
  readThreadMute,
  setThreadMute,
  THREAD_MUTE_LEVELS,
  type ThreadMuteLevel,
} from "./threadMute";

export type ThreadMuteMenuId = "mute" | `mute:${ThreadMuteLevel}` | "unmute";

export function threadMuteLevelLabel(level: ThreadMuteLevel, resolve: MessageResolver) {
  switch (level) {
    case "sound":
      return resolve(msg("Sound only"));
    case "until-needs-me":
      return resolve(msg("Until it needs me"));
    case "until-done":
      return resolve(msg("Until it finishes"));
    case "all":
      return resolve(msg({ context: "mute every notification from a thread" })`Everything`);
  }
}

/** The muted row's tooltip and accessible name. */
export function threadMuteStatusLabel(level: ThreadMuteLevel, resolve: MessageResolver) {
  switch (level) {
    case "sound":
      return resolve(msg("Muted: sound only"));
    case "until-needs-me":
      return resolve(msg("Muted: alerts only when it needs you"));
    case "until-done":
      return resolve(msg("Muted until it finishes"));
    case "all":
      return resolve(msg("Muted: every notification"));
  }
}

/** Adds the Mute submenu after Snooze (or Wake), or at the end when the thread has neither. */
export function withThreadMuteMenu<T extends string>(
  items: ReadonlyArray<ContextMenuItem<T>>,
  ref: ScopedThreadRef,
  resolve: MessageResolver,
): Array<ContextMenuItem<T | ThreadMuteMenuId>> {
  const active = readThreadMute(ref);
  const mute: ContextMenuItem<ThreadMuteMenuId> = {
    id: "mute",
    label: resolve(msg({ context: "verb, silence a thread's notifications" })`Mute`),
    children: [
      ...THREAD_MUTE_LEVELS.map((level) => ({
        id: `mute:${level}` as const,
        label: threadMuteLevelLabel(level, resolve),
        checked: active === level,
      })),
      ...(active === null
        ? []
        : [
            {
              id: "unmute" as const,
              label: resolve(msg("Unmute")),
              separatorBefore: true,
            },
          ]),
    ],
  };
  const index = items.findIndex((item) => item.id === "snooze" || item.id === "unsnooze");
  const at = index < 0 ? items.length : index + 1;
  return [...items.slice(0, at), mute, ...items.slice(at)];
}

export function isThreadMuteMenuId(id: string): id is ThreadMuteMenuId {
  return id === "mute" || id === "unmute" || id.startsWith("mute:");
}

export function applyThreadMuteMenuAction(ref: ScopedThreadRef, id: ThreadMuteMenuId): void {
  if (id === "unmute") {
    clearThreadMute(ref);
    return;
  }
  const level = THREAD_MUTE_LEVELS.find((candidate) => id === `mute:${candidate}`);
  if (level) setThreadMute(ref, level);
}
