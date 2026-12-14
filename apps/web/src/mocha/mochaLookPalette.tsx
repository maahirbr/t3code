import { PaletteIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { toggleMochaLook, useMochaLook } from "./mochaLook";

/** One action that flips between the HEX × Sim look and T3's native look. */
export function useMochaLookPaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const look = useMochaLook();
  return [
    {
      kind: "action",
      value: "action:mocha-look",
      searchTerms: ["look", "sim", "hex", "mocha", "theme", "native", "ui"],
      title:
        look === "sim"
          ? resolve(msg("Switch Mocha look to T3 native"))
          : resolve(msg("Switch Mocha look to HEX × Sim")),
      icon: <PaletteIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        toggleMochaLook();
      },
    },
  ];
}
