import { PaletteIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { setMochaSkin, useMochaSkin } from "./mochaLook";

/** Every skin, in the order the switches show them. Names stay English. */
export const MOCHA_SKINS = [
  { skin: "mocha", name: "Mocha", switchLabel: msg("Switch to Mocha look") },
  { skin: "chrome", name: "Chrome", switchLabel: msg("Switch to Chrome look") },
  { skin: "t3", name: "T3", switchLabel: msg("Switch to T3 look") },
] as const;

/** One action for each look that is not on screen. */
export function useMochaLookPaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const current = useMochaSkin();
  return MOCHA_SKINS.filter(({ skin }) => skin !== current).map(({ skin, switchLabel }) => ({
    kind: "action",
    value: `action:mocha-look:${skin}`,
    searchTerms: ["look", "skin", "mocha", "chrome", "t3", "theme", "native", "ui"],
    title: resolve(switchLabel),
    icon: <PaletteIcon className={ITEM_ICON_CLASS} />,
    run: async () => {
      setMochaSkin(skin);
    },
  }));
}
