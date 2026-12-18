import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";
import { part, plural, T, useGT } from "gt-react";
import type { CSSProperties } from "react";

import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { environmentThreadDetails } from "../state/threads";
import { vcsEnvironment } from "../state/vcs";
import {
  GITHUB_FEED_PATH,
  parseGithubFeed,
  safeExternalUrl,
  type GithubFeed,
} from "./ambientGlance.logic";
import {
  formatWaiting,
  type MochaHomeThread,
  type Momentum,
  type RunningItem,
} from "./mochaHome.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MochaHeldMark } from "./MochaHeldMark";
import { useMochaLook } from "./mochaLook";
import {
  deriveFailedReleases,
  deriveProjectCards,
  isIdleCard,
  openWork,
  projectRepoRef,
  type FailedCiSummary,
  type ProjectCard,
  lastAgentMessage,
  type ProjectCardInput,
  whereItStopped,
} from "./mochaProjects.logic";
import { MOCHA_MONO_LABEL, MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { MochaSettleNote } from "./MochaSettleNote";
import { minutesBetween } from "./localTime.logic";
import { useMochaProject } from "./useMochaProject";

const HUE_VAR = (hue: string) => ({ "--mocha-home-hue": hue }) as CSSProperties;
const QUIET =
  "rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** The hub's GitHub feed. Ambient Glance reads the same file and keeps it fresh for both. */
export function useGithubFeed(): GithubFeed | null {
  const mocha = useMochaProject();
  const access = useFilesystemReadAccess(mocha?.environmentId ?? null);
  const file = useEnvironmentQuery(
    mocha && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: mocha.environmentId,
          input: { cwd: mocha.workspaceRoot, relativePath: GITHUB_FEED_PATH, allowMissing: true },
        })
      : null,
  ).data;
  return parseGithubFeed(file && file.exists !== false ? file.contents : null);
}

/** One red line while any repo's release or deploy is broken; nothing otherwise. */
export function MochaReleaseBanner(props: {
  readonly github: GithubFeed | null;
  readonly now: number;
}) {
  const gt = useGT();
  const failed = deriveFailedReleases(props.github);
  const [latest] = failed;
  if (!latest) return null;
  const url = safeExternalUrl(latest.url);
  const at = Date.parse(latest.ts);
  return (
    <div
      role="status"
      className={cn(
        MOCHA_MONO_LABEL,
        "flex h-8 min-w-0 items-center gap-(--mocha-space-plate) whitespace-nowrap rounded-(--control-radius) bg-destructive/12 px-(--mocha-space-body) text-destructive",
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        {gt`${{ workflow: latest.workflow }} failed · ${{ repo: latest.repo }}`}
      </span>
      {failed.length > 1 ? (
        <span className="shrink-0">{gt`+ ${{ count: failed.length - 1 }} more failing`}</span>
      ) : null}
      {Number.isFinite(at) ? (
        <span className="shrink-0">{formatWaiting(minutesBetween(at, props.now))}</span>
      ) : null}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className={cn(QUIET, "shrink-0")}>
          <T>View run</T>
        </a>
      ) : null}
    </div>
  );
}

/**
 * Uncommitted files and unpushed commits in the project folder. Passive: it reads what the server
 * already holds and never starts a fetch, so the unpushed count shows only once the server has it.
 */
export function UnpushedWork(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly className?: string;
}) {
  const gt = useGT();
  const status = useEnvironmentQuery(
    vcsEnvironment.status({
      environmentId: props.environmentId,
      input: { cwd: props.cwd, includeRemote: false },
    }),
  ).data;
  const { unpushed, uncommitted } = openWork(status);
  const parts = [
    unpushed > 0 ? gt`${{ count: unpushed }} unpushed` : null,
    uncommitted > 0 ? gt`${{ count: uncommitted }} uncommitted` : null,
  ].filter((text) => text !== null);
  if (parts.length === 0) return null;
  return (
    <span className={cn("min-w-0 truncate text-foreground", props.className)}>
      {parts.join(" · ")}
    </span>
  );
}

export function ProjectFailedCi(props: {
  readonly failedCi: FailedCiSummary | null;
  readonly className?: string;
}) {
  const gt = useGT();
  if (props.failedCi === null) return null;
  const ciUrl = safeExternalUrl(props.failedCi.url);
  const ciText = gt`${{ workflow: props.failedCi.workflow }} failed`;
  return ciUrl ? (
    <a
      href={ciUrl}
      target="_blank"
      rel="noreferrer"
      className={cn(MOCHA_MONO_LABEL, QUIET, "min-w-0 truncate text-destructive", props.className)}
    >
      {ciText}
    </a>
  ) : (
    <span className={cn(MOCHA_MONO_LABEL, "min-w-0 truncate text-destructive", props.className)}>
      {ciText}
    </span>
  );
}

/**
 * What the agent last asked or said. Mounted on idle cards only, because thread rows carry no
 * message text: it opens the thread's own bounded snapshot, as a Needs You card does.
 */
function WhereWasI({ thread }: { readonly thread: MochaHomeThread }) {
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const message = useAtomValue(environmentThreadDetails.threadAtom(ref), lastAgentMessage);
  const stopped =
    pending?.userInputs[0]?.questions[0]?.question ??
    (message === null ? null : whereItStopped(message));
  if (stopped === null) return null;
  return (
    <span className="col-span-full truncate text-xs text-muted-foreground">
      {markdownPlainText(stopped)}
    </span>
  );
}

export function RunLanes(props: {
  readonly items: ReadonlyArray<RunningItem>;
  readonly onOpen: (thread: MochaHomeThread) => void;
  /** Title on its own line, bar and time under it: for narrow project cards. */
  readonly stacked?: boolean;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <ul className="grid grid-cols-1 gap-(--mocha-space-row)">
      {props.items.map((item) => (
        <li key={item.thread.key}>
          <button
            type="button"
            onClick={() => props.onOpen(item.thread)}
            className={cn(
              QUIET,
              "grid w-full cursor-pointer items-center gap-x-(--mocha-space-body) text-left text-sm text-foreground",
              props.stacked
                ? "grid-cols-[minmax(0,1fr)_auto] gap-y-(--mocha-space-mark)"
                : "grid-cols-[minmax(0,1fr)_5rem_auto]",
            )}
          >
            <span className={props.stacked ? "col-span-2 line-clamp-2" : "truncate"}>
              <MochaBroadcastText text={item.thread.title} />
            </span>
            <span aria-hidden className="relative h-(--mocha-bar-height,4px)">
              <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
              <span
                data-mocha-running-bar=""
                data-mocha-home-stripes={isMochaLook ? "" : undefined}
                className="absolute inset-y-0 rounded-full"
                style={{
                  ...HUE_VAR(item.hue),
                  left: `${item.laneOffset}%`,
                  width: `${item.laneWidth}%`,
                  backgroundColor: isMochaLook ? undefined : item.hue,
                }}
              />
            </span>
            <span className={cn(MOCHA_MONO_LABEL, "min-w-8 text-right")}>
              {formatWaiting(item.elapsedMinutes)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function TodayCount({ momentum }: { readonly momentum: Momentum }) {
  const gt = useGT();
  if (momentum.squares.length === 0) return null;
  return (
    <div className="flex min-w-0 items-center gap-(--mocha-space-row)">
      <span aria-hidden className="flex min-w-0 gap-(--mocha-space-mark) overflow-hidden">
        {momentum.squares.map((square) => (
          <i
            key={square.key}
            data-mocha-home-stripes={square.form === "running" ? "" : undefined}
            className="size-2 shrink-0 rounded-xs"
            style={
              square.form === "done"
                ? { boxShadow: `inset 0 0 0 1px ${square.hue}` }
                : square.form === "need"
                  ? { backgroundColor: square.hue }
                  : HUE_VAR(square.hue)
            }
          />
        ))}
      </span>
      <span className={cn(MOCHA_MONO_LABEL, "shrink-0")}>
        {gt`${{ closed: momentum.closed }} closed · ${{ open: momentum.open }} open`}
      </span>
    </div>
  );
}

export interface HomeProject extends ProjectCardInput {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
}

function ProjectCardView(props: {
  readonly card: ProjectCard<HomeProject>;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly now: number;
  readonly onOpen: (thread: MochaHomeThread) => void;
}) {
  const { card } = props;
  return (
    <article
      aria-label={card.project.title}
      className="flex min-w-0 flex-col gap-(--mocha-space-body) rounded-(--radius) bg-card p-(--mocha-space-plate)"
    >
      <div
        className={cn(
          MOCHA_MONO_LABEL,
          "flex min-w-0 flex-wrap items-center justify-between gap-x-(--mocha-space-body) gap-y-(--mocha-space-mark) whitespace-nowrap",
        )}
      >
        <h3 className="min-w-0 truncate text-foreground">
          <MochaBroadcastText text={card.project.title} />
        </h3>
        <span className="flex min-w-0 shrink-0 items-center gap-(--mocha-space-body)">
          <UnpushedWork
            environmentId={card.project.environmentId}
            cwd={card.project.workspaceRoot}
          />
        </span>
      </div>
      {card.running.length > 0 ? (
        <RunLanes items={card.running} onOpen={props.onOpen} stacked />
      ) : (
        <div className="flex min-w-0 items-start gap-(--mocha-space-row)">
          <button
            type="button"
            onClick={() => props.onOpen(card.newest)}
            className={cn(
              QUIET,
              "grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-(--mocha-space-body) gap-y-(--mocha-space-mark) text-left text-sm text-muted-foreground",
            )}
          >
            <span className="line-clamp-2">
              <MochaBroadcastText text={card.newest.title} />
            </span>
            <span className={MOCHA_MONO_LABEL}>
              {formatWaiting(minutesBetween(card.lastActivity, props.now))}
            </span>
            {isIdleCard(card, props.now) ? <WhereWasI thread={card.newest} /> : null}
          </button>
          <MochaHeldMark
            threadRef={{ environmentId: card.newest.environmentId, threadId: card.newest.threadId }}
            onOpen={() => props.onOpen(card.newest)}
            className="mt-0.5"
          />
        </div>
      )}
      <MochaSettleNote projectKey={card.project.key} threads={props.threads} />
      {card.momentum.squares.length > 0 || card.failedCi !== null ? (
        <div className="mt-auto flex min-w-0 items-center justify-between gap-(--mocha-space-body)">
          <TodayCount momentum={card.momentum} />
          <ProjectFailedCi failedCi={card.failedCi} className="ml-auto" />
        </div>
      ) : null}
    </article>
  );
}

/** Home's project cards. Nothing while the section is hidden, so nothing reads their folders. */
export function useProjectCards(input: {
  readonly shown: boolean;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly github: GithubFeed | null;
  readonly now: number;
}): ReadonlyArray<ProjectCard<HomeProject>> {
  const projects = useProjects()
    .filter((project) => !project.archivedAt)
    .map((project) => ({
      key: scopedProjectKey({ environmentId: project.environmentId, projectId: project.id }),
      title: project.title,
      repo: projectRepoRef(project),
      environmentId: project.environmentId,
      workspaceRoot: project.workspaceRoot,
    }));
  if (!input.shown) return [];
  return deriveProjectCards({
    projects,
    threads: input.threads,
    github: input.github,
    now: input.now,
  });
}

/** One card per active project: its runs, today's count, and work that has not left the machine. */
export function MochaProjectCards(props: {
  readonly cards: ReadonlyArray<ProjectCard<HomeProject>>;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly now: number;
  readonly onOpen: (thread: MochaHomeThread) => void;
}) {
  const gt = useGT();
  const { cards } = props;
  return (
    <section aria-labelledby="mocha-projects" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-projects">
        {cards.length === 0
          ? gt`No active projects`
          : gt`${plural(
              { count: cards.length },
              {
                one: part`${{ count: cards.length }} active project`,
                other: part`${{ count: cards.length }} active projects`,
              },
            )}`}
      </MochaSectionLabel>
      {cards.length > 0 ? (
        <div className="grid grid-cols-1 gap-(--mocha-space-plate) lg:grid-cols-2">
          {cards.map((card) => (
            <ProjectCardView
              key={card.project.key}
              card={card}
              threads={props.threads}
              now={props.now}
              onOpen={props.onOpen}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
