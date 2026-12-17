import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { environmentPresentations } from "../state/presentation";
import { formatForecastGap, formatForecastTime, pickEarliestForecast } from "./quotaForecast.logic";
import {
  deriveQuotaMeterSnapshot,
  type QuotaModelKey,
  type QuotaNoteKind,
} from "./quotaMeter.logic";
import { resetPinnedQuotaKeys, togglePinnedQuotaKey, usePinnedQuotaKeys } from "./quotaMeterPrefs";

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
const MONO_LABEL =
  "font-mono text-2xs leading-3.75 tracking-wide uppercase tabular-nums text-muted-foreground";

function compactWindow(sublabel: string | null): string | null {
  if (sublabel === "weekly") return "7d";
  if (sublabel === "monthly") return "mo";
  return sublabel;
}

function quotaName(model: QuotaModelKey, sublabel: string | null): string {
  const win = compactWindow(sublabel);
  return win ? `${MODEL_NAMES[model]} ${win}` : MODEL_NAMES[model];
}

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

function ForecastSummary({
  name,
  time,
  gap,
}: {
  readonly name: string;
  readonly time: string;
  readonly gap: string;
}) {
  const gt = useGT();
  return <span>{gt`${{ name }} runs out ~${{ time }}, ${{ gap }} before reset`}</span>;
}

export function QuotaMeter() {
  const gt = useGT();
  const [now, setNow] = useState(() => Date.now());
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const pinnedKeys = usePinnedQuotaKeys();
  const snapshot = deriveQuotaMeterSnapshot(presentations, now, pinnedKeys);

  if (!snapshot.hasData) return null;

  const shownKeys = snapshot.lanes.map((lane) => lane.key);
  const soonest = pickEarliestForecast(snapshot.details);

  return (
    <div
      data-mocha-quota=""
      className="shrink-0 border-t border-border/60 px-(--mocha-space-row) py-(--mocha-space-row)"
    >
      <Popover onOpenChange={() => setNow(Date.now())}>
        <PopoverTrigger
          aria-label={gt`Model quota details`}
          render={
            <button
              type="button"
              className="grid w-full cursor-pointer gap-(--mocha-space-row) rounded-sm px-(--mocha-space-mark) py-0.5 text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring"
            />
          }
        >
          {snapshot.lanes.length === 0 ? (
            <span className={MONO_LABEL}>
              <T>[ Quota ]</T>
            </span>
          ) : null}
          {snapshot.lanes.map((lane) => {
            const win = compactWindow(lane.sublabel);
            const name = win ? `${MODEL_NAMES[lane.model]} ${win}` : MODEL_NAMES[lane.model];
            return (
              <div key={lane.key} className="grid gap-(--mocha-space-mark)">
                <div
                  className={`grid grid-cols-[minmax(0,1fr)_2.5rem_6.25rem] items-baseline gap-x-(--mocha-space-row) whitespace-nowrap ${MONO_LABEL}`}
                >
                  <span className="truncate">{name}</span>
                  <span className={lane.exhausted ? "text-right text-destructive" : "text-right"}>
                    {lane.exhausted ? gt`out` : `${lane.usedPercent}%`}
                  </span>
                  <span className="text-right">{lane.resetLabel ?? "-"}</span>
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
          <div className="grid gap-(--mocha-space-body)">
            <div
              data-mocha-quota-header=""
              className={`flex items-center justify-between gap-(--mocha-space-row) ${MONO_LABEL}`}
            >
              <T>[ Quota ]</T>
              {snapshot.isCustomized ? (
                <button
                  type="button"
                  onClick={resetPinnedQuotaKeys}
                  className="cursor-pointer rounded-sm px-1 uppercase transition-colors duration-200 ease-out hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring"
                >
                  <T>Reset</T>
                </button>
              ) : (
                <span className="normal-case opacity-70">
                  <T>click row to pin</T>
                </span>
              )}
            </div>
            <div className="grid gap-0.5">
              {snapshot.details.map((row) => {
                const name = MODEL_NAMES[row.model];
                const win = compactWindow(row.sublabel);
                return (
                  <button
                    key={row.key}
                    type="button"
                    aria-pressed={row.pinned}
                    onClick={() => togglePinnedQuotaKey(row.key, snapshot.details, shownKeys)}
                    className="-mx-(--mocha-space-mark) grid cursor-pointer grid-cols-[auto_6.5rem_minmax(0,1fr)_2.5rem_6.25rem] items-center gap-x-(--mocha-space-row) rounded-sm px-(--mocha-space-mark) py-(--mocha-space-mark) text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring"
                  >
                    <span
                      aria-hidden
                      className="size-1.5 shrink-0"
                      style={
                        row.pinned
                          ? { backgroundColor: row.color }
                          : { boxShadow: "inset 0 0 0 1px var(--border)" }
                      }
                    />
                    <span className="truncate whitespace-nowrap text-xs text-foreground">
                      <span>{name}</span>
                      {win ? (
                        <span className="ml-1 text-2xs text-muted-foreground">{win}</span>
                      ) : null}
                    </span>
                    <div className="min-w-0">
                      <QuotaLaneBar
                        color={row.color}
                        usedPercent={row.usedPercent}
                        exhausted={row.exhausted}
                      />
                    </div>
                    <span
                      className={
                        row.exhausted
                          ? "whitespace-nowrap text-right font-mono text-2xs leading-3.75 tabular-nums text-destructive"
                          : "whitespace-nowrap text-right font-mono text-2xs leading-3.75 tabular-nums text-muted-foreground"
                      }
                    >
                      {row.exhausted ? gt`out` : `${row.usedPercent}%`}
                    </span>
                    <span className="whitespace-nowrap text-right font-mono text-2xs leading-3.75 tabular-nums text-muted-foreground">
                      {row.resetLabel ?? "-"}
                    </span>
                    {row.exhaustsAt !== null ? (
                      <span className="col-span-3 col-start-3 whitespace-nowrap text-right font-mono text-2xs leading-3.75 tabular-nums text-destructive">
                        {`→ 100% ${formatForecastTime(row.exhaustsAt, now)}`}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {snapshot.noteKind || soonest ? (
              <div className="grid gap-(--mocha-space-mark) border-t border-border/60 pt-(--mocha-space-row) font-mono text-2xs leading-3.75 tracking-wide text-muted-foreground">
                {snapshot.noteKind ? <QuotaNote kind={snapshot.noteKind} /> : null}
                {soonest ? (
                  <ForecastSummary
                    name={quotaName(soonest.model, soonest.sublabel)}
                    time={formatForecastTime(soonest.exhaustsAt, now)}
                    gap={formatForecastGap(soonest.resetsAt - soonest.exhaustsAt)}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
