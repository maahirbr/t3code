import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverPopup } from "../components/ui/popover";
import { cn } from "../lib/utils";
import {
  MOCHA_BRAND_LABEL_MAX,
  MOCHA_BRAND_VARIANTS,
  resetMochaBrand,
  setMochaBrandLabel,
  setMochaBrandVariant,
  useMochaBrand,
  type MochaBrandVariant,
} from "./mochaBrand";
import { useMochaLook } from "./mochaLook";
import { SIM_MODEL_HUES } from "./simThreadStatus.logic";

// Fable, Neon, Sonnet, Opus: the four model hues the sidebar rows already use.
const HUES = [
  SIM_MODEL_HUES.fable,
  SIM_MODEL_HUES.neon,
  SIM_MODEL_HUES.sonnet,
  SIM_MODEL_HUES.opus,
];
// Marks the one live element of a mark; Opus green is the "running" hue elsewhere in Sim.
const ACTIVE_HUE = SIM_MODEL_HUES.opus;
const PRESETS = ["MOCHA", "DESK", "CORE", "STUDIO"] as const;

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 overflow-visible">
      {children}
    </svg>
  );
}

function MarkFace({ variant, label }: { variant: MochaBrandVariant; label: string }) {
  switch (variant) {
    case "monogram":
      return (
        <span className="inline-flex items-center gap-1.5">
          <Glyph>
            <path
              d="M3 13V4l5 6 5-6v9"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinejoin="miter"
              strokeMiterlimit={4}
            />
          </Glyph>
          <span className="truncate font-semibold text-sm tracking-tight">{label}</span>
          <span className="flex shrink-0 gap-0.5">
            {HUES.map((hue) => (
              <span key={hue} className="size-[3px]" style={{ background: hue }} />
            ))}
          </span>
        </span>
      );
    case "corridor":
      return (
        <span className="inline-flex items-center gap-1.5">
          <Glyph>
            <rect
              x={1.75}
              y={1.75}
              width={8}
              height={8}
              rx={2}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
            />
            <path
              d="M9.75 5.75h4.5v8.5h-8.5v-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
            />
            <rect x={12.5} y={12.5} width={3.5} height={3.5} fill={ACTIVE_HUE} />
          </Glyph>
          <span className="truncate font-mono font-medium text-xs uppercase tracking-widest">
            {label}
          </span>
        </span>
      );
    case "prism":
      return (
        <span className="inline-flex items-center gap-1.5">
          <Glyph>
            <path
              d="M1 15V1h4v2h2v2h2V3h2V1h4v14h-4V8H9v2H7V8H5v7z"
              fill="currentColor"
              shapeRendering="crispEdges"
            />
          </Glyph>
          <span className="flex shrink-0 flex-col gap-px">
            {HUES.map((hue) => (
              <span key={hue} className="h-[3px] w-0.5" style={{ background: hue }} />
            ))}
          </span>
          <span className="truncate font-semibold text-sm tracking-tight">{label}</span>
        </span>
      );
    case "bracket":
      return (
        <span className="inline-flex items-center gap-1.5 font-mono font-medium text-xs uppercase tracking-wider">
          <span className="size-[5px] shrink-0" style={{ background: ACTIVE_HUE }} />
          <span className="truncate">[ {label} ]</span>
        </span>
      );
  }
}

/** The brand as the sidebar shows it, without interaction; the width probe measures this. */
export function MochaBrandFace({ fallback }: { fallback: ReactNode }) {
  const look = useMochaLook();
  const brand = useMochaBrand();
  if (look === "t3") return fallback;
  return <MarkFace variant={brand.variant} label={brand.label} />;
}

function BrandPicker() {
  const gt = useGT();
  const brand = useMochaBrand();
  const [draft, setDraft] = useState(brand.label);
  const names: Record<MochaBrandVariant, string> = {
    monogram: gt({ context: "brand mark style" })`Monogram`,
    corridor: gt({ context: "brand mark style" })`Corridor`,
    prism: gt({ context: "brand mark style" })`Prism`,
    bracket: gt({ context: "brand mark style" })`Bracket`,
  };
  const commit = (value: string) => {
    setDraft(value);
    setMochaBrandLabel(value);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-3xs text-muted-foreground uppercase tracking-wide">
        [ {gt`Brand mark`} ]
      </span>
      <div className="grid grid-cols-2 gap-1">
        {MOCHA_BRAND_VARIANTS.map((variant) => (
          <button
            key={variant}
            type="button"
            aria-label={names[variant]}
            aria-pressed={brand.variant === variant}
            onClick={() => setMochaBrandVariant(variant)}
            className={cn(
              "flex h-12 min-w-0 cursor-pointer flex-col items-start justify-between overflow-hidden rounded-sm px-2 py-1.5 text-foreground outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              brand.variant === variant && "bg-accent",
            )}
          >
            <MarkFace variant={variant} label={brand.label} />
            <span className="font-mono text-3xs text-muted-foreground uppercase">
              {names[variant]}
            </span>
          </button>
        ))}
      </div>
      <Input
        aria-label={gt`Wordmark`}
        font="mono"
        maxLength={MOCHA_BRAND_LABEL_MAX}
        nativeInput
        onChange={(event) => commit(event.currentTarget.value)}
        onBlur={() => setDraft(brand.label)}
        size="compact"
        spellCheck={false}
        value={draft}
      />
      <div className="flex items-center gap-1">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={brand.label === preset}
            onClick={() => commit(preset)}
            className={cn(
              "cursor-pointer rounded-sm px-1.5 font-mono text-3xs uppercase outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              brand.label === preset ? "bg-accent text-foreground" : "text-muted-foreground",
            )}
          >
            {preset}
          </button>
        ))}
        <Button
          className="ml-auto"
          onClick={() => {
            resetMochaBrand();
            setDraft("MOCHA");
          }}
          size="xs"
          variant="ghost"
        >
          {gt`Reset`}
        </Button>
      </div>
    </div>
  );
}

/**
 * Sim look: left-click opens /mocha; right-click or Alt+click opens the brand picker.
 * T3 look: renders `fallback` untouched.
 */
export function MochaBrandMark({
  onBackdrop,
  fallback,
}: {
  onBackdrop: boolean;
  fallback: ReactNode;
}) {
  const look = useMochaLook();
  const brand = useMochaBrand();
  const router = useRouter();
  const gt = useGT();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  if (look === "t3") return fallback;

  const onClick = (event: MouseEvent) => {
    if (event.altKey) {
      setPickerOpen(true);
      return;
    }
    void router.navigate({ href: "/mocha" });
  };
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    setPickerOpen(true);
  };

  return (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <button
        ref={anchorRef}
        type="button"
        aria-label={gt`${{ label: brand.label }} home. Right-click to change the brand mark`}
        data-testid="mocha-brand-mark"
        onClick={onClick}
        onContextMenu={onContextMenu}
        className={cn(
          "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 cursor-pointer items-center overflow-hidden rounded-md outline-hidden ring-ring [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset md:flex",
          onBackdrop ? "text-white" : "text-foreground",
        )}
      >
        <MarkFace variant={brand.variant} label={brand.label} />
      </button>
      <PopoverPopup anchor={anchorRef} side="bottom" align="start" width="sm" padding="compact">
        <BrandPicker />
      </PopoverPopup>
    </Popover>
  );
}
