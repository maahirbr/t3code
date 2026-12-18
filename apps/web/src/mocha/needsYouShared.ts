import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useEffect, useEffectEvent, useRef } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { cn } from "../lib/utils";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { isTypingTarget } from "./mochaHome.logic";
import { isMochaKeybindsOpen } from "./mochaKeybinds";

// Mocha look: Opus green marks the one actionable press on the card.
export const APPROVE_STYLE = {
  background: "var(--mocha-approve, #14e900)",
  color: "var(--mocha-approve-ink, #0a0a0a)",
} as const;

export const NEEDS_YOU_BUTTON =
  "cursor-pointer rounded-(--control-radius) px-(--mocha-space-row) py-(--mocha-space-mark) outline-none transition-colors duration-200 ease-out focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const NEEDS_YOU_QUIET = cn(
  MOCHA_MONO_LABEL,
  NEEDS_YOU_BUTTON,
  "hover:bg-accent hover:text-foreground",
);
export const NEEDS_YOU_FIELD =
  "flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) bg-background px-(--mocha-space-body) focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70";
export const NEEDS_YOU_INPUT =
  "min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-placeholder";

export function failureMessage<A, E>(
  result: AtomCommandResult<A, E>,
  fallback: string,
): string | null {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return null;
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : fallback;
}

/** Same beat as the interrupt toasts' Approve: a key meant for the last card lands in it. */
export const CARD_ARM_MS = 400;

/** Any open dialog, wherever focus is: a batch confirm can leave focus on <body>. */
export function isDialogOpen(): boolean {
  return document.querySelector('[role="dialog"],[role="alertdialog"]') !== null;
}

/**
 * Whether a window key belongs to the selected card. Fields, the palette, Mocha's keybinds editor
 * and any open dialog keep their keys, so `a` can never approve behind a dialog. A held key's
 * repeats never act, so one press cannot run on through the cards that move up.
 */
function isCardKeyEvent(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || isMochaKeybindsOpen()) return false;
  if (isTypingTarget(event.target) || isCommandPaletteOpen()) return false;
  return !isDialogOpen();
}

/**
 * A window key listener that runs only while `active`, for the selected card's keys. `armed` reads
 * false for `CARD_ARM_MS` after the card becomes active or `armKey` (the request on screen)
 * changes; keys that send must check it.
 */
export function useCardKeys(
  active: boolean,
  armKey: string | null,
  onKey: (event: KeyboardEvent, armed: boolean) => void,
) {
  // Which request the arm delay runs for: a key pressed before a new request is stamped never sends.
  const arming = useRef<{ readonly key: string | null; readonly since: number }>({
    key: null,
    since: 0,
  });
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (active && isCardKeyEvent(event)) {
      const { key, since } = arming.current;
      onKey(event, key === armKey && performance.now() - since >= CARD_ARM_MS);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Card keys are window keys, live only while this card is mounted.
  useEffect(() => {
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stamps when this card, or a new request on it, became the one on screen, for the arm delay.
  useEffect(() => {
    if (active) arming.current = { key: armKey, since: performance.now() };
  }, [active, armKey]);
}
