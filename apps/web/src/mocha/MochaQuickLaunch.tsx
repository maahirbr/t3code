import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useState, type Ref } from "react";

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
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useScratchProject } from "../hooks/useScratchProject";
import { cn, newMessageId, newThreadId } from "../lib/utils";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../providerInstances";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { environmentPresentations } from "../state/presentation";
import { environmentServerConfigsAtom } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../types";
import {
  deriveResetReadouts,
  isStaleScratchTitle,
  quotaBadge,
  rankProjectsByActivity,
} from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import {
  resolveSimModelFamily,
  SIM_MODEL_HUES,
  type SimModelFamily,
} from "./simThreadStatus.logic";

export const LAUNCH_PROJECT_STORAGE_KEY = "mocha:home-launch-project:v1";
const ProjectKeySchema = Schema.NullOr(Schema.String);

const modelKey = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;

function parentFolderLabel(workspaceRoot: string): string | null {
  const parts = workspaceRoot.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? (parts[parts.length - 2] ?? null) : null;
}

function ModelSquare({ family }: { readonly family: SimModelFamily }) {
  if (family === "unknown") return null;
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 rounded-xs"
      style={{ backgroundColor: SIM_MODEL_HUES[family] }}
    />
  );
}

/** One line above the Home grid: project, model, prompt, Enter. Starts the thread and opens it. */
export function MochaQuickLaunch(props: {
  readonly inputRef: Ref<HTMLInputElement>;
  readonly now: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const sim = useMochaLook() === "sim";
  const { scratchWorkspaceRootFor } = useScratchProject();
  const activeProjects = useProjects().filter((project) => !project.archivedAt);
  const threadShells = useQuietThreadShells();
  const configs = useAtomValue(environmentServerConfigsAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const readouts = deriveResetReadouts(deriveQuotaMeterSnapshot(presentations, props.now).lanes);
  const [storedProjectKey, setStoredProjectKey] = useLocalStorage(
    LAUNCH_PROJECT_STORAGE_KEY,
    null,
    ProjectKeySchema,
  );
  const [pickedModel, setPickedModel] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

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
  const repoProjects = rankProjectsByActivity(
    launchable
      .filter((candidate) => !isScratch(candidate))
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
  const repoEntries = repoProjects.map((candidate) => {
    const duplicate = (titleCounts.get(candidate.title) ?? 0) > 1;
    const parent = duplicate ? parentFolderLabel(candidate.workspaceRoot) : null;
    return {
      key: keyOf(candidate),
      project: candidate,
      label: parent ? `${candidate.title} (${parent})` : candidate.title,
    };
  });
  const scratchEntry = scratchProject
    ? { key: keyOf(scratchProject), project: scratchProject, label: gt`Chat (no repo)` }
    : null;
  const selectableEntries = scratchEntry ? [...repoEntries, scratchEntry] : repoEntries;
  const selectedEntry =
    selectableEntries.find((entry) => entry.key === storedProjectKey) ??
    repoEntries[0] ??
    scratchEntry ??
    null;
  const project = selectedEntry?.project ?? null;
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
    .filter((entry) => entry.enabled && entry.isAvailable)
    .flatMap((entry) =>
      entry.models.map((model) => {
        const family = resolveSimModelFamily(model.slug, entry.instanceId);
        const badge = quotaBadge(family, readouts);
        const shortName = model.shortName ?? model.name;
        return {
          key: modelKey(entry.instanceId, model.slug),
          selection: { instanceId: entry.instanceId, model: model.slug },
          family,
          shortLabel: shortName,
          menuLabel: `${entry.displayName} · ${shortName}`,
          badge,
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

  const launch = async () => {
    const text = prompt.trim();
    if (text === "" || launching || !canOperate) return;
    if (project === null || selected === null || projectSettings === null) return;
    setLaunching(true);
    setError(null);
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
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
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setError(failure instanceof Error ? failure.message : gt`Thread not started.`);
      }
      return;
    }
    setPrompt("");
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(project.environmentId, threadId)),
    });
  };

  return (
    <form
      aria-label={gt`Start a thread`}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded border border-border px-3 py-2",
        !sim && "bg-card",
      )}
      style={sim ? { backgroundColor: "#1b1b1b" } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void launch();
      }}
    >
      <div className="flex min-w-0 max-w-44 shrink overflow-hidden">
        <Select
          value={selectedEntry?.key ?? ""}
          disabled={selectableEntries.length === 0}
          onValueChange={(nextKey) => {
            if (!nextKey) return;
            setStoredProjectKey(nextKey);
            setPickedModel(null);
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
                {repoEntries.length > 0 ? <SelectSeparator /> : null}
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
      <div className="flex min-w-0 max-w-56 shrink overflow-hidden">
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
                <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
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
                <span className="flex min-w-0 items-center justify-between gap-3 font-mono text-xs">
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <ModelSquare family={option.family} />
                    <span className="truncate">{option.menuLabel}</span>
                  </span>
                  {option.badge ? (
                    <span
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
      <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
      <input
        ref={props.inputRef}
        value={prompt}
        disabled={launching}
        onChange={(event) => {
          setPrompt(event.currentTarget.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.blur();
        }}
        placeholder={gt`Start a thread…`}
        aria-label={gt`Prompt`}
        className="h-7 min-w-24 flex-1 bg-transparent px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-placeholder"
      />
      {error !== null ? (
        <span role="alert" className="min-w-0 max-w-48 shrink truncate text-xs text-destructive">
          {error}
        </span>
      ) : null}
      <button
        type="submit"
        disabled={disabled || launching || prompt.trim() === ""}
        className={cn(
          MOCHA_MONO_LABEL,
          "h-7 shrink-0 cursor-pointer rounded-(--control-radius) bg-primary px-2.5 text-primary-foreground outline-none transition-opacity duration-200 hover:opacity-90 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        {launching ? <T>Launching</T> : <T>Launch</T>}
      </button>
    </form>
  );
}
