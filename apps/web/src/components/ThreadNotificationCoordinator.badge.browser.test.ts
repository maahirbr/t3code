import { getMessages } from "gt-react";
import type { AnyRouter } from "@tanstack/react-router";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it, vi } from "vite-plus/test";

import { fakeTimers, stubGlobal } from "../../test/render";
import { RELEASED_COMPLETION_GRACE_MS } from "./ThreadNotificationCoordinator.logic";

const state = vi.hoisted(() => ({
  mode: "notifications",
  inApp: false,
  onlyWhenNeeded: false,
  toast: vi.fn(),
  closeToast: vi.fn(),
  shells: null as unknown as { set: (id: string, value: unknown) => void },
  navigate: vi.fn(),
  sound: vi.fn(),
  unlock: vi.fn(),
  badge: vi.fn(),
  poppedOut: false,
  popoutFocused: false,
  settingsListeners: new Set<() => void>(),
}));
vi.mock(import("./ui/toast"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    toastManager: {
      ...actual.toastManager,
      add: state.toast as never,
      close: state.closeToast as never,
    },
  };
});
vi.mock(import("../state/shell"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentShell: {
      ...actual.environmentShell,
      stateValueAtom: ((id: string) => shellAtom(id)) as never,
    },
  };
});
vi.mock(import("../state/presentation"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentSummaries: {
      ...actual.environmentSummaries,
      // Read lazily: the factory runs before this module's own bindings exist.
      get environmentIdsAtom() {
        return environmentIdsAtom as never;
      },
    },
  };
});
vi.mock(import("../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      pendingSubagentRequestsAtom: (() => noRequestsAtom) as never,
      get delegatedUnderParentAtom() {
        return noDelegatedAtom as never;
      },
    },
  };
});
vi.mock(import("../state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentProjects: {
      ...actual.environmentProjects,
      get projectsAtom() {
        return projectsAtom as never;
      },
    },
  };
});
vi.mock(import("../hooks/useSettings"), async (original) => ({
  ...(await original()),
  subscribeClientSettings: ((listener: () => void) => {
    state.settingsListeners.add(listener);
    return () => state.settingsListeners.delete(listener);
  }) as never,
  getClientSettings: (() => ({
    notificationMode: state.mode,
    inAppNotificationsEnabled: state.inApp,
    notificationsOnlyWhenNeeded: state.onlyWhenNeeded,
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  })) as never,
}));
vi.mock(import("../threadNotifications"), async (original) => ({
  ...(await original()),
  playNotificationSound: state.sound,
  unlockNotificationAudio: state.unlock,
  setNotificationBadge: state.badge,
}));

// mocha-layer: focus
const focusTunnel = vi.hoisted(() => ({ on: false }));
vi.mock(import("../mocha/mochaFocus"), async (original) => ({
  ...(await original()),
  isMochaFocusTunnelOn: () => focusTunnel.on,
}));
// mocha-layer: ask
const finished = vi.hoisted(() => ({
  ask: null as { question: string | null; count: number } | null,
}));
vi.mock(import("../mocha/finishedAsk"), async (original) => ({
  ...(await original()),
  readFinishedAskSoon: async () => finished.ask,
}));
vi.mock(import("../threadPopoutStore"), async (original) => ({
  ...(await original()),
  isThreadPoppedOut: (() => state.poppedOut) as never,
  isThreadPopoutFocused: (() => state.popoutFocused) as never,
}));

import { useRightPanelStore } from "../rightPanelStore";
import { useUiStateStore } from "../uiStateStore";
import { clearAllThreadMutes, readThreadMute, setThreadMute } from "../mocha/threadMute";
import { setMochaLook } from "../mocha/mochaLook";
import { dropMochaInterrupts, readMochaInterrupts } from "../mocha/mochaNotify";
import { startThreadNotifications } from "./ThreadNotificationCoordinator";

let registry: AtomRegistry.AtomRegistry;
const shellAtom = Atom.family((_id: string) => Atom.make<unknown>(null));
const environmentIdsAtom = Atom.make<ReadonlyArray<string>>([]);
const noRequestsAtom = Atom.make<ReadonlyMap<string, "approval" | "user_input">>(new Map());
const noDelegatedAtom = Atom.make<ReadonlySet<string>>(new Set<string>());
const projectsAtom = Atom.make(
  ["project", "other"].map((id) => ({
    id,
    environmentId: "one",
    title: id,
    workspaceRoot: `/repo/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-09-13T07:00:00.000Z",
    updatedAt: "2026-09-13T07:00:00.000Z",
    scripts: [],
  })),
);
state.shells = { set: (id, value) => registry.set(shellAtom(id), value) };

class TestNotification extends EventTarget {
  static permission = "granted";
  static sent: TestNotification[] = [];
  close = vi.fn();
  get tag() {
    return this.options.tag ?? "";
  }
  constructor(
    readonly title: string,
    readonly options: NotificationOptions,
  ) {
    super();
    TestNotification.sent.push(this);
  }
}

const thread = {
  id: "thread",
  title: "Test thread",
  archivedAt: null as string | null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  pendingRequestId: "request-1",
  session: null as { status: string } | null,
  latestTurn: { turnId: "turn", state: "running", completedAt: null as string | null },
};
let focused = false;
let visibility = "visible";

const SHELL_NOW = DateTime.makeUnsafe("2026-09-13T07:00:00.000Z");

function toV2ThreadShell(input: typeof thread) {
  const latestTurn = input.latestTurn;
  return {
    id: input.id,
    projectId: "project",
    title: input.title,
    providerInstanceId: "codex",
    modelSelection: { instanceId: "codex", model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: {
      rootThreadId: input.id,
      parentThreadId: null,
      relationshipToParent: null,
    },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    latestRunId: latestTurn.turnId,
    activeRunId: null,
    status:
      latestTurn.state === "completed"
        ? "completed"
        : latestTurn.state === "error" || input.session?.status === "error"
          ? "failed"
          : "running",
    pendingRuntimeRequest: input.hasPendingUserInput
      ? { id: input.pendingRequestId, kind: "user_input", createdAt: SHELL_NOW }
      : input.hasPendingApprovals
        ? { id: input.pendingRequestId, kind: "command", createdAt: SHELL_NOW }
        : null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: SHELL_NOW,
    updatedAt: SHELL_NOW,
    latestRunRequestedAt: SHELL_NOW,
    latestRunStartedAt: SHELL_NOW,
    latestRunCompletedAt: latestTurn.completedAt
      ? DateTime.makeUnsafe(latestTurn.completedAt)
      : undefined,
    archivedAt: input.archivedAt ? DateTime.makeUnsafe(input.archivedAt) : null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  };
}

function shell(overrides: Partial<typeof thread> = {}, ...others: Partial<typeof thread>[]) {
  return {
    status: "live",
    snapshot: Option.some({
      threads: [overrides, ...others].map((override) =>
        toV2ThreadShell({ ...thread, ...override }),
      ),
    }),
  };
}
// The mocked modules read `state` and the focus flags, so every test resets them before
// starting the service.
function setup() {
  vi.clearAllMocks();
  const stack = new AsyncDisposableStack();
  registry = AtomRegistry.make();
  const testRegistry = registry;
  stack.defer(() => testRegistry.dispose());
  state.mode = "notifications";
  state.inApp = false;
  finished.ask = null;
  state.onlyWhenNeeded = false;
  state.settingsListeners.clear();
  useUiStateStore.setState({ sidebarProjectScopeKeys: [] });
  stack.defer(() => useUiStateStore.setState({ sidebarProjectScopeKeys: [] }));
  registry.set(environmentIdsAtom, ["one", "two"]);
  registry.set(noRequestsAtom, new Map());
  state.shells.set("one", shell());
  state.shells.set("two", shell());
  focused = false;
  visibility = "visible";
  TestNotification.permission = "granted";
  TestNotification.sent = [];
  stack.use(stubGlobal("Notification", TestNotification));
  stack.use(vi.spyOn(window, "focus").mockImplementation(() => undefined));
  stack.use(vi.spyOn(document, "hasFocus").mockImplementation(() => focused));
  stack.use(
    vi
      .spyOn(document, "visibilityState", "get")
      .mockImplementation(() => visibility as DocumentVisibilityState),
  );
  const routeListeners = new Set<() => void>();
  const route = { params: {} as Record<string, string> };
  const router = {
    state: { matches: [route] },
    navigate: state.navigate,
    subscribe: (_event: string, listener: () => void) => {
      routeListeners.add(listener);
      return () => routeListeners.delete(listener);
    },
  } as unknown as AnyRouter;
  return {
    start: () => {
      stack.defer(startThreadNotifications(testRegistry, router));
    },
    setEnvironmentIds: (ids: ReadonlyArray<string>) => testRegistry.set(environmentIdsAtom, ids),
    openThread: (environmentId: string, threadId: string) => {
      route.params = { environmentId, threadId };
      for (const listener of routeListeners) listener();
    },
    changeSettings: () => {
      for (const listener of state.settingsListeners) listener();
    },
    [Symbol.asyncDispose]: () => stack.disposeAsync(),
  };
}

it("notifies for a request added while a cursor-only snapshot keeps the thread list", async () => {
  await using app = setup();
  const initial = shell();
  app.setEnvironmentIds(["one"]);
  state.shells.set("one", initial);
  app.start();

  state.shells.set("one", {
    ...initial,
    snapshot: Option.map(initial.snapshot, (value) => ({ ...value, snapshotSequence: 1 })),
  });
  registry.set(noRequestsAtom, new Map([["thread", "approval"]]));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(TestNotification.sent[0]?.title).toBe("Approval needed");
});

it.each(["hasPendingApprovals"] as const)(
  "badges %s and clears when notifications are disabled",
  async (flag) => {
    await using app = setup();
    app.start();
    state.shells.set("one", shell({ [flag]: true }));
    await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
    expect(state.badge).toHaveBeenLastCalledWith(1);
    const notification = TestNotification.sent[0]!;
    notification.dispatchEvent(new Event("click"));
    expect(state.navigate).toHaveBeenCalledWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: EnvironmentId.make("one"), threadId: "thread" },
    });
    state.mode = "sound";
    app.changeSettings();
    expect(state.badge).toHaveBeenLastCalledWith(0);
    expect(notification.close).toHaveBeenCalled();
  },
);

it.each(["hasPendingApprovals"] as const)(
  "notifies once per %s request, not again as queued runs start behind it",
  async (flag) => {
    await using app = setup();
    app.start();
    const waiting = (turnId: string, pendingRequestId: string) =>
      shell({
        [flag]: true,
        pendingRequestId,
        latestTurn: { turnId, state: "running", completedAt: null },
      });
    state.shells.set("one", waiting("turn-1", "request-1"));
    state.shells.set("one", waiting("turn-2", "request-1"));
    state.shells.set("one", waiting("turn-2", "request-2"));
    const title = flag === "hasPendingApprovals" ? "Approval needed" : "Input needed";
    await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(2));
    expect(TestNotification.sent.map(({ title }) => title)).toEqual([title, title]);
  },
);

it.each([false])(
  "presents one completion when a monitor ends with a final wake (disconnected: %s)",
  async (disconnect) => {
    await using app = setup();
    using _timers = fakeTimers();
    state.mode = "notifications-and-sound";
    app.start();
    const watching = (
      turnId: string,
      turnState: string,
      completedAt: string | null,
      latestRunBackgroundWake: boolean,
      pendingBackgroundTasks: ReadonlyArray<{ taskId: string; kind: "monitor" }>,
    ) => ({
      status: "live",
      snapshot: Option.some({
        threads: [
          {
            ...toV2ThreadShell({
              ...thread,
              latestTurn: { turnId, state: turnState, completedAt },
            }),
            latestRunBackgroundWake,
            pendingBackgroundTasks,
          },
        ],
      }),
    });
    const monitor = [{ taskId: "watch", kind: "monitor" as const }];
    const titles = () => TestNotification.sent.map(({ title }) => title);
    state.shells.set(
      "one",
      watching("turn", "completed", "2026-09-13T07:00:01.000Z", false, monitor),
    );
    await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
    expect(titles()).toEqual(["Thread completed"]);

    state.shells.set("one", watching("wake", "running", null, true, monitor));
    state.shells.set(
      "one",
      watching("wake", "completed", "2026-09-13T07:00:09.000Z", true, monitor),
    );
    expect(titles()).toEqual(["Thread completed"]);

    // The adapter drains the roster before the final wake starts.
    state.shells.set("one", watching("wake", "completed", "2026-09-13T07:00:09.000Z", true, []));
    expect(titles()).toEqual(["Thread completed"]);
    if (disconnect) {
      state.shells.set("one", {
        ...watching("wake", "completed", "2026-09-13T07:00:09.000Z", true, []),
        status: "cached",
      });
      vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
      expect(titles()).toEqual(["Thread completed"]);
    }

    state.shells.set("one", watching("final", "running", null, false, []));
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    state.shells.set("one", watching("final", "completed", "2026-09-13T07:00:11.000Z", false, []));
    await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(2));
    expect(titles()).toEqual(["Thread completed", "Thread completed"]);
    expect(state.sound).toHaveBeenCalledTimes(2);
  },
);

it.each(["hasPendingApprovals", "hasPendingUserInput"] as const)(
  "notifies for offline completion and %s once across reconnects",
  async (flag) => {
    await using app = setup();
    const asking = { id: "asking", hasPendingApprovals: true };
    const offline = { id: "offline", [flag]: true };
    const done = {
      id: "done",
      latestTurn: {
        turnId: "done-turn",
        state: "completed",
        completedAt: "2026-09-13T07:00:00.000Z",
      },
    };
    state.shells.set("one", shell({ id: "working" }, { id: "asking" }, { id: "offline" }, done));
    app.start();
    state.shells.set("one", shell({ id: "working" }, asking, { id: "offline" }, done));
    state.shells.set("one", {
      ...shell({ id: "working" }, asking, { id: "offline" }, done),
      status: "cached",
    });

    const completed = {
      id: "working",
      latestTurn: { turnId: "turn", state: "completed", completedAt: "2026-09-13T07:05:00.000Z" },
    };
    state.shells.set("one", {
      ...shell(completed, asking, offline, done),
      status: "synchronizing",
    });
    state.shells.set("one", shell(completed, asking, offline, done));

    await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(3));
    expect(TestNotification.sent.map(({ title }) => title)).toEqual([
      "Approval needed",
      "Thread completed",
      flag === "hasPendingApprovals" ? "Approval needed" : "Input needed",
    ]);
    state.shells.set("one", { ...shell(completed, asking, offline, done), status: "cached" });
    state.shells.set("one", shell(completed, asking, offline, done));
    expect(TestNotification.sent.map(({ title }) => title)).toEqual([
      "Approval needed",
      "Thread completed",
      flag === "hasPendingApprovals" ? "Approval needed" : "Input needed",
    ]);
  },
);

it("closes a completion notification once the thread is read on another client", async () => {
  await using app = setup();
  app.start();
  const completedAt = "2026-09-13T07:05:00.000Z";
  const completed = (lastVisitedAt: string | null) => ({
    status: "live",
    snapshot: Option.some({
      threads: [
        {
          ...toV2ThreadShell({
            ...thread,
            latestTurn: { turnId: "turn", state: "completed", completedAt },
          }),
          lastVisitedAt: lastVisitedAt === null ? null : DateTime.makeUnsafe(lastVisitedAt),
        },
      ],
    }),
  });
  state.shells.set("one", completed(null));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  const notification = TestNotification.sent[0]!;
  expect(notification.title).toBe("Thread completed");
  expect(state.badge).toHaveBeenLastCalledWith(1);

  state.shells.set("one", completed("2026-09-13T07:06:00.000Z"));
  expect(notification.close).toHaveBeenCalled();
  expect(state.badge).toHaveBeenLastCalledWith(0);
});

// mocha-layer: ask
it("a finished run that ends on a question alerts with the question", async () => {
  await using app = setup();
  finished.ask = { question: "Can I push it to main?", count: 1 };
  state.onlyWhenNeeded = true;
  app.start();
  state.shells.set(
    "one",
    shell({
      latestTurn: { turnId: "turn", state: "completed", completedAt: "2026-09-13T07:00:00.000Z" },
    }),
  );
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(TestNotification.sent[0]).toMatchObject({
    title: "Can I push it to main?",
    options: { body: "Test thread" },
  });
  expect(state.sound).not.toHaveBeenCalledWith("completion", expect.anything());
});

it("stays quiet for finished turns but still alerts approvals when only notifying on need", async () => {
  await using app = setup();
  state.mode = "notifications-and-sound";
  state.onlyWhenNeeded = true;
  app.start();
  state.shells.set(
    "one",
    shell({
      latestTurn: { turnId: "turn", state: "completed", completedAt: "2026-09-13T07:05:00.000Z" },
    }),
  );
  state.shells.set("two", shell({ hasPendingApprovals: true }));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(TestNotification.sent[0]?.title).toBe("Approval needed");
  expect(state.sound).toHaveBeenCalledTimes(1);
  expect(state.sound).toHaveBeenCalledWith("input", expect.any(Function));
});

it("clears the macOS badge on focus without withdrawing the clickable banner", async () => {
  await using app = setup();
  const onNotificationBadgeClear = vi.fn<(_listener: () => void) => () => void>(() => () => {});
  using _bridge = stubGlobal("desktopBridge", {
    getClientPlatform: () => "darwin",
    onNotificationBadgeClear,
    revealWindow: async () => {},
  });
  app.start();
  state.shells.set("one", shell({ hasPendingApprovals: true }));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  const first = TestNotification.sent[0]!;
  onNotificationBadgeClear.mock.calls[0]![0]();
  window.dispatchEvent(new Event("focus"));
  expect(state.badge).toHaveBeenLastCalledWith(0);
  expect(first.close).not.toHaveBeenCalled();

  state.shells.set("two", shell({ hasPendingApprovals: true }));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(2));
  expect(state.badge).toHaveBeenLastCalledWith(1);
  window.dispatchEvent(new Event("focus"));
  expect(first.close).not.toHaveBeenCalled();
  first.dispatchEvent(new Event("click"));
  expect(first.close).toHaveBeenCalledOnce();
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: EnvironmentId.make("one"), threadId: "thread" },
  });
  const second = TestNotification.sent[1]!;
  expect(second.close).not.toHaveBeenCalled();
  state.shells.set("two", shell({ hasPendingApprovals: true, pendingRequestId: "request-2" }));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(3));
  const replacement = TestNotification.sent[2]!;
  expect(replacement.tag).not.toBe(second.tag);
  second.dispatchEvent(new Event("close"));
  expect(state.badge).toHaveBeenLastCalledWith(1);
  window.dispatchEvent(new Event("focus"));
  app.openThread("two", "thread");
  expect(replacement.close).toHaveBeenCalledOnce();
});

it("gives each Windows notification for a thread its own tag and closes the previous one", async () => {
  await using app = setup();
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  app.start();
  const waiting = (pendingRequestId: string) =>
    shell({ hasPendingApprovals: true, pendingRequestId });
  state.shells.set("one", waiting("request-1"));
  state.shells.set("one", waiting("request-2"));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(2));
  const [first, second] = TestNotification.sent;
  expect(second!.tag).not.toBe(first!.tag);
  expect(first!.close).toHaveBeenCalled();
  expect(state.badge).toHaveBeenLastCalledWith(1);
  second!.dispatchEvent(new Event("click"));
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: EnvironmentId.make("one"), threadId: "thread" },
  });
});

it("follows this tab's project filter without replaying suppressed alerts", async () => {
  await using app = setup();
  app.start();
  const completed = (turnId: string, completedAt: string) =>
    shell({ latestTurn: { turnId, state: "completed", completedAt } });
  const titles = () => TestNotification.sent.map(({ title }) => title);

  useUiStateStore.setState({ sidebarProjectScopeKeys: ["one:/repo/other"] });
  state.shells.set("one", completed("turn", "2026-09-13T07:00:01.000Z"));
  expect(titles()).toEqual([]);
  expect(state.sound).not.toHaveBeenCalled();

  useUiStateStore.setState({ sidebarProjectScopeKeys: [] });
  expect(titles()).toEqual([]);

  state.shells.set(
    "one",
    shell({ latestTurn: { turnId: "next", state: "running", completedAt: null } }),
  );
  state.shells.set("one", completed("next", "2026-09-13T07:00:05.000Z"));
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(titles()).toEqual(["Thread completed"]);

  useUiStateStore.setState({ sidebarProjectScopeKeys: ["one:/repo/other"] });
  expect(TestNotification.sent[0]!.close).toHaveBeenCalled();
  expect(state.badge).toHaveBeenLastCalledWith(0);
});

it("notifies like the sidebar when the filtered project has not loaded", async () => {
  await using app = setup();
  useUiStateStore.setState({ sidebarProjectScopeKeys: ["offline:/repo/elsewhere"] });
  app.start();
  state.shells.set(
    "one",
    shell({
      latestTurn: { turnId: "turn", state: "completed", completedAt: "2026-09-13T07:00:01.000Z" },
    }),
  );
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(TestNotification.sent.map(({ title }) => title)).toEqual(["Thread completed"]);
});

// mocha-layer: mute
/** A notice waits for its messages to load, so let that load finish. */
const flushNotices = async () => {
  await getMessages();
  await Promise.resolve();
};

// mocha-layer: mute
const muteRef = { environmentId: EnvironmentId.make("one"), threadId: ThreadId.make("thread") };
interface MuteThreadInput {
  readonly title?: string;
  readonly runId?: string;
  readonly completedAt?: string | null;
  readonly approval?: string | null;
  readonly backgroundWake?: boolean;
}
const live = (input: MuteThreadInput = {}) => {
  const completedAt = input.completedAt ?? null;
  return {
    status: "live",
    snapshot: Option.some({
      threads: [
        {
          ...toV2ThreadShell({
            ...thread,
            title: input.title ?? thread.title,
            hasPendingApprovals: Boolean(input.approval),
            pendingRequestId: input.approval ?? thread.pendingRequestId,
            latestTurn: {
              turnId: input.runId ?? "run",
              state: completedAt ? "completed" : "running",
              completedAt,
            },
          }),
          latestRunBackgroundWake: input.backgroundWake ?? false,
          pendingBackgroundTasks: [],
        },
      ],
    }),
  };
};
const cached = (input: MuteThreadInput = {}) => ({ ...live(input), status: "cached" });
const running = (runId: string, extra: MuteThreadInput = {}) => live({ runId, ...extra });
const completed = (runId: string, second: number, extra: MuteThreadInput = {}) =>
  live({
    runId,
    completedAt: `2026-09-13T07:00:${String(second).padStart(2, "0")}.000Z`,
    ...extra,
  });
const muteTitles = () => TestNotification.sent.map(({ title }) => title);
function muteSetup(look: "mocha" | "t3" = "t3") {
  const app = setup();
  state.mode = "notifications-and-sound";
  clearAllThreadMutes();
  setMochaLook(look);
  return {
    ...app,
    set: (value: unknown) => state.shells.set("one", value),
    [Symbol.asyncDispose]: async () => {
      state.poppedOut = false;
      state.popoutFocused = false;
      clearAllThreadMutes();
      setMochaLook("mocha");
      dropMochaInterrupts(new Set(readMochaInterrupts().queue.map((item) => item.key)));
      await app[Symbol.asyncDispose]();
    },
  };
}

describe("mocha-layer notify: Mocha look tiers", () => {
  it("an approval queues a Mocha toast; a finished run raises no toast", async () => {
    await using app = muteSetup("mocha");
    state.inApp = true;
    focused = true;
    app.start();
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    expect(readMochaInterrupts().queue.map((item) => item.ref)).toEqual([muteRef]);
    app.set(completed("run", 5));
    await flushNotices();
    expect(readMochaInterrupts().queue).toHaveLength(1);
    expect(state.toast).not.toHaveBeenCalled();
    expect(state.sound).toHaveBeenCalledTimes(2);
  });
});

// mocha-layer: focus
describe("mocha-layer focus: asks break through", () => {
  it("alerts an approval outside the narrowed scope while a tunnel is on; its mute drops completions", async () => {
    await using app = muteSetup();
    useUiStateStore.setState({ sidebarProjectScopeKeys: ["one:/repo/other"] });
    focusTunnel.on = true;
    try {
      app.start();
      setThreadMute(muteRef, "until-needs-me");
      app.set(completed("run", 5));
      await flushNotices();
      expect(muteTitles()).toEqual([]);
      app.set(running("next", { approval: "request-1" }));
      await flushNotices();
      expect(muteTitles()).toEqual(["Approval needed"]);
    } finally {
      focusTunnel.on = false;
      useUiStateStore.setState({ sidebarProjectScopeKeys: [] });
    }
  });
});

describe("mocha-layer mute: levels", () => {
  it("sound: keeps every notification and drops only the cue", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "sound");
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    app.set(completed("run", 5));
    await flushNotices();
    expect(muteTitles()).toEqual(["Approval needed", "Thread completed"]);
    expect(state.badge).toHaveBeenLastCalledWith(1);
    expect(state.sound).not.toHaveBeenCalled();
    expect(readThreadMute(muteRef)).toBe("sound");
  });

  it("until-needs-me: drops completions, still alerts with sound when it needs you", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "until-needs-me");
    app.set(completed("run", 5));
    await flushNotices();
    expect(muteTitles()).toEqual([]);
    app.set(running("next", { approval: "request-1" }));
    await flushNotices();
    expect(muteTitles()).toEqual(["Approval needed"]);
    expect(state.sound).toHaveBeenCalledWith("input", expect.any(Function));
    finished.ask = { question: "Can I push it to main?", count: 1 };
    app.set(completed("next", 20));
    await flushNotices();
    expect(muteTitles()).toEqual(["Approval needed", "Can I push it to main?"]);
    expect(readThreadMute(muteRef)).toBe("until-needs-me");
  });

  it("until-needs-me: a completion skipped while muted is not replayed after unmute", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "until-needs-me");
    app.set(completed("run", 5));
    await flushNotices();
    setThreadMute(muteRef, "sound");
    app.set(completed("run", 5, { title: "Renamed" }));
    await flushNotices();
    expect(muteTitles()).toEqual([]);
  });

  it("until-done: muting a settled thread waits for the next run to settle", async () => {
    await using app = muteSetup();
    app.start();
    app.set(completed("run", 5));
    await flushNotices();
    expect(muteTitles()).toEqual(["Thread completed"]);
    setThreadMute(muteRef, "until-done");
    app.set(completed("run", 5, { title: "Renamed" }));
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");

    app.set(running("next", { approval: "request-1" }));
    await flushNotices();
    expect(muteTitles()).toEqual(["Thread completed", "Approval needed"]);
    expect(readThreadMute(muteRef)).toBe("until-done");

    app.set(completed("next", 20));
    await flushNotices();
    expect(muteTitles()).toEqual(["Thread completed", "Approval needed"]);
    expect(readThreadMute(muteRef)).toBeNull();

    app.set(running("after"));
    await flushNotices();
    app.set(completed("after", 30));
    await flushNotices();
    expect(muteTitles()).toEqual(["Thread completed", "Approval needed", "Thread completed"]);
  });

  it("all: drops completions and requests, and unmuting does not replay them", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "all");
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    app.set(completed("run", 5));
    await flushNotices();
    expect(muteTitles()).toEqual([]);
    expect(state.sound).not.toHaveBeenCalled();
    setThreadMute(muteRef, "sound");
    app.set(completed("run", 5, { title: "Renamed" }));
    await flushNotices();
    expect(muteTitles()).toEqual([]);
  });

  it("all: closes the thread's open OS notification and clears its badge", async () => {
    await using app = muteSetup();
    app.start();
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    const [notification] = TestNotification.sent;
    expect(state.badge).toHaveBeenLastCalledWith(1);
    setThreadMute(muteRef, "until-done");
    expect(notification!.close).not.toHaveBeenCalled();
    setThreadMute(muteRef, "all");
    expect(notification!.close).toHaveBeenCalled();
    expect(state.badge).toHaveBeenLastCalledWith(0);
  });

  it("all: closes the thread's open in-app toasts", async () => {
    await using app = muteSetup();
    state.inApp = true;
    focused = true;
    state.toast.mockReturnValueOnce("toast-1");
    app.start();
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    expect(state.toast).toHaveBeenCalledTimes(1);
    setThreadMute(muteRef, "all");
    expect(state.closeToast).toHaveBeenCalledWith("toast-1");
  });
});

describe("mocha-layer mute: background wake grace", () => {
  it("until-done: a progress wake followed by another wake keeps the mute", async () => {
    await using app = muteSetup();
    using _timers = fakeTimers();
    app.start();
    setThreadMute(muteRef, "until-done");
    app.set(completed("wake", 5, { backgroundWake: true }));
    await flushNotices();
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS - 1);
    await flushNotices();
    app.set(running("wake-2", { backgroundWake: true }));
    await flushNotices();
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");
    expect(muteTitles()).toEqual([]);

    app.set(completed("wake-2", 15, { backgroundWake: true }));
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    await flushNotices();
    expect(readThreadMute(muteRef)).toBeNull();
    expect(muteTitles()).toEqual([]);
    expect(state.sound).not.toHaveBeenCalled();
  });

  it.each(["until-needs-me", "all"] as const)(
    "%s set during the grace suppresses the released completion",
    async (level) => {
      await using app = muteSetup();
      using _timers = fakeTimers();
      app.start();
      app.set(completed("wake", 5, { backgroundWake: true }));
      await flushNotices();
      setThreadMute(muteRef, level);
      vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
      await flushNotices();
      expect(muteTitles()).toEqual([]);
      expect(state.sound).not.toHaveBeenCalled();
      expect(readThreadMute(muteRef)).toBe(level);
    },
  );

  it("sound set during the grace keeps the released completion silent", async () => {
    await using app = muteSetup();
    using _timers = fakeTimers();
    app.start();
    app.set(completed("wake", 5, { backgroundWake: true }));
    await flushNotices();
    setThreadMute(muteRef, "sound");
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    await flushNotices();
    expect(muteTitles()).toEqual(["Thread completed"]);
    expect(state.sound).not.toHaveBeenCalled();
  });
});

describe("mocha-layer mute: reconnect", () => {
  it("until-done: a reconnect with the same settled run keeps the mute", async () => {
    await using app = muteSetup();
    app.start();
    app.set(completed("run", 5));
    await flushNotices();
    setThreadMute(muteRef, "until-done");
    app.set(cached({ runId: "run", completedAt: "2026-09-13T07:00:05.000Z" }));
    await flushNotices();
    app.set(completed("run", 5));
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");
    expect(muteTitles()).toEqual(["Thread completed"]);
  });

  it("until-done: a run that settled while offline ends the mute without notifying", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "until-done");
    app.set(cached({ runId: "run" }));
    await flushNotices();
    app.set({ ...completed("run", 9), status: "synchronizing" });
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");
    app.set(completed("run", 9));
    await flushNotices();
    expect(readThreadMute(muteRef)).toBeNull();
    expect(muteTitles()).toEqual([]);
  });

  it("until-done: a wake grace paused by a disconnect still ends the mute after reconnect", async () => {
    await using app = muteSetup();
    using _timers = fakeTimers();
    app.start();
    setThreadMute(muteRef, "until-done");
    app.set(completed("wake", 5, { backgroundWake: true }));
    await flushNotices();
    app.set(cached({ runId: "wake", completedAt: "2026-09-13T07:00:05.000Z" }));
    await flushNotices();
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    await flushNotices();
    expect(readThreadMute(muteRef)).toBe("until-done");
    app.set(completed("wake", 5, { backgroundWake: true }));
    await flushNotices();
    vi.advanceTimersByTime(RELEASED_COMPLETION_GRACE_MS);
    await flushNotices();
    expect(readThreadMute(muteRef)).toBeNull();
    expect(muteTitles()).toEqual([]);
  });

  it("all: a reconnect does not replay the request muted before it", async () => {
    await using app = muteSetup();
    app.start();
    setThreadMute(muteRef, "all");
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    app.set(cached({ runId: "run", approval: "request-1" }));
    await flushNotices();
    setThreadMute(muteRef, "sound");
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    expect(muteTitles()).toEqual([]);
  });
});

describe("mocha-layer mute: popped-out thread windows", () => {
  it("sound: a focused pop-out stays silent", async () => {
    await using app = muteSetup();
    app.start();
    state.poppedOut = true;
    state.popoutFocused = true;
    app.set(completed("run", 5));
    await flushNotices();
    expect(state.sound).toHaveBeenCalledTimes(1);
    setThreadMute(muteRef, "sound");
    app.set(running("next"));
    await flushNotices();
    app.set(completed("next", 10));
    await flushNotices();
    expect(state.sound).toHaveBeenCalledTimes(1);
    expect(muteTitles()).toEqual([]);
  });

  it("until-done: the run settling in a focused pop-out ends the mute", async () => {
    await using app = muteSetup();
    app.start();
    state.poppedOut = true;
    state.popoutFocused = true;
    setThreadMute(muteRef, "until-done");
    app.set(completed("run", 5));
    await flushNotices();
    expect(readThreadMute(muteRef)).toBeNull();
    expect(state.sound).not.toHaveBeenCalled();
  });

  it("all: a popped-out thread raises no toast in the main window", async () => {
    await using app = muteSetup();
    state.inApp = true;
    focused = true;
    app.start();
    state.poppedOut = true;
    setThreadMute(muteRef, "all");
    app.set(running("run", { approval: "request-1" }));
    await flushNotices();
    expect(state.toast).not.toHaveBeenCalled();
    setThreadMute(muteRef, "sound");
    app.set(running("run", { approval: "request-2" }));
    await flushNotices();
    expect(state.toast).toHaveBeenCalledTimes(1);
    expect(state.sound).not.toHaveBeenCalled();
  });
});

const sideChat = (latestTurn: (typeof thread)["latestTurn"], hasPendingApprovals = false) => ({
  status: "live",
  snapshot: Option.some({
    threads: [
      toV2ThreadShell({ ...thread, id: "parent" }),
      {
        ...toV2ThreadShell({
          ...thread,
          id: "side-chat",
          title: "Side question",
          latestTurn,
          hasPendingApprovals,
        }),
        lineage: {
          rootThreadId: "parent",
          parentThreadId: "parent",
          relationshipToParent: "fork",
          sideChat: true,
        },
      },
    ],
  }),
});

it("notifies when a side chat finishes", async () => {
  await using app = setup();
  state.shells.set("one", sideChat(thread.latestTurn));
  app.start();
  // Its requests notify through the parent, so only the result is its own.
  state.shells.set("one", sideChat(thread.latestTurn, true));
  state.shells.set(
    "one",
    sideChat({ turnId: "turn", state: "completed", completedAt: "2026-09-13T07:00:01.000Z" }),
  );
  await vi.waitFor(() => expect(TestNotification.sent).toHaveLength(1));
  expect(TestNotification.sent[0]?.title).toBe("Thread completed");
  expect(TestNotification.sent[0]?.options.body).toBe("Side question");
  TestNotification.sent[0]!.dispatchEvent(new Event("click"));
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: EnvironmentId.make("one"), threadId: "parent" },
  });
});

it.each(["macOS notification", "toast"])(
  "closes a side chat's %s when its parent opens with it in the panel",
  async (surface) => {
    await using app = setup();
    using _bridge = stubGlobal("desktopBridge", {
      getClientPlatform: () => "darwin",
      onNotificationBadgeClear: () => () => {},
      revealWindow: async () => {},
    });
    const parentRef = {
      environmentId: EnvironmentId.make("one"),
      threadId: ThreadId.make("parent"),
    };
    useRightPanelStore.getState().openThread(parentRef, ThreadId.make("side-chat"));
    await using cleanup = new AsyncDisposableStack();
    cleanup.defer(() => useRightPanelStore.getState().removeThread(parentRef));
    // The Mocha look raises no toast for a finished run.
    setMochaLook("t3");
    cleanup.defer(() => setMochaLook("mocha"));
    state.inApp = true;
    focused = surface === "toast";
    state.toast.mockReturnValue("side-chat-toast");
    state.shells.set("one", sideChat(thread.latestTurn));
    app.start();
    app.openThread("one", "elsewhere");
    state.shells.set(
      "one",
      sideChat({ turnId: "turn", state: "completed", completedAt: "2026-09-13T07:00:01.000Z" }),
    );
    const sent = () => (surface === "toast" ? state.toast.mock.calls : TestNotification.sent);
    await vi.waitFor(() => expect(sent()).toHaveLength(1));

    focused = true;
    window.dispatchEvent(new Event("focus"));
    app.openThread("one", "parent");
    if (surface === "toast") expect(state.closeToast).toHaveBeenCalledWith("side-chat-toast");
    else expect(TestNotification.sent[0]!.close).toHaveBeenCalledOnce();
  },
);
