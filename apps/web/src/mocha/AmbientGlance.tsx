import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectReadFileResult } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { part, plural, T, useGT, Var } from "gt-react";
import { useEffect, useState, type ReactNode } from "react";

import { useProjects } from "~/state/entities";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import {
  deriveGlanceSnapshot,
  formatGlanceTime,
  GITHUB_FEED_PATH,
  markGlanceSeen,
  modelHue,
  parseGithubFeed,
  parseWorkspaceFeed,
  safeExternalUrl,
  useGlanceSeenAt,
  WORKSPACE_FEED_PATH,
} from "./ambientGlance.logic";
import {
  findMochaProject,
  useMochaHubRoot,
} from "../components/skillCandidates/skillCandidates.logic";
import { MochaActivity } from "./MochaActivity";
import { useMochaFocus } from "./mochaFocus";

const IDLE_READ_ATOM = Atom.make(AsyncResult.initial<ProjectReadFileResult, never>(false));
const REFRESH_MS = 60_000;
const MONO_LABEL =
  "font-mono text-2xs leading-3.75 tracking-wider uppercase tabular-nums text-muted-foreground";
const TAG =
  "w-10 shrink-0 rounded-xs px-1.5 py-px text-center font-mono text-2xs leading-3.75 tracking-wider uppercase";
const ROW_LINK =
  "min-w-0 truncate rounded-sm transition-colors duration-200 ease-out hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring";

// Arrival lockup (taste rule 6): the tag pops, then its label wipes in. Runs once per mount.
const ARRIVAL = { duration: 250, easing: "cubic-bezier(.23,1,.32,1)", fill: "backwards" } as const;
const prefersReducedMotion = () =>
  typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function arriveTag(element: HTMLElement | null) {
  if (!element || prefersReducedMotion()) return;
  element.animate(
    [
      { opacity: 0, transform: "scale(0.6)" },
      { opacity: 1, transform: "scale(1)" },
    ],
    ARRIVAL,
  );
}

function arriveLabel(element: HTMLElement | null) {
  if (!element || prefersReducedMotion()) return;
  element.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], {
    ...ARRIVAL,
    delay: 80,
  });
}

function useMochaProject() {
  const projects = useProjects();
  const pinnedHub = useMochaHubRoot();
  return findMochaProject(projects, pinnedHub);
}

function useFeedFile(
  target: { readonly environmentId: EnvironmentId; readonly cwd: string } | null,
  relativePath: string,
) {
  const atom = target
    ? projectEnvironment.readFile({
        environmentId: target.environmentId,
        input: { cwd: target.cwd, relativePath, allowMissing: true },
      })
    : IDLE_READ_ATOM;
  const file = AsyncResult.getOrElse(useAtomValue(atom), () => null);
  const refresh = useAtomRefresh(atom);
  return [file && file.exists !== false ? file.contents : null, refresh] as const;
}

function FeedLink({
  url,
  className,
  children,
}: {
  readonly url: string | undefined;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const safeUrl = safeExternalUrl(url);
  if (!safeUrl) return <span className={className}>{children}</span>;
  return (
    <a href={safeUrl} target="_blank" rel="noreferrer" className={`${ROW_LINK} ${className}`}>
      {children}
    </a>
  );
}

function Section({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="grid gap-(--mocha-space-row)">
      <div className={MONO_LABEL}>{label}</div>
      {children}
    </section>
  );
}

export function AmbientGlance() {
  const gt = useGT();
  const project = useMochaProject();
  const access = useFilesystemReadAccess(project?.environmentId ?? null);
  const target =
    project && access.canReadFiles
      ? { environmentId: project.environmentId, cwd: project.workspaceRoot }
      : null;
  const [githubContents, refreshGithub] = useFeedFile(target, GITHUB_FEED_PATH);
  const [workspaceContents, refreshWorkspace] = useFeedFile(target, WORKSPACE_FEED_PATH);
  const seenAt = useGlanceSeenAt();
  const focus = useMochaFocus();
  const [now, setNow] = useState(() => Date.now());
  const [arrivedIds, setArrivedIds] = useState<ReadonlySet<string>>(() => new Set());
  const canRead = target !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-reads the feed files and moves the meeting countdown on a slow clock
  useEffect(() => {
    if (!canRead) return;
    const handle = window.setInterval(() => {
      setNow(Date.now());
      refreshGithub();
      refreshWorkspace();
    }, REFRESH_MS);
    return () => window.clearInterval(handle);
  }, [canRead, refreshGithub, refreshWorkspace]);

  if (!project) return null;

  const snapshot = deriveGlanceSnapshot({
    github: parseGithubFeed(githubContents),
    workspace: parseWorkspaceFeed(workspaceContents),
    seenAt,
    now,
  });
  // Focus mode hides the new-items dot and count; opening the glance still shows everything.
  const newCount = focus ? 0 : snapshot.newIds.size;

  const onOpenChange = (open: boolean) => {
    if (!open) return;
    setArrivedIds(snapshot.newIds);
    setNow(Date.now());
    refreshGithub();
    refreshWorkspace();
    markGlanceSeen(Date.now());
  };

  return (
    <div
      data-mocha-glance=""
      className="shrink-0 border-t border-border/60 px-(--mocha-space-row) py-(--mocha-space-row)"
    >
      <Popover onOpenChange={onOpenChange}>
        <PopoverTrigger
          aria-label={gt`Ambient glance`}
          render={
            <button
              type="button"
              className={`flex w-full cursor-pointer items-center gap-(--mocha-space-row) rounded-sm px-(--mocha-space-mark) py-0.5 text-left transition-colors duration-200 ease-out hover:bg-accent/50 focus-visible:outline-1 focus-visible:outline-ring ${MONO_LABEL}`}
            />
          }
        >
          <span
            aria-hidden
            className={newCount > 0 ? "size-1.5 shrink-0 bg-foreground" : "size-1.5 shrink-0"}
            style={newCount > 0 ? undefined : { boxShadow: "inset 0 0 0 1px var(--border)" }}
          />
          <span className="min-w-0 flex-1 truncate">
            {newCount > 0 ? gt`Glance · ${{ count: newCount }} new` : gt`Glance`}
          </span>
          {snapshot.meetingSoon ? (
            <span className="shrink-0">{gt`Next · ${{ when: snapshot.meetingSoon }}`}</span>
          ) : null}
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="md" padding="compact">
          {snapshot.isEmpty ? (
            <p className="font-mono text-2xs leading-4 text-muted-foreground">
              <T>
                No feeds yet. Scheduled tasks write <Var>{GITHUB_FEED_PATH}</Var> and{" "}
                <Var>{WORKSPACE_FEED_PATH}</Var> in the Mocha project. Run{" "}
                <Var>node scripts/mocha-github-feed.mjs</Var> to fill the GitHub one.
              </T>
            </p>
          ) : (
            <div className="grid gap-(--mocha-space-plate)">
              {snapshot.pushes.length + snapshot.ci.length > 0 ? (
                <Section label={<T>[ GitHub ]</T>}>
                  {snapshot.pushes.map((push) => {
                    const arrived = arrivedIds.has(push.id);
                    return (
                      <div
                        key={push.id}
                        className="flex min-w-0 items-center gap-(--mocha-space-row)"
                      >
                        <span
                          ref={arrived ? arriveTag : undefined}
                          className={TAG}
                          style={{ backgroundColor: modelHue(push.model), color: "#0a0a0a" }}
                        >
                          <T>Push</T>
                        </span>
                        <FeedLink url={push.url} className="text-xs text-foreground">
                          <span ref={arrived ? arriveLabel : undefined} className="inline-block">
                            {push.repo} · {push.branch} ·{" "}
                            {gt`${plural(
                              { count: push.commits },
                              {
                                one: part`${{ count: push.commits }} commit`,
                                other: part`${{ count: push.commits }} commits`,
                              },
                            )}`}
                          </span>
                        </FeedLink>
                      </div>
                    );
                  })}
                  {snapshot.ci.map((run) => {
                    const failed = run.status === "failed";
                    return (
                      <div
                        key={run.id}
                        className="flex min-w-0 items-center gap-(--mocha-space-row)"
                      >
                        <span
                          className={`${TAG} ${failed ? "text-destructive" : "text-muted-foreground"}`}
                          style={{
                            boxShadow: `inset 0 0 0 1px ${failed ? "var(--destructive)" : "var(--border)"}`,
                          }}
                        >
                          <T>CI</T>
                        </span>
                        <FeedLink
                          url={run.url}
                          className={`text-xs ${failed ? "text-destructive" : "text-muted-foreground"}`}
                        >
                          {run.repo} · {run.workflow} ·{" "}
                          {run.status === "passed" ? gt`passed` : failed ? gt`failed` : gt`running`}
                        </FeedLink>
                      </div>
                    );
                  })}
                </Section>
              ) : null}
              {snapshot.mail.length > 0 ? (
                <Section label={<T>[ Mail ]</T>}>
                  {snapshot.mail.map((mail) => (
                    <div key={mail.id} data-mocha-sensitive="" className="grid min-w-0">
                      <FeedLink url={mail.url} className="text-xs text-foreground">
                        {mail.subject}
                      </FeedLink>
                      <div
                        className={`flex items-baseline justify-between gap-(--mocha-space-row) ${MONO_LABEL}`}
                      >
                        <span className="min-w-0 truncate">{mail.from}</span>
                        <span className="shrink-0 tabular-nums">{formatGlanceTime(mail.time)}</span>
                      </div>
                    </div>
                  ))}
                </Section>
              ) : null}
              {snapshot.events.length > 0 ? (
                <Section label={<T>[ Next ]</T>}>
                  {snapshot.events.map((event) => (
                    <div
                      key={event.id}
                      className="flex min-w-0 items-baseline gap-(--mocha-space-row)"
                    >
                      <span className="w-11 shrink-0 font-mono text-2xs leading-3.75 tabular-nums text-muted-foreground">
                        {formatGlanceTime(event.startsAt)}
                      </span>
                      <span
                        data-mocha-sensitive=""
                        className="min-w-0 flex-1 truncate text-xs text-foreground"
                      >
                        {event.title}
                      </span>
                      {event.joinUrl ? (
                        <a
                          href={event.joinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className={`shrink-0 text-xs text-muted-foreground ${ROW_LINK}`}
                        >
                          <T>Join</T>
                        </a>
                      ) : null}
                    </div>
                  ))}
                </Section>
              ) : null}
              {snapshot.contributions ? (
                <MochaActivity
                  id="mocha-glance-activity"
                  contributions={snapshot.contributions}
                  compact
                />
              ) : null}
            </div>
          )}
        </PopoverPopup>
      </Popover>
    </div>
  );
}
