import { PaletteIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { toggleMochaLook, useMochaLook } from "./mochaLook";

/** One action that flips between the Mocha look and the T3 look. */
export function useMochaLookPaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const look = useMochaLook();
  return [
    {
      kind: "action",
      value: "action:mocha-look",
      searchTerms: ["look", "mocha", "t3", "theme", "native", "ui"],
      title:
        look === "mocha"
          ? resolve(msg("Switch look to T3 native"))
          : resolve(msg("Switch look to Mocha")),
      icon: <PaletteIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        toggleMochaLook();
      },
    },
  ];
}
