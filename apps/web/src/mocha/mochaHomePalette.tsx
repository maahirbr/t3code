import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import { HouseIcon, KeyboardIcon, NotebookPenIcon } from "lucide-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { openMochaKeybinds } from "./mochaKeybinds";

/** Jump to Mocha Home, straight into its vault quick capture, or open Mocha keybinds. */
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
    {
      kind: "action",
      value: "action:mocha-keybinds",
      searchTerms: ["mocha", "keybinds", "shortcuts", "keys", "hotkeys", "bindings"],
      title: resolve(msg("Mocha keybinds")),
      icon: <KeyboardIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        openMochaKeybinds();
      },
    },
  ];
}
