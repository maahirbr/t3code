import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import { useMochaLook } from "./mochaLook";

export const MOCHA_MONO_LABEL =
  "font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground";

/** Every Home section: the label, then its body, on the one label-to-body step. */
export const MOCHA_SECTION = "grid min-w-0 gap-(--mocha-space-body)";

/** A label row with controls at its right edge. Fixed height, so a control never moves the body. */
export const MOCHA_SECTION_HEADER =
  "flex h-3.75 items-center justify-between gap-(--mocha-space-plate)";

/** A text action on a one-line row under Quick Launch. */
export const MOCHA_LINE_ACTION =
  "shrink-0 cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:text-foreground focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50";

/** Compartment label: `[ NEEDS YOU · 2 ]` in Sim, quiet sentence case in T3. */
export function MochaSectionLabel(props: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
}) {
  const sim = useMochaLook() === "sim";
  return (
    <h2
      id={props.id}
      className={cn(
        sim ? MOCHA_MONO_LABEL : "text-xs font-medium text-muted-foreground",
        props.className,
      )}
    >
      {sim ? "[ " : null}
      {props.children}
      {sim ? " ]" : null}
    </h2>
  );
}
