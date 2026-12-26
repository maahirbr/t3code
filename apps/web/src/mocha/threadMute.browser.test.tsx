import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { getMessages } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../test/render";
import { closeFocusMutes, openFocusTunnel } from "./mochaFocus.logic";
import { MutedThreadGlyph } from "./MutedThreadGlyph";
import {
  clearAllThreadMutes,
  clearThreadMute,
  readMutedThreadCount,
  readThreadMute,
  readThreadMutes,
  replaceThreadMutes,
  setThreadMute,
  subscribeThreadMutes,
  THREAD_MUTES_STORAGE_KEY,
} from "./threadMute";
import {
  applyThreadMuteMenuAction,
  isThreadMuteMenuId,
  withThreadMuteMenu,
} from "./threadMuteMenu";
import { showWithMochaThreadMenu } from "./threadRemind";

const ref = (environmentId: string, threadId: string) => ({
  environmentId: EnvironmentId.make(environmentId),
  threadId: ThreadId.make(threadId),
});
const local = ref("local", "thread");
const remote = ref("remote", "thread");

/** Leaves the shared localStorage store empty for the next test, pass or fail. */
function cleanMutes(): Disposable {
  clearAllThreadMutes();
  return { [Symbol.dispose]: clearAllThreadMutes };
}

describe("threadMute store", () => {
  it("keys mutes by environment and thread so environments never collide", () => {
    using _mutes = cleanMutes();
    setThreadMute(local, "all");
    setThreadMute(remote, "sound");
    expect(readThreadMute(local)).toBe("all");
    expect(readThreadMute(remote)).toBe("sound");
    const saved = JSON.parse(window.localStorage.getItem(THREAD_MUTES_STORAGE_KEY)!);
    expect(Object.keys(saved).toSorted()).toEqual(["local:thread", "remote:thread"]);
    expect(saved["local:thread"]).toMatchObject({ level: "all" });
  });

  it("clears one thread, then all, and removes the storage key when empty", () => {
    using _mutes = cleanMutes();
    setThreadMute(local, "until-done");
    setThreadMute(remote, "until-needs-me");
    expect(readMutedThreadCount()).toBe(2);
    clearThreadMute(local);
    expect(readThreadMute(local)).toBeNull();
    expect(readMutedThreadCount()).toBe(1);
    clearAllThreadMutes();
    expect(readMutedThreadCount()).toBe(0);
    expect(window.localStorage.getItem(THREAD_MUTES_STORAGE_KEY)).toBeNull();
  });

  it("notifies subscribers only on real changes; a re-mute restamps, so it counts", () => {
    using _mutes = cleanMutes();
    const listener = vi.fn();
    const unsubscribe = subscribeThreadMutes(listener);
    setThreadMute(local, "sound");
    setThreadMute(local, "sound");
    clearThreadMute(remote);
    expect(listener).toHaveBeenCalledTimes(2);
    clearThreadMute(local);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    setThreadMute(local, "all");
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("keeps a hand re-mute at Focus's own level when Focus turns off", () => {
    using _mutes = cleanMutes();
    const stamp = "2026-12-18T01:00:00.000Z";
    const opened = openFocusTunnel({
      group: { projectKey: "repo:other", memberRefs: ["local:other"] },
      threads: [{ key: "local:thread", projectRef: "local:p", lastVisitedAt: 0, createdAt: 0 }],
      mutes: readThreadMutes(),
      scopeKeys: [],
      stamp,
    });
    replaceThreadMutes(opened.mutes);
    expect(readThreadMute(local)).toBe("until-needs-me");
    setThreadMute(local, "until-needs-me");
    replaceThreadMutes(closeFocusMutes(readThreadMutes(), opened.tunnel));
    expect(readThreadMute(local)).toBe("until-needs-me");
  });

  it("follows a change another tab writes, and ignores malformed entries", () => {
    using _mutes = cleanMutes();
    const listener = vi.fn();
    const unsubscribe = subscribeThreadMutes(listener);
    window.localStorage.setItem(
      THREAD_MUTES_STORAGE_KEY,
      JSON.stringify({
        "local:thread": { level: "all", setAt: "" },
        "remote:thread": { level: "loud" },
      }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: THREAD_MUTES_STORAGE_KEY }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(readThreadMute(local)).toBe("all");
    expect(readThreadMute(remote)).toBeNull();
    unsubscribe();
  });
});

describe("thread mute menu", () => {
  const items: ReadonlyArray<ContextMenuItem<"pin" | "snooze" | "rename">> = [
    { id: "pin", label: "Pin" },
    { id: "snooze", label: "Snooze" },
    { id: "rename", label: "Rename" },
  ];

  it("adds Mute right after Snooze with the four levels and no Unmute while unmuted", async () => {
    using _mutes = cleanMutes();
    const menu = withThreadMuteMenu(items, local, await getMessages());
    expect(menu.map((item) => item.id)).toEqual(["pin", "snooze", "mute", "rename"]);
    expect(menu[2]!.children!.map((item) => item.id)).toEqual([
      "mute:sound",
      "mute:until-needs-me",
      "mute:until-done",
      "mute:all",
    ]);
    expect(menu[2]!.children!.some((item) => item.checked)).toBe(false);
  });

  it("checks the active level and offers Unmute", async () => {
    using _mutes = cleanMutes();
    setThreadMute(local, "until-needs-me");
    const children = withThreadMuteMenu(items, local, await getMessages())[2]!.children!;
    expect(children.filter((item) => item.checked).map((item) => item.id)).toEqual([
      "mute:until-needs-me",
    ]);
    expect(children.at(-1)).toMatchObject({ id: "unmute", separatorBefore: true });
  });

  it("appends Mute when the menu has no Snooze", async () => {
    using _mutes = cleanMutes();
    const menu = withThreadMuteMenu(
      [{ id: "rename", label: "Rename" }],
      local,
      await getMessages(),
    );
    expect(menu.map((item) => item.id)).toEqual(["rename", "mute"]);
  });

  it("applies the picked level and unmutes", () => {
    using _mutes = cleanMutes();
    expect(isThreadMuteMenuId("mute:all")).toBe(true);
    expect(isThreadMuteMenuId("snooze:1h")).toBe(false);
    applyThreadMuteMenuAction(local, "mute:until-done");
    expect(readThreadMute(local)).toBe("until-done");
    applyThreadMuteMenuAction(local, "unmute");
    expect(readThreadMute(local)).toBeNull();
  });

  it("hands the wrapped items, position and source to the real show", async () => {
    using _mutes = cleanMutes();
    const show = vi.fn(async () => "mute:sound" as never);
    const picked = await showWithMochaThreadMenu(show, local, null)(
      items,
      { x: 1, y: 2 },
      "keyboard",
      {
        minWidth: 176,
      },
    );
    expect(picked).toBe("mute:sound");
    expect(show).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: "mute" })]),
      { x: 1, y: 2 },
      "keyboard",
      { minWidth: 176 },
    );
  });
});

describe("MutedThreadGlyph", () => {
  it("shows only while muted and names the level", async () => {
    using _mutes = cleanMutes();
    await using screen = await render(<MutedThreadGlyph threadRef={local} />);
    expect(screen.container.querySelector("[data-testid=mocha-muted-thread-glyph]")).toBeNull();
    await act(() => setThreadMute(local, "until-needs-me"));
    await expect
      .element(screen.getByRole("img", { name: "Muted: alerts only when it needs you" }))
      .toBeVisible();
    await act(() => setThreadMute(remote, "all"));
    await expect
      .element(screen.getByRole("img"))
      .toHaveAttribute("data-mute-level", "until-needs-me");
    await act(() => clearThreadMute(local));
    expect(screen.container.querySelector("[data-testid=mocha-muted-thread-glyph]")).toBeNull();
  });
});
