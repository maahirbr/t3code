import {
  findMochaProject,
  useMochaHubRoot,
} from "../components/skillCandidates/skillCandidates.logic";
import { useProjects } from "../state/entities";
import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { parseWorkspaceFeed, WORKSPACE_FEED_PATH, type WorkspaceFeed } from "./ambientGlance.logic";

/** The hub's mail and calendar feed. Every reader shares one read, which Glance keeps fresh. */
export function useWorkspaceFeed(): WorkspaceFeed | null {
  const projects = useProjects();
  const pinnedHub = useMochaHubRoot();
  const mocha = findMochaProject(projects, pinnedHub);
  const access = useFilesystemReadAccess(mocha?.environmentId ?? null);
  const file = useEnvironmentQuery(
    mocha && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: mocha.environmentId,
          input: {
            cwd: mocha.workspaceRoot,
            relativePath: WORKSPACE_FEED_PATH,
            allowMissing: true,
          },
        })
      : null,
  ).data;
  return parseWorkspaceFeed(file && file.exists !== false ? file.contents : null);
}
