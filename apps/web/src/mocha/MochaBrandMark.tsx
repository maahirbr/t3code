import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverPopup } from "../components/ui/popover";
import { cn } from "../lib/utils";
import {
  DEFAULT_MOCHA_BRAND,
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
// Marks the one pointing element (nose, dial pointer); Neon blue, never a state.
const POINTER_HUE = SIM_MODEL_HUES.neon;
const PAD_FILL = "#f2f2f2";
const BEZEL_STROKE = "rgba(242,242,242,0.22)";
const PRESETS = ["Mocha", "Desk", "Core", "Studio"] as const;

// Toe squares arced over the pad: far-left, upper-left, upper-right, far-right.
const PAW_TOES = [
  { x: 1.5, y: 5.5 },
  { x: 4.75, y: 2.5 },
  { x: 8.75, y: 2.5 },
  { x: 12, y: 5.5 },
];
const BANK_BARS = [8, 12, 9.5, 6.5];

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 overflow-visible">
      {children}
    </svg>
  );
}

function SentenceMark({ glyph, label }: { glyph: ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Glyph>{glyph}</Glyph>
      <span className="truncate font-semibold text-sm tracking-tight">{label}</span>
    </span>
  );
}

function CapsMark({ glyph, label }: { glyph: ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Glyph>{glyph}</Glyph>
      <span className="truncate font-mono font-medium text-xs uppercase tracking-widest">
        {label}
      </span>
    </span>
  );
}

function MarkFace({ variant, label }: { variant: MochaBrandVariant; label: string }) {
  switch (variant) {
    case "paw":
      return (
        <SentenceMark
          label={label}
          glyph={
            <>
              {PAW_TOES.map((toe, index) => (
                <rect
                  key={HUES[index]}
                  x={toe.x}
                  y={toe.y}
                  width={2.5}
                  height={2.5}
                  rx={0.6}
                  fill={HUES[index]}
                />
              ))}
              <rect x={4.5} y={9.5} width={7} height={5} rx={1.2} fill={PAD_FILL} />
            </>
          }
        />
      );
    case "ears":
      return (
        <CapsMark
          label={label}
          glyph={
            <>
              <path
                d="M2 13V3L5.5 6.5H10.5L14 3V13H2Z"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.45}
                strokeLinejoin="miter"
              />
              <rect x={6.75} y={8.75} width={2.5} height={2} rx={0.5} fill={POINTER_HUE} />
            </>
          }
        />
      );
    case "bandbank":
      return (
        <SentenceMark
          label={label}
          glyph={BANK_BARS.map((height, index) => (
            <rect
              key={HUES[index]}
              x={1.75 + index * 3.5}
              y={14 - height}
              width={2.5}
              height={height}
              rx={0.5}
              fill={HUES[index]}
            />
          ))}
        />
      );
    case "waveset":
      return (
        <CapsMark
          label={label}
          glyph={
            <>
              <rect
                x={0.75}
                y={1.25}
                width={14.5}
                height={13.5}
                rx={1.5}
                fill="none"
                stroke={BEZEL_STROKE}
                strokeWidth={1}
              />
              <path
                d="M2.5 7.5L5.2 3.2L10.8 11.8L13.5 7.5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.4}
                strokeLinejoin="miter"
              />
              <circle cx={13.5} cy={7.5} r={1.25} fill={ACTIVE_HUE} />
            </>
          }
        />
      );
    case "encoder":
      return (
        <CapsMark
          label={label}
          glyph={
            <>
              <circle cx={8} cy={8} r={6.25} fill="none" stroke="currentColor" strokeWidth={1.4} />
              {/* 11 o'clock: 30 degrees left of vertical. */}
              <path
                d="M7.2 6.61L5.63 3.89"
                stroke={POINTER_HUE}
                strokeWidth={1.6}
                strokeLinecap="round"
              />
              <circle cx={8} cy={8} r={1} fill="currentColor" />
            </>
          }
        />
      );
    case "corridor":
      return (
        <CapsMark
          label={label}
          glyph={
            <>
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
            </>
          }
        />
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
    paw: gt({ context: "brand mark style" })`Paw`,
    ears: gt({ context: "brand mark style" })`Ears`,
    bandbank: gt({ context: "brand mark style" })`Bandbank`,
    waveset: gt({ context: "brand mark style" })`Waveset`,
    encoder: gt({ context: "brand mark style" })`Encoder`,
    corridor: gt({ context: "brand mark style" })`Corridor`,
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
              "cursor-pointer rounded-sm px-1.5 font-mono text-3xs outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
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
            setDraft(DEFAULT_MOCHA_BRAND.label);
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
