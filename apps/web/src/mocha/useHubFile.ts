import type { ProjectReadFileResult } from "@t3tools/contracts/project";
import { useEffect, useEffectEvent } from "react";

import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQueryData, useEnvironmentQueryRefresh } from "../state/query";
import { useMochaProject } from "./useMochaProject";

/**
 * A file in the Mocha hub, read again when the window regains focus: a scheduled job or another
 * device may have written it. Null while it loads, without a readable hub and without a path.
 */
export function useHubFile(relativePath: string | null): ProjectReadFileResult | null {
  const hub = useMochaProject();
  const access = useFilesystemReadAccess(hub?.environmentId ?? null);
  const atom =
    relativePath !== null && hub && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: hub.environmentId,
          input: { cwd: hub.workspaceRoot, relativePath, allowMissing: true },
        })
      : null;
  // Not the whole query: its pending state would render Home twice on every focus.
  const data = useEnvironmentQueryData(atom);
  const query = useEnvironmentQueryRefresh(atom);
  const refresh = useEffectEvent(() => query.refresh());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Window focus is the only sign that another program may have written the file.
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return data;
}
