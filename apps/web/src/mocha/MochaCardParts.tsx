import type { ComponentProps, ReactNode } from "react";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { useMochaLook } from "./mochaLook";
import { MOCHA_LABEL } from "./MochaSectionLabel";
import { APPROVE_STYLE } from "./needsYouShared";

/**
 * A card's button. `filled` marks the one press the selected card is for; every other button is
 * plain. `goes` adds the skin's Approve colour, which means the press lets the agent go on. A
 * filled button that cannot act yet looks plain too.
 */
export function CardButton({
  filled = false,
  goes = false,
  disabled = false,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size" | "style" | "className"> & {
  readonly filled?: boolean;
  readonly goes?: boolean;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  const acts = filled && (!disabled || props["aria-busy"] === true);
  return (
    <Button
      {...props}
      disabled={disabled}
      size="sm"
      variant={acts ? "default" : "outline"}
      data-mocha-approve={acts && goes ? "" : undefined}
      style={acts && goes && isMochaLook ? APPROVE_STYLE : undefined}
      className="max-sm:flex-1"
    />
  );
}

/** A card's last row: a quiet link at the start, then its buttons, which fill a phone's width. */
export function CardFoot(props: { readonly link?: ReactNode; readonly children: ReactNode }) {
  return (
    <div
      data-mocha-card-foot=""
      className="mt-(--mocha-space-body) flex flex-wrap items-center justify-end gap-(--mocha-space-row) pointer-coarse:[&>button]:h-11"
    >
      {props.link ? (
        <div className="mr-auto max-sm:order-1 max-sm:w-full max-sm:text-center pointer-coarse:*:min-h-11">
          {props.link}
        </div>
      ) : null}
      {props.children}
    </div>
  );
}

/** A named line of a card. On a phone the name sits above its text. */
export function ContextRow(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="mt-(--mocha-space-row) flex min-w-0 items-baseline gap-x-(--mocha-space-body) max-sm:flex-col">
      <span className={cn(MOCHA_LABEL, "shrink-0 sm:w-24")}>{props.label}</span>
      <div className="min-w-0 flex-1 text-sm text-foreground max-sm:w-full">{props.children}</div>
    </div>
  );
}

/** One choice of a list: an answer to a question, or how far an approval reaches. */
export function CardChoice(props: {
  readonly multi: boolean;
  readonly checked: boolean;
  readonly disabled: boolean;
  /** The key that picks it, from 1; nothing past 9. */
  readonly digit: number;
  readonly label: string;
  readonly description?: string | undefined;
  /** A second line that says what picking it means. */
  readonly detail?: string | undefined;
  readonly onPick: () => void;
}) {
  return (
    <button
      type="button"
      role={props.multi ? "checkbox" : "radio"}
      aria-checked={props.checked}
      aria-description={props.description ?? props.detail}
      disabled={props.disabled}
      onClick={props.onPick}
      className="flex min-h-8 pointer-coarse:min-h-11 w-full cursor-pointer items-center gap-(--mocha-space-row) rounded-(--control-radius) border border-input px-(--mocha-space-body) py-1 text-left text-sm text-foreground outline-none transition-colors duration-200 hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-64 aria-checked:border-foreground"
    >
      <i
        aria-hidden
        className={cn(
          "size-3 shrink-0 border border-current",
          props.multi ? "rounded-xs" : "rounded-full",
          props.checked && "border-4",
        )}
      />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <MochaBroadcastText text={props.label} />
        {props.detail === undefined ? null : (
          <span aria-hidden className="block text-xs text-muted-foreground">
            <MochaBroadcastText text={props.detail} />
          </span>
        )}
      </span>
      {props.digit <= 9 ? (
        <span aria-hidden className={cn(MOCHA_LABEL, "pointer-coarse:hidden")}>
          {props.digit}
        </span>
      ) : null}
    </button>
  );
}

export function ErrorLine({ error }: { readonly error: string | null }) {
  if (error === null) return null;
  return (
    <p role="alert" className="mt-(--mocha-space-row) text-xs wrap-anywhere text-destructive">
      <MochaBroadcastText text={error} />
    </p>
  );
}
