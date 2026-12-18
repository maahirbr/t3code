import { PaletteIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { setMochaLook, setMochaSkin, useMochaLook, useMochaSkin } from "./mochaLook";

const LOOKS = [
  { look: "mocha", title: msg("Switch to Mocha look") },
  { look: "t3", title: msg("Switch to T3 look") },
] as const;

const SKINS = [
  { skin: "default", title: msg("Switch to Default skin") },
  { skin: "chrome", title: msg("Switch to Chrome skin") },
  { skin: "ink", title: msg("Switch to Ink skin") },
] as const;

/** One action for the look and, in the Mocha look, one for each skin that is not on screen. */
export function useMochaLookPaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const look = useMochaLook();
  const skin = useMochaSkin();
  const item = (id: string, title: string, pick: () => void): CommandPaletteActionItem => ({
    kind: "action",
    value: `action:mocha-look:${id}`,
    searchTerms: ["look", "skin", "mocha", "chrome", "ink", "t3", "theme", "native", "ui"],
    title: resolve(title),
    icon: <PaletteIcon className={ITEM_ICON_CLASS} />,
    run: async () => pick(),
  });
  const skins = look === "mocha" ? SKINS.filter((option) => option.skin !== skin) : [];
  return [
    ...skins.map((option) => item(option.skin, option.title, () => setMochaSkin(option.skin))),
    ...LOOKS.filter((option) => option.look !== look).map((option) =>
      item(option.look, option.title, () => setMochaLook(option.look)),
    ),
  ];
}
