import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isTypingTarget } from "./mochaHome.logic";
import { isMochaKeybindsOpen } from "./mochaKeybinds";

// HEX x Sim: Opus green marks the one actionable press on the card.
export const SIM_APPROVE = { backgroundColor: "#14e900", color: "#0a0a0a" } as const;

export const NEEDS_YOU_BUTTON =
  "cursor-pointer rounded-(--control-radius) px-(--mocha-space-row) py-(--mocha-space-mark) outline-none transition-colors duration-200 ease-out focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function failureMessage<A, E>(
  result: AtomCommandResult<A, E>,
  fallback: string,
): string | null {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return null;
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : fallback;
}

/**
 * Whether a window key belongs to the selected card. Fields, the palette, Mocha's keybinds editor
 * and any open dialog keep their keys, so `a` can never approve behind a dialog.
 */
export function isCardKeyEvent(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || isMochaKeybindsOpen()) return false;
  if (isTypingTarget(event.target) || isCommandPaletteOpen()) return false;
  if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return false;
  return true;
}

/** A window key listener that runs only while `active`, for the selected card's keys. */
export function useCardKeys(active: boolean, onKey: (event: KeyboardEvent) => void) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (active && isCardKeyEvent(event)) onKey(event);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Card keys are window keys, live only while this card is mounted.
  useEffect(() => {
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
}
