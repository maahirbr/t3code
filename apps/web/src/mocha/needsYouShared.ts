import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { observeResize } from "../lib/observeResize";
import { isTypingTarget } from "./mochaHome.logic";
import { isMochaKeybindsOpen } from "./mochaKeybinds";

// Mocha look: Opus green marks the one actionable press on the card.
export const APPROVE_STYLE = {
  background: "var(--mocha-approve, #14e900)",
  color: "var(--mocha-approve-ink, #0a0a0a)",
} as const;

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

/**
 * For buttons that send: false for `CARD_ARM_MS` after `armKey`, which names what is on screen,
 * changes. A press meant for what stood there before then does nothing. With `moves`, the beat also
 * runs again when something above that element in Home's column pushes it up or down.
 */
export function useArmedPress(
  armKey: string,
  moves?: RefObject<HTMLElement | null>,
): () => boolean {
  // Which key the beat runs for: a press before a new one is stamped never sends.
  const arming = useRef<{ readonly key: string | null; readonly since: number }>({
    key: null,
    since: 0,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stamps when these buttons came on screen, for the arm delay.
  useEffect(() => {
    arming.current = { key: armKey, since: performance.now() };
  }, [armKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Only the browser knows when another section moved these buttons.
  useEffect(() => {
    const element = moves?.current;
    const column = element?.closest<HTMLElement>("[data-mocha-column]");
    if (!element || !column) return;
    const place = () => element.getBoundingClientRect().top - column.getBoundingClientRect().top;
    let last = place();
    return observeResize(column, () => {
      const next = place();
      if (next === last) return;
      last = next;
      arming.current = { ...arming.current, since: performance.now() };
    });
  }, [moves]);
  return () => {
    const { key, since } = arming.current;
    return key === armKey && performance.now() - since >= CARD_ARM_MS;
  };
}
