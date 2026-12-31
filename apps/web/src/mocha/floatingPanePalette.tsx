import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-react";
import { AppWindowIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "../components/CommandPalette.logic";
import type { MessageResolver } from "../i18n/messages";
import { floatablePanelTab, floatPanelTab } from "./floatingPaneActions";
import { canFloatTabs } from "./floatingPaneStore";

/** Offered while the open thread's panel shows a tab that can float. */
export function floatTabPaletteItems(
  openRef: ScopedThreadRef | null,
  resolve: MessageResolver,
): Array<CommandPaletteActionItem> {
  const tab = floatablePanelTab(openRef);
  if (tab === null || !canFloatTabs(tab.hostRef)) return [];
  return [
    {
      kind: "action",
      value: "action:mocha-float-tab",
      searchTerms: ["float", "window", "floating", "detach", "panel", "tab", "mocha"],
      title: resolve(msg("Float the active panel tab")),
      icon: <AppWindowIcon className={ITEM_ICON_CLASS} />,
      run: async () => floatPanelTab(tab.hostRef, tab.surfaceId, resolve),
    },
  ];
}
