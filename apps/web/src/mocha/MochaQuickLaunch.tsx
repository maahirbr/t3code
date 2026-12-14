import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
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

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn, newMessageId, newThreadId } from "../lib/utils";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "../providerInstances";
import { useProjects } from "../state/entities";
import { environmentPresentations } from "../state/presentation";
import { environmentServerConfigsAtom } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../types";
import { deriveResetReadouts, quotaBadge } from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import { resolveSimModelFamily } from "./simThreadStatus.logic";

export const LAUNCH_PROJECT_STORAGE_KEY = "mocha:home-launch-project:v1";
const ProjectKeySchema = Schema.NullOr(Schema.String);

const FIELD =
  "h-7 min-w-0 cursor-pointer rounded-(--control-radius) bg-transparent px-1.5 font-mono text-xs text-foreground outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const modelKey = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;

/** One line above the Home grid: project, model, prompt, Enter. Starts the thread and opens it. */
export function MochaQuickLaunch(props: {
  readonly inputRef: Ref<HTMLInputElement>;
  readonly now: number;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const sim = useMochaLook() === "sim";
  const projects = useProjects().filter((project) => !project.archivedAt);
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

  const keyOf = (project: (typeof projects)[number]) =>
    scopedProjectKey({ environmentId: project.environmentId, projectId: project.id });
  const project =
    projects.find((candidate) => keyOf(candidate) === storedProjectKey) ?? projects[0] ?? null;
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
        return {
          key: modelKey(entry.instanceId, model.slug),
          selection: { instanceId: entry.instanceId, model: model.slug },
          label: [entry.displayName, model.shortName ?? model.name, badge]
            .filter(Boolean)
            .join(" · "),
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
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-border px-3 py-2",
        !sim && "bg-card",
      )}
      style={sim ? { backgroundColor: "#1b1b1b" } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void launch();
      }}
    >
      <select
        aria-label={gt`Project`}
        value={project ? keyOf(project) : ""}
        disabled={projects.length === 0}
        onChange={(event) => {
          setStoredProjectKey(event.currentTarget.value);
          setPickedModel(null);
        }}
        className={cn(FIELD, "max-w-40")}
      >
        {projects.length === 0 ? <option value="">{gt`No projects`}</option> : null}
        {projects.map((candidate) => (
          <option key={keyOf(candidate)} value={keyOf(candidate)}>
            {candidate.title}
          </option>
        ))}
      </select>
      <select
        aria-label={gt`Model`}
        value={selected?.key ?? ""}
        disabled={options.length === 0}
        onChange={(event) => setPickedModel(event.currentTarget.value)}
        className={cn(FIELD, "max-w-56")}
      >
        {options.length === 0 ? <option value="">{gt`No models`}</option> : null}
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
      {selected?.badge ? (
        <span
          className={cn(MOCHA_MONO_LABEL, selected.badge === "OUT" && "text-destructive")}
          aria-label={gt`Quota used`}
        >
          {selected.badge}
        </span>
      ) : null}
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
        className="h-7 min-w-40 flex-1 bg-transparent px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-placeholder"
      />
      {error !== null ? (
        <span role="alert" className="max-w-48 truncate text-xs text-destructive">
          {error}
        </span>
      ) : null}
      <button
        type="submit"
        disabled={disabled || launching || prompt.trim() === ""}
        className={cn(
          MOCHA_MONO_LABEL,
          "h-7 cursor-pointer rounded-(--control-radius) bg-primary px-2.5 text-primary-foreground outline-none transition-opacity duration-200 hover:opacity-90 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        {launching ? <T>Launching</T> : <T>Launch</T>}
      </button>
    </form>
  );
}
