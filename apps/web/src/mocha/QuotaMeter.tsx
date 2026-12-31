import { useAtomValue } from "@effect/atom-react";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, GaugeIcon } from "lucide-react";
import { Fragment, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { environmentPresentations } from "../state/presentation";
import { formatForecastGap, formatForecastTime, pickEarliestForecast } from "./quotaForecast.logic";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import {
  compactWindow,
  deriveQuotaMeterSnapshot,
  quotaName,
  type QuotaLane,
  type QuotaNoteKind,
} from "./quotaMeter.logic";
import { resetPinnedQuotaKeys, togglePinnedQuotaKey, usePinnedQuotaKeys } from "./quotaMeterPrefs";

const COLLAPSED_STORAGE_KEY = "mocha:quota-meter-collapsed:v1";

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
    <div data-mocha-track="" className="relative w-full" style={{ height: BAR_HEIGHT }}>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
      <span
        data-mocha-bar=""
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
  return (
    <span data-mocha-sensitive="">
      {gt`${{ name }} runs out ~${{ time }}, ${{ gap }} before reset`}
    </span>
  );
}

/** The lanes as text, `Claude 5h 0% · 7d 99%`. A model is named once for its run of windows. */
function CompactLanes({ lanes }: { readonly lanes: readonly QuotaLane[] }) {
  const gt = useGT();
  return lanes.map((lane, index) => {
    const model = quotaName(lane.model, null);
    const previous = lanes[index - 1];
    const win = compactWindow(lane.sublabel);
    const named =
      win === null || previous === undefined || quotaName(previous.model, null) !== model;
    return (
      <Fragment key={lane.key}>
        {index > 0 ? "\u00a0· " : null}
        <span className="whitespace-nowrap">
          {named ? (
            <span
              aria-hidden
              className="mr-(--mocha-space-mark) inline-block size-1.5 align-middle"
              style={{ backgroundColor: lane.color }}
            />
          ) : null}
          {named ? quotaName(lane.model, lane.sublabel) : win}{" "}
          <span data-mocha-sensitive="" className={lane.exhausted ? "text-destructive" : undefined}>
            {lane.exhausted ? gt`out` : `${lane.usedPercent}%`}
          </span>
        </span>
      </Fragment>
    );
  });
}

export function QuotaMeter() {
  const gt = useGT();
  const [storedCollapsed, setCollapsed] = useLocalStorage(
    COLLAPSED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const meterRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const pinnedKeys = usePinnedQuotaKeys();
  const snapshot = deriveQuotaMeterSnapshot(presentations, now, pinnedKeys);

  if (!snapshot.hasData) return null;

  const shownKeys = snapshot.lanes.map((lane) => lane.key);
  const soonest = pickEarliestForecast(snapshot.details);
  // With nothing pinned the meter is already one line, so there is nothing to collapse.
  const canCollapse = snapshot.lanes.length > 0;
  const collapsed = canCollapse && storedCollapsed;
  const detailsLabel = gt`Model quota details`;
  const Chevron = collapsed ? ChevronRightIcon : ChevronDownIcon;

  return (
    <div
      ref={meterRef}
      data-mocha-quota=""
      className={cn(
        "shrink-0 border-t border-border/60 px-(--mocha-space-row) py-(--mocha-space-row)",
        collapsed && "flex items-center gap-(--mocha-space-mark)",
      )}
    >
      {canCollapse ? (
        <Tooltip disabled={!collapsed}>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => setCollapsed(!collapsed)}
                className={`flex min-h-6 w-full min-w-0 cursor-pointer items-center justify-between gap-(--mocha-space-row) rounded-sm px-(--mocha-space-mark) text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring ${MOCHA_LABEL}`}
              />
            }
          >
            {collapsed ? (
              <span className="line-clamp-2">
                <span className="sr-only">
                  <T>Quota</T>
                </span>{" "}
                <CompactLanes lanes={snapshot.lanes} />
              </span>
            ) : (
              <span className="truncate">
                <T>Quota</T>
              </span>
            )}
            <Chevron className="size-3.5 shrink-0" aria-hidden />
          </TooltipTrigger>
          <TooltipPopup describesTrigger={false}>
            <CompactLanes lanes={snapshot.lanes} />
          </TooltipPopup>
        </Tooltip>
      ) : null}
      <Popover onOpenChange={() => setNow(Date.now())}>
        <Tooltip disabled={!collapsed}>
          <TooltipTrigger
            render={
              <PopoverTrigger
                aria-label={detailsLabel}
                render={
                  collapsed ? (
                    <Button size="icon-xs" variant="ghost" />
                  ) : (
                    <button
                      type="button"
                      className="grid w-full cursor-pointer gap-(--mocha-space-row) rounded-sm px-(--mocha-space-mark) py-0.5 text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring"
                    />
                  )
                }
              />
            }
          >
            {collapsed ? <GaugeIcon aria-hidden /> : null}
            {!canCollapse ? (
              <span className={MOCHA_LABEL}>
                <T>Quota</T>
              </span>
            ) : null}
            {(collapsed ? [] : snapshot.lanes).map((lane) => {
              const name = quotaName(lane.model, lane.sublabel);
              return (
                <div key={lane.key} className="grid gap-(--mocha-space-mark)">
                  <div
                    className={`grid grid-cols-[minmax(0,1fr)_2.5rem_6.25rem] items-baseline gap-x-(--mocha-space-row) whitespace-nowrap ${MOCHA_LABEL}`}
                  >
                    <span className="truncate">{name}</span>
                    <span
                      data-mocha-sensitive=""
                      className={lane.exhausted ? "text-right text-destructive" : "text-right"}
                    >
                      {lane.exhausted ? gt`out` : `${lane.usedPercent}%`}
                    </span>
                    <span data-mocha-sensitive="" className="text-right">
                      {lane.resetLabel ?? "-"}
                    </span>
                  </div>
                  <QuotaLaneBar
                    color={lane.color}
                    usedPercent={lane.usedPercent}
                    exhausted={lane.exhausted}
                  />
                </div>
              );
            })}
          </TooltipTrigger>
          <TooltipPopup describesTrigger={false}>{detailsLabel}</TooltipPopup>
        </Tooltip>
        <PopoverPopup anchor={meterRef} side="top" align="start" width="md" padding="compact">
          <div className="grid gap-(--mocha-space-body)">
            <div
              data-mocha-quota-header=""
              className={`flex items-center justify-between gap-(--mocha-space-row) ${MOCHA_LABEL}`}
            >
              <T>Quota</T>
              {snapshot.isCustomized ? (
                <button type="button" onClick={resetPinnedQuotaKeys} className={MOCHA_LINK}>
                  <T>Reset</T>
                </button>
              ) : (
                <span>
                  <T>Click a row to pin it</T>
                </span>
              )}
            </div>
            <div className="grid gap-0.5">
              {snapshot.details.map((row) => {
                const name = quotaName(row.model, null);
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
                      data-mocha-sensitive=""
                      className={
                        row.exhausted
                          ? "whitespace-nowrap text-right text-xs leading-4 tabular-nums text-destructive"
                          : "whitespace-nowrap text-right text-xs leading-4 tabular-nums text-muted-foreground"
                      }
                    >
                      {row.exhausted ? gt`out` : `${row.usedPercent}%`}
                    </span>
                    <span
                      data-mocha-sensitive=""
                      className="whitespace-nowrap text-right text-xs leading-4 tabular-nums text-muted-foreground"
                    >
                      {row.resetLabel ?? "-"}
                    </span>
                    {row.exhaustsAt !== null ? (
                      <span
                        data-mocha-sensitive=""
                        className="col-span-3 col-start-3 whitespace-nowrap text-right text-xs leading-4 tabular-nums text-destructive"
                      >
                        {`→ 100% ${formatForecastTime(row.exhaustsAt, now)}`}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {snapshot.noteKind || soonest ? (
              <div className="grid gap-(--mocha-space-mark) border-t border-border/60 pt-(--mocha-space-row) text-xs text-muted-foreground">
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
