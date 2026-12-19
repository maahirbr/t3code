import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import { useMochaLook } from "./mochaLook";

export const MOCHA_MONO_LABEL =
  "font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground";

/**
 * Every Home section: the label, then its body, on the one label-to-body step. The one column is
 * `minmax(0,1fr)`, so a nowrap line inside can never widen the section past its column.
 */
export const MOCHA_SECTION = "grid min-w-0 grid-cols-1 gap-(--mocha-space-body)";

/** A label row with controls at its right edge. Fixed height, so a control never moves the body. */
export const MOCHA_SECTION_HEADER =
  "flex min-h-3.75 flex-wrap items-center justify-between gap-x-(--mocha-space-plate) gap-y-(--mocha-space-row) *:whitespace-nowrap sm:h-3.75 sm:flex-nowrap";

/** A padded text action: Settle, Open and the like on Home's cards and rows. */
export const MOCHA_ACTION =
  "shrink-0 whitespace-nowrap cursor-pointer rounded-(--control-radius) px-(--mocha-space-row) py-(--mocha-space-mark) outline-none transition-colors duration-200 ease-out hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * Secondary actions wait for the pointer or focus on hover devices; touch screens always show them.
 * The parent names its group `group/reveal`. Focus inside the group shows them, so Tab reaches each.
 */
export const MOCHA_REVEAL =
  "transition-opacity duration-150 pointer-fine:opacity-0 pointer-fine:group-hover/reveal:opacity-100 pointer-fine:group-focus-within/reveal:opacity-100";

// An action pads its text; pulling it back ends the text on the column edge, like the labels above.
export const MOCHA_FLUSH_END = "-mr-(--mocha-space-row)";

/** A text action on a one-line row under Quick Launch. */
export const MOCHA_LINE_ACTION =
  "shrink-0 cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:text-foreground focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50";

/** Compartment label: `[ NEEDS YOU · 2 ]` in the Mocha look, quiet sentence case in T3. */
export function MochaSectionLabel(props: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <h2
      id={props.id}
      className={cn(
        isMochaLook ? MOCHA_MONO_LABEL : "text-xs text-muted-foreground",
        props.className,
      )}
    >
      {isMochaLook ? "[ " : null}
      {props.children}
      {isMochaLook ? " ]" : null}
    </h2>
  );
}
