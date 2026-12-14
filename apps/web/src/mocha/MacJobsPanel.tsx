import { T, useGT } from "gt-react";

import {
  MOCHA_PROJECT_ID,
  MOCHA_WORKSPACE_ROOT,
} from "../components/skillCandidates/skillCandidates.logic";
import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { formatQuotaReset } from "./quotaMeter.logic";
import { deriveMacJobsStatus, MAC_HEALTH_PATH, parseMacHealth } from "./macJobs.logic";
import { MOCHA_MONO_LABEL, MochaSectionLabel } from "./MochaSectionLabel";

/** Dark cockpit: one calm line while the Mac is fine, red rows only for a real fault. */
export function MacJobsPanel(props: { readonly now: number }) {
  const gt = useGT();
  const projects = useProjects();
  const mocha =
    projects.find((project) => project.id === MOCHA_PROJECT_ID) ??
    projects.find((project) => project.workspaceRoot === MOCHA_WORKSPACE_ROOT) ??
    null;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const access = useFilesystemReadAccess(mocha?.environmentId ?? null);
  const healthRead = useEnvironmentQuery(
    mocha && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: mocha.environmentId,
          input: { cwd: mocha.workspaceRoot, relativePath: MAC_HEALTH_PATH, allowMissing: true },
        })
      : null,
  );
  const tasksEnvironmentId = mocha?.environmentId ?? primaryEnvironmentId;
  const tasksQuery = useEnvironmentQuery(
    tasksEnvironmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId: tasksEnvironmentId, input: {} }),
  );

  const file = healthRead.data;
  const health = file && file.exists !== false ? parseMacHealth(file.contents) : null;
  const unparsable = file !== null && file.exists !== false && health === null;
  const status = deriveMacJobsStatus(health, tasksQuery.data?.tasks ?? [], props.now);
  const fault = status.tone === "fault";
  const nextAt = status.next ? formatQuotaReset(Date.parse(status.next.at), props.now) : null;

  return (
    <section aria-labelledby="mocha-mac" className="grid gap-2">
      <MochaSectionLabel id="mocha-mac">
        <T>Mac · Jobs</T>
      </MochaSectionLabel>
      {status.tone === "empty" ? (
        <p className="text-xs text-muted-foreground">
          {unparsable ? (
            <T>state/mac-health.json is not a health report</T>
          ) : mocha === null ? (
            <T>Add the Mocha hub as a project to see Mac health</T>
          ) : (
            <T>No health report yet. Run scripts/mocha-mac-health.mjs</T>
          )}
        </p>
      ) : (
        <p className={cn(MOCHA_MONO_LABEL, fault && "text-destructive")} role="status">
          {fault
            ? gt`Needs attention`
            : status.diskFreeGb === null
              ? gt`Nominal · ${{ count: status.jobsOk }} jobs ok`
              : gt`Nominal · ${{ free: status.diskFreeGb }} GB free · ${{ count: status.jobsOk }} jobs ok`}
        </p>
      )}
      {fault ? (
        <ul className="grid gap-1">
          {status.faults.map((item) => (
            <li
              key={item.kind === "disk" ? "disk" : `${item.kind}:${item.label}`}
              className="flex items-baseline justify-between gap-3 text-xs"
            >
              <span className="min-w-0 truncate text-foreground">
                {item.kind === "disk" ? <T>Disk</T> : item.label}
              </span>
              <span className="shrink-0 font-mono text-2xs tabular-nums text-destructive">
                {item.kind === "disk"
                  ? gt`${{ free: item.freeGb }} GB free`
                  : item.kind === "exit"
                    ? gt`exit ${{ code: item.exitCode }}`
                    : gt`last run failed`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {status.staleHours !== null ? (
        <p className={MOCHA_MONO_LABEL}>{gt`Report ${{ hours: status.staleHours }}h old`}</p>
      ) : status.next && nextAt ? (
        <p
          className={cn(
            MOCHA_MONO_LABEL,
            "flex items-baseline justify-between gap-2 whitespace-nowrap",
          )}
        >
          <span className="min-w-0 truncate">{gt`Next · ${{ title: status.next.title }}`}</span>
          <span className="shrink-0 tabular-nums">{nextAt}</span>
        </p>
      ) : null}
    </section>
  );
}
