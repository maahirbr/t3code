import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { GithubFeed, GlanceCi } from "./ambientGlance.logic";
import type { MochaHomeThread } from "./mochaHome.logic";
import {
  deriveFailedReleases,
  deriveProjectCards,
  deriveProjectFailedCi,
  deriveProjectPeerThreads,
  feedRepoMatches,
  PROJECT_PANEL_COLLAPSED_STORAGE_KEY,
  projectRepoRef,
  readProjectPanelCollapsed,
  repoSlugFromRemoteUrl,
  writeProjectPanelCollapsed,
  whereItStopped,
} from "./mochaProjects.logic";

const NOW = new Date(2026, 11, 14, 21, 0).getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const DAY = 24 * 60;

function thread(
  id: string,
  projectKey: string,
  overrides: Partial<MochaHomeThread> = {},
): MochaHomeThread {
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    threadId: id as ThreadId,
    title: id,
    projectName: projectKey,
    projectKey,
    branch: null,
    worktreePath: null,
    projectRoot: null,
    status: "ready",
    muteLevel: null,
    model: "claude-fable-5-2",
    family: "fable",
    runtimeMode: "approval-required",
    interactionMode: "default",
    waitingSince: minutesAgo(1),
    runStartedAt: null,
    runCompletedAt: null,
    runStopped: false,
    latestMessageAt: null,
    createdAt: minutesAgo(2 * DAY),
    updatedAt: minutesAgo(1),
    settledAt: null,
    snoozedUntil: null,
    readyForReview: false,
    ask: null,
    planReady: false,
    lastError: null,
    asyncQuestion: false,
    limit: null,
    subagents: 0,
    runningChildren: 0,
    askingChildren: 0,
    ...overrides,
  };
}

const project = (key: string, slug: string | null = null, title = key) => ({
  key,
  title,
  repo: { slug, folder: key },
});

const ci = (overrides: Partial<GlanceCi>): GlanceCi => ({
  id: "1",
  repo: "me/site",
  workflow: "Deploy site",
  status: "failed",
  ts: minutesAgo(10),
  ...overrides,
});
const feed = (...runs: GlanceCi[]): GithubFeed => ({
  pushes: [],
  ci: runs,
  releases: [],
  contributions: null,
});

describe("matching a project to feed repos", () => {
  it("reads owner/repo from ssh and https remotes, and nothing from a local path", () => {
    expect(repoSlugFromRemoteUrl("git@github.com:Me/Site.git")).toBe("me/site");
    expect(repoSlugFromRemoteUrl("ssh://git@github.com/me/site.git")).toBe("me/site");
    expect(repoSlugFromRemoteUrl("https://github.com/me/site/")).toBe("me/site");
    expect(repoSlugFromRemoteUrl("/Users/me/remotes/site.git")).toBeNull();
  });

  it("uses the folder name only when the project has no known remote", () => {
    const local = projectRepoRef({ workspaceRoot: "/code/site/" });
    expect(feedRepoMatches(local, "anyone/Site")).toBe(true);
    const remote = projectRepoRef({
      workspaceRoot: "/code/site",
      repositoryIdentity: { locator: { remoteUrl: "git@github.com:me/site.git" } },
    });
    expect(feedRepoMatches(remote, "me/site")).toBe(true);
    expect(feedRepoMatches(remote, "anyone/site")).toBe(false);
  });
});

describe("deriveProjectCards", () => {
  const titles = (input: Parameters<typeof deriveProjectCards>[0]) =>
    deriveProjectCards(input).map((card) => card.project.key);

  it("puts live projects first, then the newest, and drops a quiet week", () => {
    expect(
      titles({
        projects: [project("old"), project("recent"), project("live"), project("empty")],
        threads: [
          thread("a", "old", { updatedAt: minutesAgo(8 * DAY) }),
          thread("b", "recent", { updatedAt: minutesAgo(5) }),
          thread("c", "live", { status: "working", updatedAt: minutesAgo(90) }),
        ],
        github: null,
        now: NOW,
      }),
    ).toEqual(["live", "recent"]);
  });

  it("keeps live cards in run order while their threads stream", () => {
    const run = (id: string, startedAgo: number, updatedAgo: number) =>
      thread(id, id, {
        status: "working",
        runStartedAt: minutesAgo(startedAgo),
        updatedAt: minutesAgo(updatedAgo),
      });
    const order = (aUpdated: number, bUpdated: number) =>
      titles({
        projects: [project("b"), project("a")],
        threads: [run("a", 30, aUpdated), run("b", 10, bUpdated)],
        github: null,
        now: NOW,
      });
    expect(order(0, 5)).toEqual(["a", "b"]);
    expect(order(5, 0)).toEqual(["a", "b"]);
  });

  it("never hides a run behind the limit, the window or a stale scratch title", () => {
    const keys = Array.from({ length: 8 }, (_, index) => `p${index}`);
    const run = { status: "working", updatedAt: minutesAgo(9 * DAY) } as const;
    const input = (overrides: Partial<MochaHomeThread>) => ({
      projects: keys.map((key) => project(key, null, "scratch-2026-11-02-x")),
      threads: keys.map((key) => thread(key, key, overrides)),
      github: null,
      now: NOW,
    });
    expect(titles(input(run))).toHaveLength(8);
    expect(titles({ ...input({}), projects: keys.map((key) => project(key)) })).toHaveLength(6);
  });

  it("shows CI on the card only while the newest run for that repo is failed", () => {
    const card = (github: GithubFeed) =>
      deriveProjectCards({
        projects: [project("site", "me/site")],
        threads: [thread("a", "site")],
        github,
        now: NOW,
      })[0];
    expect(card(feed(ci({})))?.failedCi).toEqual({ workflow: "Deploy site" });
    expect(card(feed(ci({}), ci({ status: "passed", ts: minutesAgo(2) })))?.failedCi).toBeNull();
    expect(card(feed(ci({ repo: "me/other" })))?.failedCi).toBeNull();
  });
});

describe("deriveFailedReleases", () => {
  it("keeps release and deploy failures, newest first, and ignores other workflows", () => {
    const failed = deriveFailedReleases(
      feed(
        ci({ id: "1", ts: minutesAgo(30) }),
        ci({ id: "2", workflow: "Release", repo: "me/app", ts: minutesAgo(5) }),
        ci({ id: "3", workflow: "Lint" }),
      ),
    );
    expect(failed.map((run) => run.id)).toEqual(["2", "1"]);
  });

  it("clears on a later pass of the same workflow, but not while a retry runs", () => {
    const retry = ci({ id: "2", status: "running", ts: minutesAgo(1) });
    const pass = ci({ id: "3", status: "passed", ts: minutesAgo(1) });
    expect(deriveFailedReleases(feed(ci({}), retry))).toHaveLength(1);
    expect(deriveFailedReleases(feed(ci({}), pass))).toEqual([]);
    expect(deriveFailedReleases(null)).toEqual([]);
  });
});

describe("deriveProjectFailedCi", () => {
  it("returns the newest failed CI run matching the repo, or null when cleared", () => {
    const repo = projectRepoRef({
      workspaceRoot: "/code/site",
      repositoryIdentity: { locator: { remoteUrl: "git@github.com:me/site.git" } },
    });
    expect(deriveProjectFailedCi(repo, feed(ci({ url: "https://ci.example/1" })))).toEqual({
      workflow: "Deploy site",
      url: "https://ci.example/1",
    });
    expect(
      deriveProjectFailedCi(repo, feed(ci({}), ci({ status: "passed", ts: minutesAgo(2) }))),
    ).toBeNull();
    expect(deriveProjectFailedCi(repo, null)).toBeNull();
  });
});

describe("deriveProjectPeerThreads", () => {
  it("excludes the current thread, caps at 3, and orders live > waiting > active > settled", () => {
    const peers = deriveProjectPeerThreads({
      projectKey: "site",
      currentThreadKey: "env:current",
      threads: [
        thread("current", "site", { status: "working", updatedAt: minutesAgo(0) }),
        thread("other-project", "other", { status: "working", updatedAt: minutesAgo(0) }),
        thread("settled-new", "site", {
          status: "ready",
          settledAt: minutesAgo(1),
          updatedAt: minutesAgo(1),
        }),
        thread("active-old", "site", { status: "ready", updatedAt: minutesAgo(20) }),
        thread("need-input", "site", { status: "input", updatedAt: minutesAgo(30) }),
        thread("running-old", "site", { status: "working", updatedAt: minutesAgo(40) }),
        thread("active-new", "site", { status: "ready", updatedAt: minutesAgo(5) }),
      ],
    });
    expect(peers.map((item) => item.threadId)).toEqual(["running-old", "need-input", "active-new"]);
  });
});

describe("project panel collapsed storage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads and writes collapsed state and swallows storage errors", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    expect(readProjectPanelCollapsed()).toBe(false);
    writeProjectPanelCollapsed(true);
    expect(store.get(PROJECT_PANEL_COLLAPSED_STORAGE_KEY)).toBe("1");
    expect(readProjectPanelCollapsed()).toBe(true);
    writeProjectPanelCollapsed(false);
    expect(readProjectPanelCollapsed()).toBe(false);

    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    expect(readProjectPanelCollapsed()).toBe(false);
    expect(() => writeProjectPanelCollapsed(true)).not.toThrow();
  });
});

describe("whereItStopped", () => {
  it.each([
    ["the last question", "Done.\n\nShould I push it?\n\nTests pass.", "Should I push it?"],
    [
      "only the question of a paragraph",
      "- The build is green. Do you want **v2**?",
      "Do you want **v2**?",
    ],
    [
      "the last line when nothing is asked",
      "Fixed it.\n\nAll 12 tests pass.\n",
      "All 12 tests pass.",
    ],
    ["prose, not code", "Run this:\n\n```sh\nls *.md?\n```", "Run this:"],
    ["prose before an unclosed fence", "Run this:\n```sh\nls", "Run this:"],
  ])("picks %s", (_, message, expected) => {
    expect(whereItStopped(message)).toBe(expected);
  });

  it("has nothing to say for a message without words", () => {
    expect(whereItStopped("---\n")).toBeNull();
  });
});
