import { T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import {
  findMochaProject,
  useMochaHubRoot,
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
import {
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";

/** One line, red only for a real fault or warning. Opening it shows aligned `LABEL  value` rows. */
export function MacJobsPanel(props: { readonly now: number }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const projects = useProjects();
  const pinnedHub = useMochaHubRoot();
  const mocha = findMochaProject(projects, pinnedHub);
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
  const nextAt = status.next ? formatQuotaReset(Date.parse(status.next.at), props.now) : null;
  const tailscaleFaults = status.faults.filter((item) => item.kind.startsWith("tailscale"));
  const jobFaults = status.faults.filter((item) => item.kind === "exit" || item.kind === "task");

  const tailscaleValue = (() => {
    const tailscale = status.tailscale;
    if (tailscale === null) return null;
    const parts = [tailscale.state];
    if (tailscale.onlinePeers !== null && tailscale.totalPeers !== null) {
      parts.push(gt`${{ online: tailscale.onlinePeers }}/${{ total: tailscale.totalPeers }} peers`);
    }
    for (const item of tailscaleFaults) {
      if (item.kind === "tailscale-update") parts.push(gt`update available`);
      else if (item.kind === "tailscale-health") parts.push(item.message);
    }
    if (tailscaleFaults.length === 0 && tailscale.version !== null) parts.push(tailscale.version);
    return parts.join(" · ");
  })();

  const jobsValue =
    jobFaults.length === 0
      ? gt`${{ ok: status.jobsOk }}/${{ total: status.jobsTotal }} ok`
      : jobFaults
          .map((item) =>
            item.kind === "exit"
              ? gt`${{ label: item.label }} exit ${{ code: item.exitCode }}`
              : item.kind === "task"
                ? gt`${{ label: item.label }} failed`
                : "",
          )
          .join(" · ");

  const faultParts = [
    status.diskLow ? gt`${{ free: status.diskFreeGb }} GB free` : null,
    tailscaleFaults.length > 0 ? tailscaleValue : null,
    jobFaults.length > 0 ? jobsValue : null,
  ].filter((text) => text !== null);
  const nominalParts = [
    status.jobsTotal > 0 ? jobsValue : null,
    status.diskFreeGb !== null ? gt`${{ free: status.diskFreeGb }} GB free` : null,
    status.staleHours !== null ? gt`${{ hours: status.staleHours }}h old` : null,
  ].filter((text) => text !== null);

  return (
    <section aria-labelledby="mocha-mac" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-mac">
          <T>System</T>
        </MochaSectionLabel>
        {status.tone === "empty" ? null : (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(
              MOCHA_MONO_LABEL,
              "min-w-0 cursor-pointer truncate rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
              faultParts.length > 0 && "text-destructive hover:text-destructive",
            )}
          >
            <span role="status">
              {(faultParts.length > 0 ? faultParts : nominalParts).join(" · ")}
            </span>
          </button>
        )}
      </div>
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
      ) : open ? (
        <dl
          className={cn(
            MOCHA_MONO_LABEL,
            "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-(--mocha-space-body) gap-y-(--mocha-space-mark)",
          )}
        >
          {status.diskFreeGb !== null ? (
            <HealthRow label={gt`Disk`} fault={status.diskLow}>
              {gt`${{ free: status.diskFreeGb }} GB free`}
            </HealthRow>
          ) : null}
          {tailscaleValue !== null ? (
            <HealthRow label={gt`Tailscale`} fault={tailscaleFaults.length > 0}>
              {tailscaleValue}
            </HealthRow>
          ) : null}
          {status.memoryFreePercent !== null ? (
            <HealthRow label={gt`Memory`}>
              {gt`${{ percent: status.memoryFreePercent }}% free`}
            </HealthRow>
          ) : null}
          {status.battery !== null ? (
            <HealthRow label={gt`Battery`}>
              {status.battery.charging
                ? gt`${{ percent: status.battery.percent }}% · charging`
                : gt`${{ percent: status.battery.percent }}% · on battery`}
            </HealthRow>
          ) : null}
          {status.jobsTotal > 0 ? (
            <HealthRow label={gt`Jobs`} fault={jobFaults.length > 0}>
              {jobsValue}
            </HealthRow>
          ) : null}
          {status.staleHours !== null ? (
            <HealthRow label={gt`Report`}>{gt`${{ hours: status.staleHours }}h old`}</HealthRow>
          ) : status.next && nextAt ? (
            <HealthRow label={gt`Next`} trailing={nextAt}>
              {status.next.title}
            </HealthRow>
          ) : null}
        </dl>
      ) : null}
    </section>
  );
}

/** One `LABEL  value` line; red only when the row is a real fault or warning. */
function HealthRow(props: {
  readonly label: string;
  readonly fault?: boolean;
  readonly trailing?: string;
  readonly children: ReactNode;
}) {
  return (
    <>
      <dt className="truncate">{props.label}</dt>
      <dd
        className={cn(
          "flex min-w-0 items-baseline justify-between gap-(--mocha-space-row) whitespace-nowrap",
          props.fault ? "text-destructive" : "text-foreground",
        )}
      >
        <span className="min-w-0 truncate">{props.children}</span>
        {props.trailing ? (
          <span className="shrink-0 text-muted-foreground">{props.trailing}</span>
        ) : null}
      </dd>
    </>
  );
}
