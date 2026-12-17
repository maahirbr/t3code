import { Link } from "@tanstack/react-router";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { T, useGT } from "gt-react";

import { cn } from "../lib/utils";
import { formatGlanceTime, safeExternalUrl, type GlanceEvent } from "./ambientGlance.logic";
import { deriveAgenda, feedMoment } from "./mochaPlanner.logic";
import {
  MOCHA_LINE_ACTION,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { useMonthCost } from "./useMonthCost";
import { useWorkspaceFeed } from "./useWorkspaceFeed";

const shortDay = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric" });

function EventRow(props: {
  readonly event: GlanceEvent;
  readonly day?: string;
  readonly past?: boolean;
}) {
  const gt = useGT();
  const { event } = props;
  const joinUrl = props.past ? undefined : safeExternalUrl(event.joinUrl);
  const allDay = feedMoment(event.startsAt)?.at === null;
  return (
    <li className="flex items-baseline gap-(--mocha-space-row) text-xs">
      <span className={cn(MOCHA_MONO_LABEL, "min-w-11 shrink-0")}>
        {[props.day, allDay ? gt`All day` : formatGlanceTime(event.startsAt)]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span
        data-mocha-sensitive=""
        className={cn(
          "min-w-0 flex-1 truncate",
          props.past ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {event.title}
      </span>
      {joinUrl ? (
        <a
          href={joinUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
        >
          <T>Join</T>
        </a>
      ) : null}
    </li>
  );
}

function MoneyLine({ now }: { readonly now: number }) {
  const gt = useGT();
  const cost = useMonthCost(now);
  if (cost === null) return null;
  return (
    <Link
      to="/usage"
      data-mocha-sensitive=""
      className={cn(
        MOCHA_MONO_LABEL,
        "justify-self-start rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      {gt`${{ cost: formatUsd(cost) }} this month · API estimate`}
    </Link>
  );
}

/** Today's calendar, the next thing after it when today is done, and the month's usage. */
export function MochaToday(props: { readonly now: number }) {
  const gt = useGT();
  const feed = useWorkspaceFeed();
  const agenda = deriveAgenda(feed?.events ?? [], props.now);
  return (
    <section aria-labelledby="mocha-today" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-today">
        <T>Today</T>
      </MochaSectionLabel>
      <div className="grid gap-(--mocha-space-row)">
        {agenda.today.length > 0 || agenda.next !== null ? (
          <ul className="grid gap-(--mocha-space-row)">
            {agenda.today.map(({ event, past }) => (
              <EventRow key={event.id} event={event} past={past} />
            ))}
            {agenda.next ? (
              <EventRow event={agenda.next.event} day={shortDay.format(agenda.next.start)} />
            ) : null}
          </ul>
        ) : (
          <p className={MOCHA_MONO_LABEL}>
            {feed === null ? gt`Calendar not synced yet` : gt`Nothing scheduled`}
          </p>
        )}
        <MoneyLine now={props.now} />
      </div>
    </section>
  );
}
