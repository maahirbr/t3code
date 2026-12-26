import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem, ContextMenuSource, LocalApi } from "@t3tools/contracts/ipc";
import { AlarmClockIcon } from "lucide-react";
import { getMessages, msg, useMessages } from "gt-react";

import {
  ADDON_ICON_CLASS,
  ITEM_ICON_CLASS,
  type CommandPaletteActionItem,
  type CommandPaletteSubmenuItem,
} from "../components/CommandPalette.logic";
import { toastManager } from "../components/ui/toast";
import { useNowMinute } from "../hooks/useNowMinute";
import type { MessageResolver } from "../i18n/messages";
import { getFormattingLocale } from "../i18n/runtime";
import { readThreadShell } from "../state/entities";
import { formatWhen } from "./localTime.logic";
import { readMochaLook } from "./mochaLook";
import { addReminder, openReminders, reminderPresets } from "./mochaReminders";
import { canOpenSideBySide, openSideBySide } from "./sideChatSplit";
import {
  applyThreadMuteMenuAction,
  isThreadMuteMenuId,
  withThreadMuteMenu,
  type ThreadMuteMenuId,
} from "./threadMuteMenu";

/** Opens the form with the thread's title as the text. Changes nothing on the thread. */
export function remindAboutThread(thread: ScopedThreadRef): void {
  openReminders({ thread, text: readThreadShell(thread)?.title ?? "" });
}

async function remindAt(thread: ScopedThreadRef, dueAt: string): Promise<void> {
  const m = await getMessages();
  const place = await addReminder({ thread, dueAt, text: readThreadShell(thread)?.title ?? "" });
  if (place === null) {
    toastManager.add({ type: "error", title: m(msg("Reminder not saved")) });
    return;
  }
  toastManager.add({
    type: "success",
    title: m(
      msg`Reminder set for ${{ time: formatWhen(Date.parse(dueAt), Date.now(), getFormattingLocale()) }}`,
    ),
    ...(place === "browser" ? { description: m(msg("Saved in this browser only")) } : {}),
  });
}

type RemindMenuId = "remind" | "remind:custom" | `remind:${string}`;
export type MochaThreadMenuId = ThreadMuteMenuId | RemindMenuId | "side-by-side";

function remindMenu(m: MessageResolver): ContextMenuItem<RemindMenuId> {
  return {
    id: "remind",
    label: m(msg("Remind me")),
    children: [
      // The id carries the time the user read, so a slow click never moves it.
      ...reminderPresets(new Date(), m).map((preset) => ({
        id: `remind:${preset.snoozedUntil}` as const,
        label: preset.whenLabel === "" ? preset.label : `${preset.label} · ${preset.whenLabel}`,
      })),
      {
        id: "remind:custom" as const,
        label: m(msg("Pick a date and time…")),
        separatorBefore: true,
      },
    ],
  };
}

/** T3 sends its thread menu as text only, so the T3 look keeps it that way. */
const THREAD_MENU_ICONS: Readonly<Record<string, string>> = {
  pin: "pin",
  unpin: "pin-off",
  snooze: "clock",
  unsnooze: "clock",
  remind: "timer",
  mute: "bell-off",
  settle: "circle-check",
  unsettle: "circle-check",
  "mark-unread": "message-square",
  rename: "pencil",
  "regenerate-title": "refresh-cw",
  organize: "list-tree",
  group: "list-tree",
  ungroup: "ungroup",
  "move-workspace": "folder",
  "turn-into-project": "folder-plus",
  "side-by-side": "columns-2",
  popout: "app-window",
  "hand-off": "monitor-up",
  "continue-elsewhere": "monitor-up",
  "share-guest": "user-plus",
  "copy-thread": "link",
  copy: "copy",
  archive: "archive",
  delete: "trash",
};

function withThreadMenuIcons<T extends string>(
  items: ReadonlyArray<ContextMenuItem<T>>,
): ReadonlyArray<ContextMenuItem<T>> {
  if (readMochaLook() !== "mocha") return items;
  return items.map((item) => {
    const icon = THREAD_MENU_ICONS[item.id];
    return icon ? { ...item, icon } : item;
  });
}

/**
 * Wraps a thread menu's `show` so it gains Mocha's Mute and Remind me submenus, and Open side by
 * side when `openRef`, the thread on screen, can show this one next to it.
 */
export function showWithMochaThreadMenu(
  show: LocalApi["contextMenu"]["show"],
  ref: ScopedThreadRef,
  openRef: ScopedThreadRef | null,
): <T extends string>(
  items: ReadonlyArray<ContextMenuItem<T>>,
  position?: { x: number; y: number },
  source?: ContextMenuSource,
  options?: { minWidth: number },
) => Promise<T | MochaThreadMenuId | null> {
  return async <T extends string>(
    items: ReadonlyArray<ContextMenuItem<T>>,
    position?: { x: number; y: number },
    source?: ContextMenuSource,
    options?: { minWidth: number },
  ) => {
    const m = await getMessages();
    const withMute: Array<ContextMenuItem<T | MochaThreadMenuId>> = withThreadMuteMenu(
      items,
      ref,
      m,
    );
    const at = withMute.findIndex((item) => item.id === "mute");
    const sideBySide: Array<ContextMenuItem<MochaThreadMenuId>> = canOpenSideBySide(ref, openRef)
      ? [{ id: "side-by-side", label: m(msg("Open side by side")) }]
      : [];
    return show(
      withThreadMenuIcons([
        ...sideBySide,
        ...withMute.slice(0, at),
        remindMenu(m),
        ...withMute.slice(at),
      ]),
      position,
      source,
      options,
    );
  };
}

export function isMochaThreadMenuId(id: string): id is MochaThreadMenuId {
  return (
    isThreadMuteMenuId(id) || id === "side-by-side" || id === "remind" || id.startsWith("remind:")
  );
}

export function applyMochaThreadMenuAction(
  ref: ScopedThreadRef,
  id: MochaThreadMenuId,
  openRef: ScopedThreadRef | null,
): void {
  if (isThreadMuteMenuId(id)) applyThreadMuteMenuAction(ref, id);
  else if (id === "side-by-side") openSideBySide(ref, openRef);
  else if (id === "remind:custom") remindAboutThread(ref);
  else if (id !== "remind") void remindAt(ref, id.slice("remind:".length));
}

/** "Remind me about this thread…" for the open thread, and the list of every reminder. */
export function useReminderPaletteItems(
  activeThreadRef: ScopedThreadRef | null,
): Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> {
  const resolve = useMessages();
  const presets = reminderPresets(new Date(`${useNowMinute()}:00Z`), resolve);
  const icon = <AlarmClockIcon className={ITEM_ICON_CLASS} />;
  const items: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [];
  if (activeThreadRef !== null) {
    items.push({
      kind: "submenu",
      value: "action:mocha-remind",
      searchTerms: ["remind", "reminder", "later", "thread", "tomorrow", "tonight"],
      title: resolve(msg("Remind me about this thread…")),
      icon,
      addonIcon: <AlarmClockIcon className={ADDON_ICON_CLASS} />,
      groups: [
        {
          value: "mocha-remind-times",
          label: resolve(msg("Remind me")),
          items: [
            ...presets.map((preset): CommandPaletteActionItem => ({
              kind: "action",
              value: `action:mocha-remind:${preset.id}`,
              searchTerms: ["remind", preset.label],
              title: preset.label,
              description: preset.whenLabel,
              icon,
              run: async () => remindAt(activeThreadRef, preset.snoozedUntil),
            })),
            {
              kind: "action",
              value: "action:mocha-remind:custom",
              searchTerms: ["remind", "date", "time", "custom"],
              title: resolve(msg("Pick a date and time…")),
              icon,
              run: async () => remindAboutThread(activeThreadRef),
            },
          ],
        },
      ],
    });
  }
  items.push({
    kind: "action",
    value: "action:mocha-reminders",
    searchTerms: ["remind", "reminder", "reminders", "list", "upcoming", "note", "mocha"],
    title: resolve(msg("New reminder and upcoming reminders")),
    icon,
    run: async () => openReminders(),
  });
  return items;
}
