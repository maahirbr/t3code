import type { GhosttyColor } from "@t3tools/terminal-ghostty/core";
import { useMochaLook } from "./mochaLook";

// The terminal draws on a canvas, which rejects the `ui-monospace` in the look's --font-mono.
const MOCHA_TERMINAL_FONT = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono"';

/** The terminal's font: the saved one, or the Mocha mono while none is saved. */
export function useMochaTerminalFont(saved: string): string {
  const look = useMochaLook();
  return look === "mocha" && saved.trim() === "" ? MOCHA_TERMINAL_FONT : saved;
}

/** The 16 ANSI colours from `--mocha-terminal-palette`, or null where no look sets them. */
export function mochaTerminalPalette(styles: CSSStyleDeclaration): GhosttyColor[] | null {
  const colors = styles.getPropertyValue("--mocha-terminal-palette").match(/#[0-9a-f]{6}/gi);
  if (colors?.length !== 16) return null;
  return colors.map((hex) => {
    const value = Number.parseInt(hex.slice(1), 16);
    return { r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
  });
}
