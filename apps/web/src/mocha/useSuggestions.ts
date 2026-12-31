import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { environmentPresentations } from "../state/presentation";
import { serverEnvironment } from "../state/server";
import { vcsEnvironment } from "../state/vcs";
import { useContextReadings } from "./contextReadings";
import {
  GONE_QUIET_SNOOZE_STORAGE_KEY,
  GoneQuietSnoozesSchema,
  type GoneQuietSnoozes,
} from "./goneQuiet.logic";
import type { MochaHomeThread } from "./mochaHome.logic";
import type { HomeProject } from "./MochaProjects";
import { openWork, type ProjectCard } from "./mochaProjects.logic";
import type { PlacedReminder } from "./mochaReminders";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import {
  deriveSuggestions,
  earlyLaunches,
  laneFacts,
  MORNING_BRIEF_PATH,
  nextTravel,
  NO_SUGGESTION_PREFS,
  parseMorningBrief,
  SUGGESTION_PREFS_STORAGE_KEY,
  SuggestionPrefsSchema,
  type EarlyLaunch,
  type LaneFact,
  type Suggestion,
} from "./suggestions.logic";
import { useHubFile } from "./useHubFile";
import { useWorkspaceFeed } from "./useWorkspaceFeed";

const NO_SNOOZES: GoneQuietSnoozes = {};

const scheduledTasksAtom = Atom.make((get) =>
  [...get(environmentPresentations.presentationsWithProvidersAtom).keys()].flatMap(
    (environmentId) =>
      AsyncResult.getOrElse(
        get(serverEnvironment.scheduledTasksLive({ environmentId, input: {} })),
        () => null,
      )?.tasks ?? [],
  ),
).pipe(Atom.withLabel("mocha-suggestions:scheduled-tasks"));

// As text, so a provider push that changes no suggestion does not render Home.
const usageAtom = Atom.family((now: number) =>
  Atom.make((get) => {
    const presentations = get(environmentPresentations.presentationsWithProvidersAtom);
    const providers = [...presentations.values()].flatMap(
      (presentation) => presentation.serverConfig?.providers ?? [],
    );
    return JSON.stringify({
      lanes: laneFacts(deriveQuotaMeterSnapshot(presentations, now).details, now),
      early: earlyLaunches(get(scheduledTasksAtom), providers, now),
    });
  }).pipe(Atom.setIdleTTL(0)),
);

const noUsageAtom = Atom.make('{"lanes":[],"early":[]}');

interface UsageFacts {
  readonly lanes: ReadonlyArray<LaneFact>;
  readonly early: ReadonlyArray<EarlyLaunch>;
}

/** The status the project cards already hold, read only while a trip is near. Keyed by folder. */
const openWorkAtom = Atom.family((folders: string) =>
  Atom.make((get) =>
    JSON.stringify(
      (JSON.parse(folders) as ReadonlyArray<readonly [string, string]>).map(
        ([environmentId, cwd]) =>
          openWork(
            AsyncResult.getOrElse(
              get(
                vcsEnvironment.status({
                  environmentId: EnvironmentId.make(environmentId),
                  input: { cwd, includeRemote: false },
                }),
              ),
              () => null,
            ),
          ),
      ),
    ),
  ).pipe(Atom.setIdleTTL(0)),
);

export function useSuggestionPrefs() {
  return useLocalStorage(SUGGESTION_PREFS_STORAGE_KEY, NO_SUGGESTION_PREFS, SuggestionPrefsSchema);
}

/** The rows Suggested shows. `reminders` mode has only the due ones and reads no feed. */
export function useSuggestions(input: {
  readonly mode: "all" | "reminders";
  readonly now: number;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly reminders: ReadonlyArray<PlacedReminder>;
  readonly cards: ReadonlyArray<ProjectCard<HomeProject>>;
  readonly quotaKey: string;
}): ReadonlyArray<Suggestion> {
  const { mode, now, threads, reminders, cards, quotaKey } = input;
  const all = mode === "all";
  const feed = useWorkspaceFeed(all);
  const briefFile = useHubFile(all ? MORNING_BRIEF_PATH : null);
  const readings = useContextReadings();
  const [quietSnoozes] = useLocalStorage(
    GONE_QUIET_SNOOZE_STORAGE_KEY,
    NO_SNOOZES,
    GoneQuietSnoozesSchema,
  );
  const [prefs] = useSuggestionPrefs();
  // Held here, so the minute's new usage atom does not open the task list again.
  useAtomMount<unknown>(all ? scheduledTasksAtom : noUsageAtom);
  const usage = JSON.parse(useAtomValue(all ? usageAtom(now) : noUsageAtom)) as UsageFacts;
  const events = feed?.events ?? [];
  const folders =
    nextTravel(events, now) === null
      ? []
      : cards.map(({ project }) => [project.environmentId, project.workspaceRoot]);
  const counts = JSON.parse(useAtomValue(openWorkAtom(JSON.stringify(folders)))) as ReadonlyArray<
    ReturnType<typeof openWork>
  >;

  const suggestions = deriveSuggestions({
    now,
    threads,
    reminders,
    quotaKey,
    prefs,
    events,
    mail: feed?.mail ?? [],
    unsentWork: counts.flatMap((count, index) => {
      const card = cards[index];
      return card === undefined
        ? []
        : [
            {
              ...count,
              projectKey: card.project.key,
              projectTitle: card.project.title,
              folder: card.project.workspaceRoot,
              thread: card.newest,
            },
          ];
    }),
    lanes: usage.lanes,
    earlyLaunches: usage.early,
    readings: all ? readings : {},
    quietSnoozes,
    brief:
      briefFile !== null && briefFile.exists !== false
        ? parseMorningBrief(briefFile.contents)
        : null,
  });
  return all ? suggestions : suggestions.filter(({ kind }) => kind === "reminder");
}
