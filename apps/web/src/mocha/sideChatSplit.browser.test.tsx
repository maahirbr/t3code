import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../index.css";
import { act, render } from "../../test/render";
import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag,
} from "../components/chat/threadContextDrag";
import { useRightPanelStore } from "../rightPanelStore";
import { MochaSideChatDropZone } from "./MochaSideChatDropZone";
import { applyMochaThreadMenuAction, showWithMochaThreadMenu } from "./threadRemind";

const thread = (id: string, environment = "env-a"): ScopedThreadRef => ({
  environmentId: environment as EnvironmentId,
  threadId: id as ThreadId,
});
const open = thread("open");
const other = thread("other");
const LEFT = { x: 100, y: 100 };
const RIGHT = { x: 450, y: 100 };
const COMPOSER = { x: 450, y: 370 };

const resetPanels = () => useRightPanelStore.setState(useRightPanelStore.getInitialState());
const openPanel = () => useRightPanelStore.getState().byThreadKey[scopedThreadKey(open)];

async function renderChat() {
  resetPanels();
  await page.viewport(600, 400);
  const screen = await render(
    <div className="fixed top-0 left-0 h-[400px] w-[600px]">
      <MochaSideChatDropZone panelRef={open} bottom={60} />
    </div>,
  );
  const drag = (threads: ReadonlyArray<ScopedThreadRef>, point = RIGHT) =>
    act(() => moveThreadContextDrag(point, { title: "Other", count: threads.length, threads }));
  return { screen, drag, zone: screen.getByTestId("mocha-side-chat-drop-zone") };
}

describe("dragging a thread onto the chat", () => {
  it("opens it beside the open thread, only from the right half above the composer", async () => {
    const { screen, drag, zone } = await renderChat();
    await using _screen = screen;

    // The first move mounts the zone, the next one can be over it.
    await drag([other]);
    await drag([other]);
    await expect.element(zone).toHaveAttribute("data-thread-context-over", "true");
    await drag([other], LEFT);
    await expect.element(zone).not.toHaveAttribute("data-thread-context-over");

    expect(dropThreadContext(LEFT, [other])).toBe(false);
    expect(dropThreadContext(COMPOSER, [other])).toBe(false);
    expect(openPanel()).toBeUndefined();

    // A panel left maximized would hide the chat it opens beside.
    useRightPanelStore.getState().setMaximized(open, true);
    expect(dropThreadContext(RIGHT, [other])).toBe(true);
    await act(() => endThreadContextDrag());
    expect(openPanel()).toMatchObject({ isOpen: true, activeSurfaceId: "thread:other" });
    expect(openPanel()?.maximized).toBeUndefined();
    await expect.element(zone).not.toBeInTheDocument();
  });

  it.each([
    ["the open thread itself", [open]],
    ["a thread of another environment", [thread("other", "env-b")]],
    ["several threads", [other, thread("third")]],
  ])("offers nothing for %s", async (_name, threads) => {
    const { screen, drag, zone } = await renderChat();
    await using _screen = screen;
    await drag(threads);
    await expect.element(zone).not.toBeInTheDocument();
    await act(() => endThreadContextDrag());
  });
});

describe("Open side by side in the thread menu", () => {
  it("is offered next to another open thread and opens the tab", async () => {
    resetPanels();
    const show = vi.fn(async (_items: ReadonlyArray<{ id: string }>) => null);
    const offered = async (openRef: ScopedThreadRef | null) => {
      show.mockClear();
      await showWithMochaThreadMenu(show as never, other, openRef)([{ id: "pin", label: "Pin" }]);
      return show.mock.calls[0]![0].some((item) => item.id === "side-by-side");
    };
    expect(await offered(open)).toBe(true);
    expect(await offered(other)).toBe(false);
    expect(await offered(null)).toBe(false);

    applyMochaThreadMenuAction(other, "side-by-side", open);
    expect(openPanel()).toMatchObject({ isOpen: true, activeSurfaceId: "thread:other" });
  });
});
