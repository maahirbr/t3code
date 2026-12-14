import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import { useMochaLook } from "./mochaLook";

export const MOCHA_MONO_LABEL =
  "font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground";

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
