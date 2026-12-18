import type { ProjectReadFileResult } from "@t3tools/contracts";
import { useEffect, useEffectEvent } from "react";

import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { useMochaProject } from "./useMochaProject";

/**
 * A file in the Mocha hub, read again when the window regains focus: a scheduled job or another
 * device may have written it. Null while it loads and without a readable hub.
 */
export function useHubFile(relativePath: string): ProjectReadFileResult | null {
  const hub = useMochaProject();
  const access = useFilesystemReadAccess(hub?.environmentId ?? null);
  const query = useEnvironmentQuery(
    hub && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: hub.environmentId,
          input: { cwd: hub.workspaceRoot, relativePath, allowMissing: true },
        })
      : null,
  );
  const refresh = useEffectEvent(() => query.refresh());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Window focus is the only sign that another program may have written the file.
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return query.data;
}
