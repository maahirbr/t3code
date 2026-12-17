import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { cn } from "../lib/utils";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MOCHA_LINE_ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { formatQuotaReset } from "./quotaMeter.logic";
import { queuedLaunches, type QueuedLaunch } from "./runAtReset.logic";

/** `QUEUED · 17:32  title  CANCEL` for every launch waiting on a reset in this environment. */
export function MochaQueuedLaunches(props: {
  readonly environmentId: EnvironmentId;
  readonly now: number;
  readonly canOperate: boolean;
  readonly onCancelled: (task: QueuedLaunch) => void;
  readonly onError: (message: string) => void;
}) {
  const gt = useGT();
  const tasksQuery = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} }),
  );
  const deleteTask = useOrchestrationCommand(serverEnvironment.deleteScheduledTask, {
    reportFailure: false,
  });
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const queued = queuedLaunches(tasksQuery.data?.tasks ?? []);

  const cancel = async (task: QueuedLaunch) => {
    if (cancellingId !== null) return;
    setCancellingId(task.id);
    const result = await deleteTask({
      environmentId: props.environmentId,
      input: { id: task.id },
    });
    setCancellingId(null);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      props.onError(failure instanceof Error ? failure.message : gt`Launch not cancelled.`);
      return;
    }
    props.onCancelled(task);
  };

  if (queued.length === 0) return null;
  return (
    <ul aria-label={gt`Queued launches`} className="grid min-w-0 gap-(--mocha-space-mark)">
      {queued.map((task) => {
        const startsAt = Date.parse(task.nextRunAt);
        // Past its time the run is only waiting for the server to pick it up.
        const time = formatQuotaReset(startsAt, Math.min(props.now, startsAt - 1));
        return (
          <li
            key={task.id}
            className="flex min-w-0 items-center gap-(--mocha-space-row) whitespace-nowrap px-(--mocha-space-mark)"
          >
            <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>
              {gt`Queued · ${{ time: time ?? "" }}`}
            </span>
            <span className="min-w-0 truncate font-mono text-2xs text-foreground">
              <MochaBroadcastText text={task.title} />
            </span>
            <button
              type="button"
              disabled={!props.canOperate || cancellingId !== null}
              aria-label={gt`Cancel ${{ title: task.title }}`}
              onClick={() => void cancel(task)}
              className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION, "ml-auto")}
            >
              <T>Cancel</T>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
