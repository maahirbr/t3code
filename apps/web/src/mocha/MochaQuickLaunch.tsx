import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  AuthOrchestrationOperateScope,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT, Var } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useImperativeHandle, useState, type Ref, type RefObject } from "react";
import { flushSync } from "react-dom";

import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useScratchProject } from "../hooks/useScratchProject";
import { cn, newMessageId, newThreadId } from "../lib/utils";
import {
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../providerInstances";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { environmentPresentations } from "../state/presentation";
import { environmentServerConfigsAtom, serverEnvironment } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../types";
import {
  isChatProjectTitle,
  isOpenChatThread,
  recordChatRouteDecision,
  routeFromScores,
  scoreChatCandidates,
} from "./chatAutoRoute.logic";
import {
  JEV_NEW,
  JEV_ROUTE_SETTING_STORAGE_KEY,
  JEV_STEADY_MS,
  jevCandidates,
  jevRequestKey,
  mergeJevRoute,
  resolveChatTarget,
  shouldAskJev,
  type JevAnswer,
} from "./chatJevRoute.logic";
import { MochaJevRouteProbe } from "./MochaJevRoute";
import {
  deriveResetReadouts,
  isStaleScratchTitle,
  quotaBadge,
  rankProjectsByActivity,
} from "./mochaHome.logic";
import { MochaQueuedLaunches } from "./MochaQueuedLaunches";
import { MOCHA_LINE_ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import {
  launchLimits,
  launchResetAt,
  launchWarning,
  pickCheaperModel,
  WARN_USED_PERCENT,
  type CheaperTier,
} from "./quotaAwareLaunch.logic";
import { formatForecastTime } from "./quotaForecast.logic";
import { deriveQuotaMeterSnapshot, formatQuotaReset } from "./quotaMeter.logic";
import { newRunAtResetTaskId, runAtResetSchedule, type QueuedLaunch } from "./runAtReset.logic";
import { resolveModelFamily, MODEL_HUES, type ModelFamily } from "./threadStatusMark.logic";
import { useMochaBroadcast, useMochaBroadcastText } from "./mochaBroadcast";
import { failureMessage } from "./needsYouShared";

const LAUNCH_PROJECT_STORAGE_KEY = "mocha:home-launch-project:v1";
const ProjectKeySchema = Schema.NullOr(Schema.String);

const currentTimeMs = () => Date.now();

const modelKey = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;

function parentFolderLabel(workspaceRoot: string): string | null {
  const parts = workspaceRoot.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? (parts[parts.length - 2] ?? null) : null;
}

function shortTitle(title: string): string {
  return title.length > 28 ? `${title.slice(0, 27)}…` : title;
}

const CHEAPER_NAMES: Record<CheaperTier, string> = { sonnet: "Sonnet", haiku: "Haiku" };

const LAUNCH_BUTTON =
  "h-7 cursor-pointer rounded-(--control-radius) bg-primary text-primary-foreground outline-none transition-opacity duration-200 hover:opacity-90 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

function ModelSquare({ family }: { readonly family: ModelFamily }) {
  if (family === "unknown") return null;
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 rounded-xs"
      style={{ backgroundColor: MODEL_HUES[family] }}
    />
  );
}

export interface QuickLaunchHandle {
  /** Selects Chat and puts the text in the prompt, after anything already typed. Sends nothing. */
  readonly draftForChat: (text: string) => void;
}

/** One line above the Home grid: project, model, prompt, Enter. Starts the thread and opens it. */
export function MochaQuickLaunch({
  ref,
  inputRef,
  now,
}: {
  readonly ref?: Ref<QuickLaunchHandle>;
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly now: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { scratchWorkspaceRootFor } = useScratchProject();
  const activeProjects = useProjects().filter((project) => !project.archivedAt);
  const threadShells = useQuietThreadShells();
  const configs = useAtomValue(environmentServerConfigsAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const readouts = deriveResetReadouts(deriveQuotaMeterSnapshot(presentations, now).lanes);
  const [storedProjectKey, setStoredProjectKey] = useLocalStorage(
    LAUNCH_PROJECT_STORAGE_KEY,
    null,
    ProjectKeySchema,
  );
  /** The project on show, so later thread activity cannot move an unpicked default. */
  const [heldProjectKey, setHeldProjectKey] = useState<string | null>(null);
  const [pickedModel, setPickedModel] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The thread id, or "new", the user switched to from the route row. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [jevAnswer, setJevAnswer] = useState<{
    readonly key: string;
    readonly answer: JevAnswer | null;
    readonly at: number;
  } | null>(null);
  const [jevEnabled] = useLocalStorage(JEV_ROUTE_SETTING_STORAGE_KEY, false, Schema.Boolean);
  const broadcast = useMochaBroadcast();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const upsertTask = useOrchestrationCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });

  const keyOf = (candidate: (typeof activeProjects)[number]) =>
    scopedProjectKey({ environmentId: candidate.environmentId, projectId: candidate.id });
  const isScratch = (candidate: (typeof activeProjects)[number]) =>
    Boolean(candidate.isScratch) ||
    isScratchProject(candidate, scratchWorkspaceRootFor(candidate.environmentId));

  const lastActivityByKey = new Map<string, number>();
  for (const shell of threadShells) {
    const at = Date.parse(shell.updatedAt);
    if (!Number.isFinite(at)) continue;
    const key = scopedProjectKey({
      environmentId: shell.environmentId,
      projectId: shell.projectId,
    });
    if (at > (lastActivityByKey.get(key) ?? 0)) lastActivityByKey.set(key, at);
  }
  // Dated scratch folders left behind by old scratch threads are neither repos nor the scratch.
  const launchable = activeProjects.filter((candidate) => !isStaleScratchTitle(candidate.title));
  const chatProjects = launchable.filter(
    (candidate) => !isScratch(candidate) && isChatProjectTitle(candidate.title),
  );
  const repoProjects = rankProjectsByActivity(
    launchable
      .filter((candidate) => !isScratch(candidate) && !isChatProjectTitle(candidate.title))
      .map((candidate) => ({
        key: keyOf(candidate),
        updatedAt: candidate.updatedAt,
        createdAt: candidate.createdAt,
        project: candidate,
      })),
    lastActivityByKey,
  ).map((entry) => entry.project);
  const scratchProject = launchable.find((candidate) => isScratch(candidate)) ?? null;
  const titleCounts = new Map<string, number>();
  for (const candidate of repoProjects) {
    titleCounts.set(candidate.title, (titleCounts.get(candidate.title) ?? 0) + 1);
  }
  for (const candidate of chatProjects) {
    titleCounts.set(candidate.title, (titleCounts.get(candidate.title) ?? 0) + 1);
  }
  const toEntry = (candidate: (typeof activeProjects)[number]) => {
    const duplicate = (titleCounts.get(candidate.title) ?? 0) > 1;
    const parent = duplicate ? parentFolderLabel(candidate.workspaceRoot) : null;
    return {
      key: keyOf(candidate),
      project: candidate,
      label: parent ? `${candidate.title} (${parent})` : candidate.title,
    };
  };
  const pinnedEntries = chatProjects.map(toEntry);
  const repoEntries = repoProjects.map(toEntry);
  const scratchEntry = scratchProject
    ? { key: keyOf(scratchProject), project: scratchProject, label: gt`Chat (no repo)` }
    : null;
  const selectableEntries = [
    ...pinnedEntries,
    ...repoEntries,
    ...(scratchEntry ? [scratchEntry] : []),
  ];
  const selectedEntry =
    selectableEntries.find((entry) => entry.key === storedProjectKey) ??
    selectableEntries.find((entry) => entry.key === heldProjectKey) ??
    selectableEntries[0] ??
    null;
  // The ranking needs the threads, which can load after the projects.
  if (selectedEntry !== null && threadShells.length > 0 && selectedEntry.key !== heldProjectKey) {
    setHeldProjectKey(selectedEntry.key);
  }
  const project = selectedEntry?.project ?? null;
  const isChatSelected =
    project !== null && (isChatProjectTitle(project.title) || isScratch(project));
  const chatThreads = isChatSelected
    ? threadShells
        .filter(
          (shell) =>
            shell.environmentId === project.environmentId &&
            shell.projectId === project.id &&
            isOpenChatThread(shell),
        )
        .map((shell) => ({
          threadId: shell.id,
          title: shell.title,
          updatedAt: shell.updatedAt,
          runtimeMode: shell.runtimeMode,
          interactionMode: shell.interactionMode,
        }))
    : [];
  const scored =
    isChatSelected && prompt.trim().length >= 3 ? scoreChatCandidates(prompt, chatThreads) : [];
  const jevThreads = jevCandidates(scored);
  const askJev =
    project !== null &&
    shouldAskJev({
      enabled: jevEnabled,
      broadcast,
      chosen,
      scored,
      location: window.location,
    });
  // Kept after the user picks a route themselves, so the eval log still records Jev's pick.
  const jevKey = jevRequestKey(prompt, jevThreads);
  const currentJev =
    jevEnabled && jevAnswer !== null && jevAnswer.key === jevKey ? jevAnswer : null;
  const localRoute = routeFromScores(scored);
  // A hand pick holds only while the draft still matches that thread; a replaced draft drops it.
  const matchingThreads = scored.filter((entry) => entry.score > 0).map((entry) => entry.thread);
  const { target, offered, byJev } = resolveChatTarget(
    mergeJevRoute(localRoute, currentJev?.answer ?? null, jevThreads),
    chosen,
    matchingThreads,
  );
  // What the row showed before Jev answered, for an Enter pressed as it changed.
  const beforeJev = resolveChatTarget(
    mergeJevRoute(localRoute, null, jevThreads),
    chosen,
    matchingThreads,
  );
  const routeTitle = useMochaBroadcastText(target?.title ?? "");
  const offeredTitle = useMochaBroadcastText(offered?.title ?? "");
  const canOperate = useEnvironmentScope(
    project?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );

  const config = project ? configs.get(project.environmentId) : undefined;
  const serverSettings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
  const providers = config?.providers ?? [];
  const projectSettings = project
    ? resolveProjectSettings(serverSettings, project.id, project).settings
    : null;
  const options = providerInstanceEntriesFor(providers, serverSettings, project?.id ?? null)
    .filter(isProviderInstancePickerReady)
    .flatMap((entry) =>
      entry.models.map((model) => {
        const family = resolveModelFamily(model.slug, entry.instanceId);
        const badge = quotaBadge(family, readouts);
        const shortName = model.shortName ?? model.name;
        return {
          key: modelKey(entry.instanceId, model.slug),
          selection: { instanceId: entry.instanceId, model: model.slug },
          family,
          shortLabel: shortName,
          menuLabel: `${entry.displayName} · ${shortName}`,
          badge,
          isLegacy: model.isLegacy === true,
          limits: launchLimits(entry.snapshot, model.slug, now),
        };
      }),
    );
  const defaultSelection =
    projectSettings?.defaultModelSelection ??
    resolveProjectDefaultProviderModelSelection(providers, serverSettings, project?.id ?? null);
  const selected =
    options.find((option) => option.key === pickedModel) ??
    options.find(
      (option) =>
        defaultSelection !== null &&
        option.key === modelKey(defaultSelection.instanceId, defaultSelection.model),
    ) ??
    options[0] ??
    null;

  const disabled = project === null || selected === null || !canOperate;
  // Older servers reject one-time schedules.
  const resetAt =
    selected !== null && config?.environment.capabilities.oneTimeSchedules === true
      ? launchResetAt(selected.limits, now)
      : null;
  const resetLabel = formatQuotaReset(resetAt, now);
  const warning = selected === null ? null : launchWarning(selected.limits, now);
  const cheaper =
    selected === null || warning === null ? null : pickCheaperModel(selected, options, now);
  const warningText = (() => {
    if (warning === null) return null;
    const { name: limit, usedPercent: percent, exhaustsAt } = warning;
    const time = formatQuotaReset(warning.resetsAt, now);
    if (time === null) return gt`${{ limit }} ${{ percent }}% used`;
    if (percent >= WARN_USED_PERCENT || exhaustsAt === null) {
      return gt`${{ limit }} ${{ percent }}% · resets ${{ time }}`;
    }
    const out = formatForecastTime(exhaustsAt, now);
    return gt`${{ limit }} ${{ percent }}% · runs out ~${{ out }} · resets ${{ time }}`;
  })();

  const launch = async () => {
    const text = prompt.trim();
    if (text === "" || launching || !canOperate) return;
    if (project === null || selected === null || projectSettings === null) return;
    setLaunching(true);
    setError(null);
    const createdAt = new Date().toISOString();
    const steady = currentJev !== null && currentTimeMs() - currentJev.at < JEV_STEADY_MS;
    const route = steady ? beforeJev : { target, offered, byJev };
    const jevLog = currentJev?.answer ?? null;
    const routed = isChatSelected ? route.target : null;
    if (routed !== null) {
      const result = await startTurn({
        environmentId: project.environmentId,
        input: {
          threadId: routed.threadId,
          message: { messageId: newMessageId(), role: "user", text, attachments: [] },
          modelSelection: selected.selection,
          runtimeMode: routed.runtimeMode,
          interactionMode: routed.interactionMode,
          createdAt,
        },
      });
      setLaunching(false);
      if (result._tag === "Failure") {
        const failed = failureMessage(result, gt`Message not sent.`);
        if (failed !== null) setError(failed);
        return;
      }
      recordChatRouteDecision({
        prompt: text,
        matchedThreadId: routed.threadId,
        matchedTitle: routed.title,
        outcome: "routed",
        byJev: route.byJev,
        jev: jevLog,
      });
      setPrompt("");
      setChosen(null);
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(project.environmentId, routed.threadId)),
      });
      return;
    }
    const threadId = newThreadId();
    const title = deriveThreadTitleSeed({ text, attachments: [] });
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        modelSelection: selected.selection,
        titleSeed: title,
        runtimeMode: projectSettings.defaultRuntimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title,
            modelSelection: selected.selection,
            runtimeMode: projectSettings.defaultRuntimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    setLaunching(false);
    if (result._tag === "Failure") {
      const failed = failureMessage(result, gt`Thread not started.`);
      if (failed !== null) setError(failed);
      return;
    }
    if (isChatSelected) {
      recordChatRouteDecision({
        prompt: text,
        matchedThreadId: route.offered?.threadId ?? null,
        matchedTitle: route.offered?.title ?? null,
        outcome: route.offered !== null ? "overridden-to-new" : "new",
        byJev: route.byJev,
        jev: jevLog,
      });
    }
    setPrompt("");
    setChosen(null);
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(project.environmentId, threadId)),
    });
  };

  const runAtReset = async () => {
    const text = prompt.trim();
    if (text === "" || launching || !canOperate || resetAt === null) return;
    if (project === null || selected === null || projectSettings === null) return;
    setLaunching(true);
    setError(null);
    // Always a new thread: a run sent to an existing one would use that thread's model instead.
    const result = await upsertTask({
      environmentId: project.environmentId,
      input: {
        id: newRunAtResetTaskId(),
        title: deriveThreadTitleSeed({ text, attachments: [] }),
        prompt: text,
        enabled: true,
        schedule: runAtResetSchedule(resetAt),
        projectId: project.id,
        workspaceStrategy: { type: "root" },
        modelSelection: selected.selection,
        runtimeMode: projectSettings.defaultRuntimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        creationSource: "web",
      },
    });
    // The prompt takes focus only once it is enabled again.
    flushSync(() => setLaunching(false));
    inputRef.current?.focus();
    if (result._tag === "Failure") {
      const failed = failureMessage(result, gt`Launch not queued.`);
      if (failed !== null) setError(failed);
      return;
    }
    setPrompt("");
    setChosen(null);
  };

  /** Cancelling gives the launch back, unless a new prompt is already being written. */
  const restoreCancelled = (environmentId: EnvironmentId, task: QueuedLaunch) => {
    inputRef.current?.focus();
    if (prompt.trim() !== "") return;
    setPrompt(task.prompt);
    setStoredProjectKey(scopedProjectKey({ environmentId, projectId: task.projectId }));
    setPickedModel(modelKey(task.modelSelection.instanceId, task.modelSelection.model));
  };

  const selectProject = (key: string) => {
    setStoredProjectKey(key);
    setPickedModel(null);
    setChosen(null);
  };

  const chatEntry = pinnedEntries[0] ?? scratchEntry;
  useImperativeHandle(ref, () => ({
    draftForChat: (text) => {
      if (chatEntry !== null && !isChatSelected) selectProject(chatEntry.key);
      setPrompt((current) => (current.trim() === "" ? text : `${current.trimEnd()}\n${text}`));
      setError(null);
      inputRef.current?.focus();
    },
  }));

  const switchModel = (key: string) => {
    setPickedModel(key);
    // The pressed button can leave with the warning.
    inputRef.current?.focus();
  };

  return (
    <form
      aria-label={gt`Start a thread`}
      className="flex min-w-0 flex-col gap-(--mocha-space-mark) rounded border border-border bg-card px-(--mocha-space-body) py-(--mocha-space-row)"
      onSubmit={(event) => {
        event.preventDefault();
        void launch();
      }}
    >
      <div className="flex min-w-0 items-center gap-(--mocha-space-row) max-sm:flex-wrap">
        <div className="flex min-w-0 max-w-44 shrink overflow-hidden max-sm:max-w-[45%]">
          <Select
            value={selectedEntry?.key ?? ""}
            disabled={selectableEntries.length === 0}
            onValueChange={(nextKey) => {
              if (!nextKey) return;
              selectProject(nextKey);
            }}
          >
            <SelectTrigger
              variant="ghost"
              size="compact"
              aria-label={gt`Project`}
              className="w-full min-w-0"
            >
              <SelectValue>
                <span className="block truncate font-mono text-xs">
                  {selectedEntry?.label ?? gt`No projects`}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
              {pinnedEntries.length > 0 ? (
                <SelectGroup>
                  <SelectGroupLabel>
                    <T>Pinned</T>
                  </SelectGroupLabel>
                  {pinnedEntries.map((entry) => (
                    <SelectItem key={entry.key} value={entry.key}>
                      <span className="truncate font-mono text-xs">{entry.label}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
              {pinnedEntries.length > 0 && repoEntries.length > 0 ? <SelectSeparator /> : null}
              {repoEntries.length > 0 ? (
                <SelectGroup>
                  <SelectGroupLabel>
                    <T>Projects</T>
                  </SelectGroupLabel>
                  {repoEntries.map((entry) => (
                    <SelectItem key={entry.key} value={entry.key}>
                      <span className="truncate font-mono text-xs">{entry.label}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
              {scratchEntry !== null ? (
                <>
                  {pinnedEntries.length + repoEntries.length > 0 ? <SelectSeparator /> : null}
                  <SelectGroup>
                    <SelectGroupLabel>
                      <T>Scratch</T>
                    </SelectGroupLabel>
                    <SelectItem value={scratchEntry.key}>
                      <span className="truncate font-mono text-xs">{scratchEntry.label}</span>
                    </SelectItem>
                  </SelectGroup>
                </>
              ) : null}
            </SelectPopup>
          </Select>
        </div>
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
        <div className="flex min-w-0 max-w-56 shrink overflow-hidden max-sm:max-w-[40%]">
          <Select
            value={selected?.key ?? ""}
            disabled={options.length === 0}
            onValueChange={(nextKey) => {
              if (!nextKey) return;
              setPickedModel(nextKey);
            }}
          >
            <SelectTrigger
              variant="ghost"
              size="compact"
              aria-label={gt`Model`}
              className="w-full min-w-0"
            >
              <SelectValue>
                {selected ? (
                  <span className="flex min-w-0 items-center gap-(--mocha-space-row) font-mono text-xs">
                    <ModelSquare family={selected.family} />
                    <span className="truncate">{selected.shortLabel}</span>
                  </span>
                ) : (
                  <span className="font-mono text-xs">{gt`No models`}</span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
              {options.map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  <span className="flex min-w-0 items-center justify-between gap-(--mocha-space-plate) font-mono text-xs">
                    <span className="inline-flex min-w-0 items-center gap-(--mocha-space-row)">
                      <ModelSquare family={option.family} />
                      <span className="truncate">{option.menuLabel}</span>
                    </span>
                    {option.badge ? (
                      <span
                        data-mocha-sensitive=""
                        className={cn(
                          "shrink-0 tabular-nums text-2xs",
                          option.badge === "OUT" ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {option.badge}
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        {selected?.badge ? (
          <span
            data-mocha-sensitive=""
            className={cn(
              MOCHA_MONO_LABEL,
              "shrink-0",
              selected.badge === "OUT" && "text-destructive",
            )}
            aria-label={gt`Quota used`}
          >
            {selected.badge}
          </span>
        ) : null}
        <span aria-hidden className="h-4 w-px shrink-0 bg-border max-sm:h-0 max-sm:w-full" />
        <textarea
          ref={inputRef}
          value={prompt}
          rows={1}
          disabled={launching}
          onChange={(event) => {
            setPrompt(event.currentTarget.value);
            if (event.currentTarget.value.trim() === "") setChosen(null);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
            // Enter launches; Shift+Enter adds a line.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          placeholder={gt`Start a thread…`}
          aria-label={gt`Prompt`}
          className="field-sizing-content max-h-32 min-h-7 min-w-24 flex-1 resize-none bg-transparent px-1.5 py-1.5 font-mono text-xs text-foreground outline-none placeholder:text-placeholder"
        />
        {error !== null ? (
          <span role="alert" className="min-w-0 max-w-48 shrink truncate text-xs text-destructive">
            {error}
          </span>
        ) : null}
        <div className="flex shrink-0 gap-px">
          <button
            type="submit"
            disabled={disabled || launching || prompt.trim() === ""}
            className={cn(
              MOCHA_MONO_LABEL,
              LAUNCH_BUTTON,
              "px-2.5 disabled:cursor-not-allowed disabled:opacity-50",
              resetLabel !== null && "rounded-r-none",
            )}
          >
            {launching ? <T>Launching</T> : <T>Launch</T>}
          </button>
          {resetLabel !== null ? (
            <Menu>
              <MenuTrigger
                disabled={disabled || launching}
                aria-label={gt`More ways to launch`}
                render={
                  <button
                    type="button"
                    className={cn(
                      LAUNCH_BUTTON,
                      "flex items-center rounded-l-none px-1 disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                  />
                }
              >
                <ChevronDownIcon aria-hidden className="size-3.5" />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem disabled={prompt.trim() === ""} onClick={() => void runAtReset()}>
                  <span className={cn(MOCHA_MONO_LABEL, "text-foreground")}>
                    {gt`Run at reset · ${{ time: resetLabel }}`}
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      </div>
      {warning !== null ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-(--mocha-space-plate) gap-y-(--mocha-space-mark) whitespace-nowrap px-(--mocha-space-mark)">
          <span
            role="status"
            data-mocha-sensitive=""
            className={cn(
              MOCHA_MONO_LABEL,
              "mr-auto min-w-0 whitespace-normal",
              warning.exhausted ? "text-destructive" : "text-warning",
            )}
          >
            {warningText}
          </span>
          {cheaper !== null ? (
            <button
              type="button"
              disabled={launching}
              onClick={() => switchModel(cheaper.candidate.key)}
              className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
            >
              {gt`Use ${{ model: CHEAPER_NAMES[cheaper.tier] }}`}
            </button>
          ) : null}
          {resetLabel !== null ? (
            <button
              type="button"
              disabled={disabled || launching || prompt.trim() === ""}
              onClick={() => void runAtReset()}
              className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
            >
              {gt`Run at reset`}
            </button>
          ) : null}
        </div>
      ) : null}
      {target !== null || offered !== null ? (
        <div className="flex min-w-0 items-center gap-(--mocha-space-row) whitespace-nowrap px-(--mocha-space-mark)">
          {target === null ? (
            <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>
              <T>New chat thread</T>
            </span>
          ) : (
            <>
              <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>
                <T>Auto →</T>
              </span>
              <span className="min-w-0 truncate font-mono text-2xs text-foreground">
                {routeTitle}
              </span>
            </>
          )}
          {byJev ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    className={cn(
                      MOCHA_MONO_LABEL,
                      "shrink-0 rounded-xs border border-border px-1 text-foreground",
                    )}
                  />
                }
              >
                {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product name */}
                {"Jev"}
              </TooltipTrigger>
              <TooltipPopup side="top">
                <T>Jev picked this route. The local match was unsure.</T>
              </TooltipPopup>
            </Tooltip>
          ) : null}
          <button
            type="button"
            onClick={() => setChosen(offered?.threadId ?? JEV_NEW)}
            className={cn(
              MOCHA_MONO_LABEL,
              "ml-auto shrink-0 cursor-pointer outline-none transition-colors duration-200 hover:text-foreground focus-visible:text-foreground",
            )}
          >
            {offered === null ? (
              <T>New thread</T>
            ) : (
              <T>
                Route to <Var>{shortTitle(offeredTitle)}</Var>
              </T>
            )}
          </button>
        </div>
      ) : null}
      {askJev && currentJev === null && project !== null ? (
        <MochaJevRouteProbe
          prompt={prompt}
          candidates={jevThreads}
          onAnswer={(key, answer) => setJevAnswer({ key, answer, at: Date.now() })}
        />
      ) : null}
      {project !== null ? (
        <MochaQueuedLaunches
          key={project.environmentId}
          environmentId={project.environmentId}
          now={now}
          canOperate={canOperate}
          onCancelled={(task) => restoreCancelled(project.environmentId, task)}
          onError={setError}
        />
      ) : null}
    </form>
  );
}
