import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { cn } from "../lib/utils";
import { environmentPresentations } from "../state/presentation";
import type { GithubFeed } from "./ambientGlance.logic";
import { formatClock } from "./localTime.logic";
import { derivePlannerDays, type DayEntry, type PlannerDay } from "./mochaPlanner.logic";
import { MOCHA_MONO_LABEL, MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import { useWorkspaceFeed } from "./useWorkspaceFeed";

const MAX_MARKS = 4;
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const fullDay = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "short",
});

/** Solid for an event, outlined for a release, the model's colour for its quota reset. */
function DayMark({ entry }: { readonly entry: DayEntry }) {
  return (
    <i
      className="size-1.5 rounded-xs"
      style={
        entry.kind === "release"
          ? { boxShadow: "inset 0 0 0 1px var(--foreground)" }
          : { backgroundColor: entry.hue ?? "var(--foreground)" }
      }
    />
  );
}

function PlannerCell({ day, today }: { readonly day: PlannerDay; readonly today: boolean }) {
  const gt = useGT();
  const lines = day.entries.map((entry) => ({
    id: entry.id,
    time: entry.at === null ? gt`All day` : formatClock(entry.at),
    text:
      entry.kind === "reset"
        ? gt`${{ name: entry.label }} resets`
        : entry.kind === "release"
          ? gt`${{ name: entry.label }} released`
          : entry.label,
  }));
  const date = fullDay.format(day.start);
  return (
    <li className="min-w-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-current={today ? "date" : undefined}
              aria-label={[
                date,
                ...(lines.length > 0
                  ? lines.map((line) => `${line.time} ${line.text}`)
                  : [gt`Nothing planned`]),
              ].join(", ")}
              className={cn(
                MOCHA_MONO_LABEL,
                "flex w-full cursor-default flex-col items-center gap-(--mocha-space-mark) rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring max-sm:tracking-normal",
                today && "text-foreground",
              )}
            />
          }
        >
          <span>{weekday.format(day.start)}</span>
          <span className={cn("text-sm", lines.length > 0 && "text-foreground")}>
            {new Date(day.start).getDate()}
          </span>
          <span aria-hidden className="flex h-1.5 gap-0.5">
            {day.entries.slice(0, MAX_MARKS).map((entry) => (
              <DayMark key={entry.id} entry={entry} />
            ))}
          </span>
        </TooltipTrigger>
        <TooltipPopup>
          <div className="grid gap-(--mocha-space-mark)">
            <span>{date}</span>
            {lines.length === 0 ? (
              <span className="text-muted-foreground">
                <T>Nothing planned</T>
              </span>
            ) : (
              lines.map((line) => (
                <span key={line.id} className="flex gap-(--mocha-space-row)">
                  <span className="shrink-0 tabular-nums text-muted-foreground">{line.time}</span>
                  <span data-mocha-sensitive="" className="min-w-0">
                    {line.text}
                  </span>
                </span>
              ))
            )}
          </div>
        </TooltipPopup>
      </Tooltip>
    </li>
  );
}

/** Two weeks, as two rows of seven days where narrow: meetings, GitHub releases and quota resets, one tooltip a day. Nothing when every day is empty. */
export function MochaPlannerStrip(props: {
  readonly github: GithubFeed | null;
  readonly now: number;
}) {
  const workspace = useWorkspaceFeed();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const days = derivePlannerDays({
    now: props.now,
    events: workspace?.events ?? [],
    releases: props.github?.releases ?? [],
    resets: deriveQuotaMeterSnapshot(presentations, props.now).details,
  });
  if (days.every((day) => day.entries.length === 0)) return null;
  return (
    <section aria-labelledby="mocha-planner" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-planner">
        <T>Next 14 days</T>
      </MochaSectionLabel>
      <ol className="grid grid-cols-7 gap-y-(--mocha-space-body) sm:grid-cols-[repeat(14,minmax(0,1fr))] xl:grid-cols-7 rounded-(--radius) bg-card px-(--mocha-space-row) py-(--mocha-space-body)">
        {days.map((day, index) => (
          <PlannerCell key={day.key} day={day} today={index === 0} />
        ))}
      </ol>
    </section>
  );
}
