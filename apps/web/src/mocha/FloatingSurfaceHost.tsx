import { useAtomValue } from "@effect/atom-react";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { projectScriptCwd, resolveProjectScripts } from "@t3tools/shared/projectScripts";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { useEffect, useEffectEvent, useState } from "react";

import { ThreadRightPanelSurfaceContent } from "../components/chat/ThreadWorkspaceReaders";
import { usePanelTerminalActions } from "../components/chat/usePanelTerminalActions";
import { dispatchPreviewAction, type PreviewAction } from "../components/preview/previewActionBus";
import { useThreadTerminalActions } from "../components/terminal/useThreadTerminalActions";
import { useComposerDraftStore } from "../composerDraftStore";
import { useDiffPanelStore } from "../diffPanelStore";
import { isElectron } from "../env";
import { FileMetadataThreadProvider } from "../hooks/FileMetadataThreadProvider";
import { useOpenSurfaceInMainView } from "../hooks/useOpenSurfaceInMainView";
import { useEnvironmentSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadChatGitStatus, useWorkspaceVisit } from "../hooks/useWorkspaceRevision";
import { shortcutLabelForCommand } from "../keybindings";
import {
  isBrowserSurfaceFocused,
  isPanelFindAvailable,
  isPreviewFocused,
} from "../lib/previewFocus";
import type { TerminalContextSelection } from "../lib/terminalContext";
import { focusTerminal, isTerminalFocused } from "../lib/terminalFocus";
import { randomUUID } from "../lib/utils";
import { type FileTabMode, type RightPanelSurface, useRightPanelStore } from "../rightPanelStore";
import { type CommandHandler, registerCommands } from "../shortcuts/dispatcher";
import {
  useProject,
  useQuietThreadShell,
  useServerConfigs,
  useThreadOutline,
  useThreadStatus,
} from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import type { FloatingTab } from "./floatingPane.logic";
import { claimPaneKey, takesPaneKeys } from "./floatingPaneShortcuts";

// Only these read the thread's own history: the others need no live copy of it.
const READS_WORKSPACE: ReadonlySet<RightPanelSurface["kind"]> = new Set(["diff", "file", "files"]);

const getShortcutContext = () => ({
  terminalFocus: isTerminalFocused(),
  terminalOpen: false,
  previewFocus: isPreviewFocused(),
  previewOpen: false,
  isWeb: !isElectron,
  isDesktop: isElectron,
});

/**
 * A right panel tab outside its thread's chat: builds from the thread alone what ChatView gives its
 * own panel, and takes the panel's shortcuts while the user works in this window.
 */
export function FloatingSurfaceHost(props: {
  readonly paneId: string;
  readonly hostRef: FloatingTab["hostRef"];
  readonly surface: RightPanelSurface;
  /** The window's tabs of the same thread. */
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onClose: (surface: RightPanelSurface) => void;
}) {
  const { paneId, hostRef, surface, onClose } = props;
  const { environmentId } = hostRef;
  const shell = useQuietThreadShell(hostRef);
  const draft = useComposerDraftStore((store) => store.getDraftThreadByRef(hostRef));
  const thread = shell ?? draft;
  const project = useProject(thread ? scopeProjectRef(environmentId, thread.projectId) : null);
  const settings = useEnvironmentSettings(environmentId);
  const serverConfig = useServerConfigs().get(environmentId) ?? null;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom) ?? DEFAULT_RESOLVED_KEYBINDINGS;
  const worktreePath = thread?.worktreePath ?? null;
  const workspaceRoot = worktreePath ?? project?.workspaceRoot;

  const serverThreadRef = shell === null ? null : hostRef;
  const detailRef = READS_WORKSPACE.has(surface.kind) ? serverThreadRef : null;
  const status = useThreadStatus(detailRef);
  const projection = useThreadOutline(detailRef)?.projection;
  const workspace = {
    detailRef,
    visit: useWorkspaceVisit({
      threadKey: scopedThreadKey(hostRef),
      detailRef,
      unloaded:
        detailRef !== null &&
        status !== "live" &&
        status !== "deleted" &&
        !threadRuntimeIsActive(shell?.runtime),
    }),
  };
  const gitStatus = useThreadChatGitStatus(
    environmentId,
    detailRef !== null && project
      ? projectScriptCwd({ project: { cwd: project.workspaceRoot }, worktreePath })
      : null,
    workspace,
  );

  const terminalActions = useThreadTerminalActions(hostRef);
  const terminals = usePanelTerminalActions({
    threadRef: hostRef,
    surface,
    terminalLabelsById: props.terminalLabelsById,
    terminalActions,
  });
  const terminalLabel = (command: Parameters<typeof shortcutLabelForCommand>[1]) =>
    shortcutLabelForCommand(keybindings, command, {
      context: { terminalFocus: true, terminalOpen: false },
    }) ?? undefined;

  const [pendingFileIds, setPendingFileIds] = useState<ReadonlySet<string>>(() => new Set());
  const onPendingFile = useStableCallback((relativePath: string, pending: boolean) =>
    setPendingFileIds((current) => {
      const id = `file:${relativePath}`;
      if (current.has(id) === pending) return current;
      const next = new Set(current);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    }),
  );
  const openFile = useStableCallback((relativePath: string, tabMode?: FileTabMode) =>
    useRightPanelStore.getState().openFile(hostRef, relativePath, undefined, tabMode),
  );
  const addTerminalContext = useStableCallback((selection: TerminalContextSelection) =>
    useComposerDraftStore.getState().addTerminalContexts(hostRef, [
      {
        ...selection,
        id: randomUUID(),
        threadId: hostRef.threadId,
        createdAt: new Date().toISOString(),
      },
    ]),
  );
  const runShellCommand = useStableCallback((command: string) => {
    const launched = terminalActions.launchTerminal({
      place: (terminalId) => useRightPanelStore.getState().openTerminal(hostRef, terminalId),
    });
    if (!launched) return;
    focusTerminal(hostRef, launched.terminalId);
    void launched.result.then((result) => {
      if (result._tag !== "Success") return;
      void terminalActions.writeToTerminal(launched.terminalId, `${command}\r`, () => undefined);
    });
  });

  const onTerminalKey = useEffectEvent((event: KeyboardEvent, run: (step: 1 | -1) => void) => {
    if (surface.kind !== "terminal") return false;
    claimPaneKey(event);
    if (!event.repeat) run(1);
  });
  const cycleTerminal = useEffectEvent((event: KeyboardEvent, step: 1 | -1) => {
    if (surface.kind !== "terminal") return false;
    claimPaneKey(event);
    const { activeTerminalId, terminalIds } = surface;
    const index = terminalIds.indexOf(activeTerminalId) + step + terminalIds.length;
    const next = terminalIds[index % terminalIds.length];
    if (next !== undefined) terminals.activatePanelTerminalStable(next);
  });
  const closeActiveTerminal = useEffectEvent(() => {
    if (surface.kind === "terminal") {
      terminals.requestClosePanelTerminalStable(surface.activeTerminalId);
    }
  });
  const onPreviewKey = useEffectEvent((event: KeyboardEvent, action: PreviewAction) => {
    if (action === "find" ? !isPanelFindAvailable() : !isBrowserSurfaceFocused()) return false;
    claimPaneKey(event);
    dispatchPreviewAction(action);
  });
  const terminalKeys = useEffectEvent(() => terminals);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this window's terminal and browser shortcuts
  useEffect(() => {
    const preview =
      (action: PreviewAction): CommandHandler =>
      (event) =>
        onPreviewKey(event, action);
    return registerCommands(
      {
        "terminal.split": (event) =>
          onTerminalKey(event, () => terminalKeys().splitPanelTerminalStable()),
        "terminal.splitVertical": (event) =>
          onTerminalKey(event, () => terminalKeys().splitPanelTerminalVerticalStable()),
        "terminal.new": (event) =>
          onTerminalKey(event, () => terminalKeys().addTerminalSurfaceStable()),
        "terminal.close": (event) => onTerminalKey(event, () => closeActiveTerminal()),
        "terminal.previous": (event) => cycleTerminal(event, -1),
        "terminal.next": (event) => cycleTerminal(event, 1),
        "preview.refresh": preview("refresh"),
        "preview.focusUrl": preview("focus-url"),
        "preview.zoomIn": preview("zoom-in"),
        "preview.zoomOut": preview("zoom-out"),
        "preview.resetZoom": preview("reset-zoom"),
        "preview.find": preview("find"),
      },
      {
        capture: true,
        when: () => takesPaneKeys(paneId),
      },
    );
  }, [paneId]);

  const pullRequests = visibleThreadPullRequests(shell?.pullRequests ?? []);
  const openInMainView = useOpenSurfaceInMainView(hostRef);

  return (
    <FileMetadataThreadProvider
      threadRef={detailRef}
      cwd={workspaceRoot}
      checkpoints={projection?.checkpoints}
      checkpointScopes={projection?.checkpointScopes}
    >
      <ThreadRightPanelSurfaceContent
        surface={surface}
        surfaces={props.surfaces}
        activeSurfaceId={surface.id}
        threadRef={hostRef}
        serverThreadRef={serverThreadRef}
        environmentId={environmentId}
        visible
        composerDraftTarget={hostRef}
        keybindings={keybindings}
        previewScripts={project ? resolveProjectScripts(settings, project) : undefined}
        workspace={workspace}
        filesHead={gitStatus?.headSha ?? gitStatus?.refName ?? null}
        getShortcutContext={getShortcutContext}
        onCloseSurface={onClose}
        sideChatParentPanel={{
          hostRef,
          openToolDiff: (target) => {
            useDiffPanelStore.getState().selectToolCall(hostRef, target);
            useRightPanelStore.getState().open(hostRef, "diff");
          },
          runShellCommand,
        }}
        onOpenInMainView={openInMainView}
        terminal={{
          launchContext: null,
          keybindings,
          onAddTerminalContext: addTerminalContext,
          onSplitTerminal: terminals.splitPanelTerminalStable,
          onSplitTerminalVertical: terminals.splitPanelTerminalVerticalStable,
          onNewTerminal: terminals.addTerminalSurfaceStable,
          onActiveTerminalChange: terminals.activatePanelTerminalStable,
          onCloseTerminal: terminals.closePanelTerminalStable,
          splitShortcutLabel: terminalLabel("terminal.split"),
          splitVerticalShortcutLabel: terminalLabel("terminal.splitVertical"),
          newShortcutLabel: terminalLabel("terminal.new"),
          closeShortcutLabel: terminalLabel("terminal.close"),
        }}
        pullRequest={{
          capabilityKnown: serverConfig !== null,
          supported: serverConfig !== null,
          projectId: thread?.projectId ?? null,
          pullRequests,
          linkedPullRequest: null,
          branchPullRequest: shell?.branchPullRequest,
          onBack: undefined,
        }}
        issuesSupported={serverConfig?.environment.capabilities.issues === true}
        files={{
          projectId: project?.id,
          projectName: project?.title ?? null,
          workspaceRoot,
          availableEditors: serverConfig?.availableEditors ?? [],
          pendingSurfaceIds: pendingFileIds,
          onOpenFile: openFile,
          onPendingChange: onPendingFile,
        }}
      />
    </FileMetadataThreadProvider>
  );
}
