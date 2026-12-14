import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { environmentPresentations } from "../state/presentation";
import {
  deriveQuotaMeterSnapshot,
  type QuotaModelKey,
  type QuotaNoteKind,
} from "./quotaMeter.logic";

const MODEL_NAMES: Record<QuotaModelKey, string> = {
  neon: "Neon",
  fable: "Fable",
  opus: "Opus",
  sonnet: "Sonnet",
  agy3p: "AGY 3P",
  claude: "Claude",
  claudeSpend: "Claude",
};

// Themes may override --mocha-bar-height to restyle every bar without touching this file.
const BAR_HEIGHT = "var(--mocha-bar-height, 4px)";
const BAR_SHAPE = { height: BAR_HEIGHT, borderRadius: `calc(${BAR_HEIGHT} / 2)` } as const;

function QuotaLaneBar({
  color,
  usedPercent,
  exhausted,
}: {
  readonly color: string;
  readonly usedPercent: number;
  readonly exhausted: boolean;
}) {
  const width = exhausted ? 100 : Math.max(0, Math.min(100, usedPercent));
  return (
    <div className="relative w-full" style={{ height: BAR_HEIGHT }}>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
      <span
        className="absolute top-0 left-0 transition-[width] duration-200"
        style={
          exhausted
            ? {
                ...BAR_SHAPE,
                width: `${width}%`,
                backgroundColor: "transparent",
                boxShadow: `inset 0 0 0 1px ${color}`,
                transitionTimingFunction: "cubic-bezier(.23,1,.32,1)",
              }
            : {
                ...BAR_SHAPE,
                width: `${width}%`,
                backgroundColor: color,
                transitionTimingFunction: "cubic-bezier(.23,1,.32,1)",
              }
        }
      />
    </div>
  );
}

function QuotaNote({ kind }: { readonly kind: QuotaNoteKind }) {
  if (kind === "fable_out_opus_available") {
    return <T>Fable out: Opus covers heavy work until reset</T>;
  }
  if (kind === "fable_out") {
    return <T>Fable out until reset</T>;
  }
  return <T>Neon out until reset</T>;
}

export function QuotaMeter() {
  const gt = useGT();
  const [now, setNow] = useState(() => Date.now());
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const snapshot = deriveQuotaMeterSnapshot(presentations, now);

  if (!snapshot.hasData) return null;

  return (
    <div data-mocha-quota="" className="shrink-0 border-t border-border/60 px-2.5 py-2">
      <Popover onOpenChange={() => setNow(Date.now())}>
        <PopoverTrigger
          aria-label={gt`Model quota details`}
          render={
            <button
              type="button"
              className="grid w-full cursor-pointer gap-2 rounded-sm px-1 py-0.5 text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring"
            />
          }
        >
          {snapshot.lanes.map((lane) => {
            const name = MODEL_NAMES[lane.id];
            return (
              <div key={lane.id} className="grid gap-1">
                <div className="flex items-center justify-between gap-2 font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground">
                  <span>
                    {lane.exhausted
                      ? gt`${{ name }} out`
                      : gt`${{ name }} ${{ percent: lane.usedPercent }}%`}
                  </span>
                  {lane.resetLabel ? (
                    <span>
                      {lane.exhausted ? lane.resetLabel : gt`resets ${{ reset: lane.resetLabel }}`}
                    </span>
                  ) : null}
                </div>
                <QuotaLaneBar
                  color={lane.color}
                  usedPercent={lane.usedPercent}
                  exhausted={lane.exhausted}
                />
              </div>
            );
          })}
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="md" padding="compact">
          <div className="grid gap-3">
            <div
              data-mocha-quota-header=""
              className="font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground"
            >
              <T>[ Quota ]</T>
            </div>
            <div className="grid gap-2.5">
              {snapshot.details.map((row) => {
                const name = MODEL_NAMES[row.model];
                return (
                  <div key={row.key} className="flex items-center gap-3">
                    <div className="w-28 shrink-0 whitespace-nowrap text-xs text-foreground">
                      <span>{name}</span>
                      {row.sublabel ? (
                        <span className="ml-1 text-2xs text-muted-foreground">{row.sublabel}</span>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <QuotaLaneBar
                        color={row.color}
                        usedPercent={row.usedPercent}
                        exhausted={row.exhausted}
                      />
                    </div>
                    <span
                      className={
                        row.exhausted
                          ? "shrink-0 font-mono text-2xs leading-3.75 tabular-nums text-destructive"
                          : "shrink-0 font-mono text-2xs leading-3.75 tabular-nums text-muted-foreground"
                      }
                    >
                      {row.exhausted
                        ? row.resetLabel
                          ? gt`out · ${{ reset: row.resetLabel }}`
                          : gt`out`
                        : row.resetLabel
                          ? `${row.usedPercent}% · ${row.resetLabel}`
                          : `${row.usedPercent}%`}
                    </span>
                  </div>
                );
              })}
            </div>
            {snapshot.noteKind ? (
              <div className="border-t border-border/60 pt-2 font-mono text-2xs leading-3.75 tracking-wide text-muted-foreground">
                <QuotaNote kind={snapshot.noteKind} />
              </div>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
