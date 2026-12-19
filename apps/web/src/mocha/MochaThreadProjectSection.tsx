import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";

import { cn } from "../lib/utils";
import { useServerConfigs } from "../state/entities";
import type { MochaHomeThread } from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import { ProjectFailedCi, UnpushedWork, useGithubFeed } from "./MochaProjects";
import {
  deriveProjectFailedCi,
  deriveProjectPeerThreads,
  projectRepoRef,
  readProjectPanelCollapsed,
  writeProjectPanelCollapsed,
} from "./mochaProjects.logic";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { MochaSettleNote } from "./MochaSettleNote";
import {
  resolveModelHue,
  resolveStatusMarkForm,
  resolveStatusMarkHue,
} from "./threadStatusMark.logic";
import { useMochaHomeThreads, useOpenMochaThread } from "./useMochaHomeThreads";
import { MochaBroadcastText } from "./MochaBroadcastUi";

function peerStatusLabel(peer: MochaHomeThread, gt: ReturnType<typeof useGT>): string {
  if (peer.settledAt !== null) return gt({ context: "thread status" })`Settled`;
  switch (peer.status) {
    case "working":
    case "preparing":
      return gt({ context: "thread status" })`Running`;
    case "waiting":
      return gt({ context: "thread status" })`Waiting`;
    case "approval":
      return gt({ context: "thread status" })`Approval`;
    case "input":
      return gt({ context: "thread status" })`Question`;
    case "action":
      return gt({
        context: "thread status: the agent waits until the user does something outside the thread",
      })`Needs you`;
    case "request":
      return gt({ context: "thread status" })`Guest`;
    case "limited":
      return gt({ context: "thread status" })`Limit`;
    case "failed":
      return gt({ context: "thread status" })`Failed`;
    case "connecting":
    case "reconnecting":
      return gt({ context: "thread status" })`Connecting`;
    case "offline":
      return gt({ context: "thread status" })`Offline`;
    case "ready":
      return peer.readyForReview
        ? gt({ context: "thread status" })`Done`
        : gt({ context: "thread status" })`Ready`;
  }
}

function MochaThreadProjectBody(props: {
  readonly id: string;
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject;
}) {
  const gt = useGT();
  const threads = useMochaHomeThreads();
  const openThread = useOpenMochaThread();
  const github = useGithubFeed();
  const projectKey = scopedProjectKey({
    environmentId: props.project.environmentId,
    projectId: props.project.id,
  });
  const currentThreadKey = scopedThreadKey(props.threadRef);
  const peers = deriveProjectPeerThreads({ projectKey, currentThreadKey, threads });
  const failedCi = deriveProjectFailedCi(projectRepoRef(props.project), github);

  return (
    <div id={props.id} className="mt-1 flex flex-col gap-1.5">
      <div
        className={cn(
          MOCHA_MONO_LABEL,
          "flex flex-wrap items-center gap-x-(--mocha-space-row) gap-y-(--mocha-space-mark) px-2.5 empty:hidden",
        )}
      >
        <UnpushedWork
          environmentId={props.project.environmentId}
          cwd={props.project.workspaceRoot}
        />
        <ProjectFailedCi failedCi={failedCi} />
      </div>
      <MochaSettleNote projectKey={projectKey} threads={threads} className="px-2.5" />
      {peers.length === 0 ? (
        <p className="px-2.5 py-1 text-xs text-muted-foreground">
          <T>No other threads in this project</T>
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {peers.map((peer) => {
            const form = resolveStatusMarkForm({
              status: peer.status,
              isUnread: peer.readyForReview,
              isWoke: false,
              muteLevel: peer.muteLevel,
            });
            const hue = resolveStatusMarkHue(form, peer.status, resolveModelHue(peer.family));
            return (
              <li key={peer.key}>
                <button
                  type="button"
                  onClick={() =>
                    openThread({ environmentId: peer.environmentId, threadId: peer.threadId })
                  }
                  className="flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm px-2.5 text-left text-xs text-foreground/85 outline-none transition-colors hover:bg-black/[0.035] hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]"
                >
                  <span
                    aria-hidden
                    data-mocha-mark={form}
                    style={
                      hue === null ? undefined : ({ "--mocha-mark-hue": hue } as CSSProperties)
                    }
                  >
                    <span data-mocha-mark-dot="" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <MochaBroadcastText text={peer.title} />
                  </span>
                  <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>
                    {peerStatusLabel(peer, gt)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Collapsible right-panel compartment listing up to 3 peer threads and unshipped project state. */
export function MochaThreadProjectSection(props: {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  const serverConfig = useServerConfigs().get(props.threadRef.environmentId);
  const [collapsed, setCollapsed] = useState(readProjectPanelCollapsed);
  const headingId = useId();
  const bodyId = useId();
  if (!props.project || isScratchProject(props.project, serverConfig?.scratchWorkspaceRoot)) {
    return null;
  }
  const Chevron = collapsed ? ChevronRightIcon : ChevronDownIcon;
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    writeProjectPanelCollapsed(next);
  };

  return (
    <section
      data-mocha-project-section=""
      aria-labelledby={headingId}
      className="border-t border-border/65 px-2 pt-2 pb-2.5"
    >
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={collapsed ? undefined : bodyId}
        onClick={toggle}
        className="flex min-h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 text-left outline-none transition-colors hover:bg-black/[0.035] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]"
      >
        <span
          id={headingId}
          className={cn(
            "min-w-0 truncate select-none",
            isMochaLook ? MOCHA_MONO_LABEL : "text-2xs font-medium text-muted-foreground",
          )}
        >
          {isMochaLook ? "[ " : null}
          <T>Project</T>
          {isMochaLook ? " ]" : null}
        </span>
        <Chevron className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {collapsed ? null : (
        <MochaThreadProjectBody id={bodyId} threadRef={props.threadRef} project={props.project} />
      )}
    </section>
  );
}
