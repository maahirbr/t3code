import type { ReactNode } from "react";

import { cn } from "../lib/utils";

/** Quiet text that names or measures something. It never looks like a control. */
export const MOCHA_LABEL = "text-xs leading-4 tabular-nums text-muted-foreground";

/**
 * Every Home section: the heading, then its body, on the one step between them. The one column is
 * `minmax(0,1fr)`, so a nowrap line inside can never widen the section past its column.
 */
export const MOCHA_SECTION = "grid min-w-0 grid-cols-1 gap-(--mocha-space-body)";

/** A heading row with controls at its right edge. Fixed height, so a control never moves the body. */
export const MOCHA_SECTION_HEADER =
  "flex min-h-6 flex-wrap items-center justify-between gap-x-(--mocha-space-plate) gap-y-(--mocha-space-mark) *:whitespace-nowrap sm:h-6 sm:flex-nowrap";

/**
 * Mocha has three control looks: T3's filled button, T3's outline button, and this underlined
 * link. The link is 24px tall, so its target is never smaller than that.
 */
export const MOCHA_LINK =
  "inline-flex min-h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-sm text-xs leading-4 text-foreground underline decoration-muted-foreground/60 underline-offset-4 outline-none transition-colors duration-200 hover:decoration-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline aria-expanded:decoration-foreground";

/** One of a few views of the same list, such as Priorities, Today and Inbox. */
export const MOCHA_TAB =
  "inline-flex min-h-6 cursor-pointer items-center rounded-sm text-xs leading-4 text-muted-foreground outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring aria-checked:font-medium aria-checked:text-foreground aria-selected:font-medium aria-selected:text-foreground";

/** A thread or link title that opens the thing it names. */
export const MOCHA_TITLE =
  "min-h-6 min-w-0 cursor-pointer truncate rounded-sm text-left text-sm text-foreground outline-none hover:underline hover:decoration-muted-foreground/60 hover:underline-offset-4 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** A header mark that stays while a mode is on; a click ends the mode. */
export const MOCHA_PILL =
  "inline-flex min-h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-(--control-radius) px-2 text-xs font-medium outline-none transition-opacity duration-150 hover:opacity-85 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring [-webkit-app-region:no-drag]";

/** A one-line text field, and the text inside one that holds more than the input. */
export const MOCHA_FIELD =
  "flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) border border-input bg-background px-(--mocha-space-body) focus-within:border-ring";
export const MOCHA_INPUT =
  "h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-placeholder disabled:cursor-not-allowed sm:text-sm";

/**
 * Secondary actions wait for the pointer or focus on hover devices; touch screens always show them.
 * The parent names its group `group/reveal`. Focus inside the group shows them, so Tab reaches each.
 */
export const MOCHA_REVEAL =
  "transition-opacity duration-150 pointer-fine:opacity-0 pointer-fine:group-hover/reveal:opacity-100 pointer-fine:group-focus-within/reveal:opacity-100";

export function MochaSectionLabel(props: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
}) {
  return (
    <h2
      id={props.id}
      data-mocha-label=""
      className={cn("text-sm leading-6 font-medium tabular-nums text-foreground", props.className)}
    >
      {props.children}
    </h2>
  );
}
