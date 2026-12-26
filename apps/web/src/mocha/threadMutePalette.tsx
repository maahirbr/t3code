import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { BellIcon, BellOffIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";

import {
  ADDON_ICON_CLASS,
  ITEM_ICON_CLASS,
  type CommandPaletteActionItem,
  type CommandPaletteSubmenuItem,
} from "../components/CommandPalette.logic";
import {
  clearAllThreadMutes,
  clearThreadMute,
  setThreadMute,
  THREAD_MUTE_LEVELS,
  useMutedThreadCount,
  useThreadMute,
} from "./threadMute";
import { threadMuteLevelLabel } from "./threadMuteMenu";

/** "Mute thread…" for the open thread, and "Unmute all muted threads" while any is muted. */
export function useThreadMutePaletteItems(
  activeThreadRef: ScopedThreadRef | null,
): Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> {
  const resolve = useMessages();
  const active = useThreadMute(activeThreadRef);
  const mutedCount = useMutedThreadCount();
  const items: Array<CommandPaletteActionItem | CommandPaletteSubmenuItem> = [];
  if (activeThreadRef !== null) {
    const levelItems: Array<CommandPaletteActionItem> = THREAD_MUTE_LEVELS.map((level) => ({
      kind: "action",
      value: `action:mocha-mute:${level}`,
      searchTerms: ["mute", level],
      title: threadMuteLevelLabel(level, resolve),
      icon: <BellOffIcon className={ITEM_ICON_CLASS} />,
      checked: active === level,
      run: async () => setThreadMute(activeThreadRef, level),
    }));
    if (active !== null) {
      levelItems.push({
        kind: "action",
        value: "action:mocha-unmute",
        searchTerms: ["unmute", "sound", "notifications"],
        title: resolve(msg("Unmute thread")),
        icon: <BellIcon className={ITEM_ICON_CLASS} />,
        run: async () => clearThreadMute(activeThreadRef),
      });
    }
    items.push({
      kind: "submenu",
      value: "action:mocha-mute",
      searchTerms: ["mute", "silence", "quiet", "notifications", "sound", "thread"],
      title: resolve(msg("Mute thread…")),
      icon: <BellOffIcon className={ITEM_ICON_CLASS} />,
      addonIcon: <BellOffIcon className={ADDON_ICON_CLASS} />,
      groups: [
        {
          value: "mocha-mute-levels",
          label: resolve(msg("Mute thread")),
          items: levelItems,
        },
      ],
    });
  }
  if (mutedCount > 0) {
    items.push({
      kind: "action",
      value: "action:mocha-unmute-all",
      searchTerms: ["unmute", "all", "muted", "threads", "notifications"],
      title: resolve(msg("Unmute all muted threads")),
      icon: <BellIcon className={ITEM_ICON_CLASS} />,
      run: async () => clearAllThreadMutes(),
    });
  }
  return items;
}
