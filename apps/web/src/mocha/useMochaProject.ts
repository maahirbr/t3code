import { useProjects } from "../state/entities";
import { findMochaProject, useMochaHubRoot } from "./skillCandidates.logic";

/** The Mocha hub project: the pinned one, else the first that looks like it. */
export function useMochaProject() {
  return findMochaProject(useProjects(), useMochaHubRoot());
}
