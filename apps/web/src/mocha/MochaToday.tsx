import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { ProjectFolderCost } from "@t3tools/shared/usageMerge";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { formatGlanceTime, safeExternalUrl, type GlanceEvent } from "./ambientGlance.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { deriveAgenda, feedMoment } from "./mochaPlanner.logic";
import { deriveProjectCostBreakdown } from "./projectCost.logic";
import {
  MOCHA_LINE_ACTION,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { useMonthCost, type WindowCost } from "./useMonthCost";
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

const QUIET_ACTION =
  "rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** Mounted only while open, so Home reads projects and thread worktrees only when asked. */
function ProjectCostList({ folders }: { readonly folders: readonly ProjectFolderCost[] }) {
  const gt = useGT();
  const projects = useProjects();
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const breakdown = deriveProjectCostBreakdown({
    folders,
    projects: projects.map((project) => ({
      key: scopedProjectKey({ environmentId: project.environmentId, projectId: project.id }),
      title: project.title,
      workspaceRoot: project.workspaceRoot,
    })),
    worktrees: shells.flatMap((shell) =>
      shell.worktreePath === null
        ? []
        : [
            {
              projectKey: scopedProjectKey({
                environmentId: shell.environmentId,
                projectId: shell.projectId,
              }),
              path: shell.worktreePath,
            },
          ],
    ),
  });
  if (breakdown === null) return null;
  const rows = [
    ...breakdown.rows.map((row) => ({ ...row, masked: true })),
    ...(breakdown.otherProjects === null
      ? []
      : [
          {
            key: "other",
            label: gt({ context: "projects outside the five costliest" })`Other projects`,
            ...breakdown.otherProjects,
            masked: false,
          },
        ]),
    ...(breakdown.noFolder === null
      ? []
      : [
          {
            key: "no-folder",
            label: gt({ context: "usage whose transcript names no folder" })`No folder recorded`,
            ...breakdown.noFolder,
            masked: false,
          },
        ]),
  ];
  return (
    <ul className="grid w-full max-w-sm grid-cols-[minmax(0,1fr)_auto_auto] gap-x-(--mocha-space-row) font-mono text-xs tabular-nums">
      {rows.map((row) => (
        <li key={row.key} className="contents">
          <span className="min-w-0 truncate text-foreground">
            {row.masked ? <MochaBroadcastText text={row.label} /> : row.label}
          </span>
          <span data-mocha-sensitive="" className="text-right text-muted-foreground">
            {formatUsd(row.costUsd)}
          </span>
          <span className="text-right text-muted-foreground">{percent.format(row.share)}</span>
        </li>
      ))}
    </ul>
  );
}

function MoneyLine({ month }: { readonly month: WindowCost | null }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  if (month === null) return null;
  return (
    <div className="grid justify-items-start gap-(--mocha-space-mark)">
      <Link to="/usage" data-mocha-sensitive="" className={cn(MOCHA_MONO_LABEL, QUIET_ACTION)}>
        {gt`${{ cost: formatUsd(month.costUsd) }} this month · API estimate`}
      </Link>
      {month.projectFolders.length > 0 ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(MOCHA_MONO_LABEL, QUIET_ACTION, "cursor-pointer")}
        >
          <span aria-hidden>{open ? "▾ " : "▸ "}</span>
          <T>Cost by project</T>
        </button>
      ) : null}
      {open ? <ProjectCostList folders={month.projectFolders} /> : null}
    </div>
  );
}

/**
 * Today's calendar, the next thing after it when today is done, and the month's usage. Nothing
 * without a calendar feed or a priced month.
 */
export function MochaToday(props: { readonly now: number }) {
  const gt = useGT();
  const feed = useWorkspaceFeed();
  const month = useMonthCost(props.now);
  const agenda = deriveAgenda(feed?.events ?? [], props.now);
  if (feed === null && month === null) return null;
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
        ) : feed === null ? null : (
          <p className={MOCHA_MONO_LABEL}>{gt`Nothing scheduled`}</p>
        )}
        <MoneyLine month={month} />
      </div>
    </section>
  );
}
