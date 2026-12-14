import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import { HouseIcon, NotebookPenIcon } from "lucide-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";

/** Jump to Mocha Home, or straight into its vault quick capture. */
export function useMochaHomePaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const navigate = useNavigate();
  return [
    {
      kind: "action",
      value: "action:mocha-home",
      searchTerms: ["mocha", "home", "needs you", "triage", "dashboard", "running"],
      title: resolve(msg("Open Mocha Home")),
      icon: <HouseIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/mocha" });
      },
    },
    {
      kind: "action",
      value: "action:mocha-capture",
      searchTerms: ["capture", "inbox", "obsidian", "vault", "quick log", "note", "park"],
      title: resolve(msg("Quick capture to Obsidian Inbox")),
      icon: <NotebookPenIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/mocha", search: { capture: true } });
      },
    },
  ];
}
