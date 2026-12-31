import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-react";
import { Columns2Icon } from "lucide-react";

import { openCommandPalette } from "../commandPaletteBus";
import {
  ADDON_ICON_CLASS,
  ITEM_ICON_CLASS,
  type CommandPaletteActionItem,
  type CommandPaletteGroup,
  type CommandPaletteView,
} from "../components/CommandPalette.logic";
import type { MessageResolver } from "../i18n/messages";
import { canHostBeside, canOpenSideBySide, openSideBySide } from "./sideChatSplit";

const OPEN_BESIDE_GROUP = "mocha-open-beside";

/** The palette view the picker starts in. `openBesideGroups` fills it while rendering. */
export function openBesideView(resolve: MessageResolver): CommandPaletteView {
  return {
    addonIcon: <Columns2Icon className={ADDON_ICON_CLASS} />,
    groups: [{ value: OPEN_BESIDE_GROUP, label: resolve(msg("Open beside")), items: [] }],
  };
}

export function isOpenBesideView(view: CommandPaletteView | null): boolean {
  return view?.groups[0]?.value === OPEN_BESIDE_GROUP;
}

/** The palette's thread rows that can show next to `openRef`; picking one opens it there. */
export function openBesideGroups(
  threadItems: ReadonlyArray<CommandPaletteActionItem>,
  openRef: ScopedThreadRef | null,
  resolve: MessageResolver,
): Array<CommandPaletteGroup> {
  const items = threadItems.flatMap((item) => {
    const { threadRef } = item;
    if (threadRef === undefined || !canOpenSideBySide(threadRef, openRef)) return [];
    return [{ ...item, run: async () => openSideBySide(threadRef, openRef) }];
  });
  return items.length === 0
    ? []
    : [{ value: OPEN_BESIDE_GROUP, label: resolve(msg("Open beside")), items }];
}

/** An action, not a submenu: root search lists every submenu row, which would repeat each thread. */
export function openBesidePaletteItems(
  openRef: ScopedThreadRef | null,
  resolve: MessageResolver,
): Array<CommandPaletteActionItem> {
  if (!canHostBeside(openRef)) return [];
  return [
    {
      kind: "action",
      value: "action:mocha-open-beside",
      searchTerms: ["beside", "side by side", "split", "screen", "pane", "thread", "mocha"],
      title: resolve(msg("Open a thread beside this one…")),
      icon: <Columns2Icon className={ITEM_ICON_CLASS} />,
      keepOpen: true,
      run: async () => openCommandPalette({ open: "open-beside" }),
    },
  ];
}

/**
 * The thread whose sidebar row was reached from the keyboard. A clicked row keeps focus without
 * showing it. Folder, draft and shelf rows are not threads.
 */
function focusedSidebarThreadKey(): string | null {
  const active = document.activeElement;
  if (!active?.matches(":focus-visible")) return null;
  const row = active.closest<HTMLElement>("[data-sidebar-row]");
  const key = row?.dataset.sidebarRow;
  const item = row?.closest<HTMLElement>("[data-thread-item]");
  return key !== undefined && item?.dataset.threadItem === key ? key : null;
}

/** Opens the focused sidebar thread beside `openRef`, or a picker when that row cannot open there. */
export function openFocusedThreadBeside(openRef: ScopedThreadRef | null): void {
  if (!canHostBeside(openRef)) return;
  const key = focusedSidebarThreadKey();
  const focused = key === null ? null : parseScopedThreadKey(key);
  if (focused !== null && canOpenSideBySide(focused, openRef)) openSideBySide(focused, openRef);
  else openCommandPalette({ open: "open-beside" });
}
