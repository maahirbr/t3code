import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { RightPanelSheet } from "../components/RightPanelSheet";
import { announcePaneMoved } from "../mocha/floatingPaneGesture";
import { BrowserSurfaceSlot } from "./BrowserSurfaceSlot";
import { browserSurfaceElementId, useBrowserSurfaceStore } from "./browserSurfaceStore";

it("presents a webview in the right panel sheet above the sheet, and its overlays above the webview", async () => {
  const onFind = vi.fn();
  const onClose = vi.fn();
  await using _screen = await render(
    <RightPanelSheet open animationDurationMs={0} onClose={onClose}>
      <BrowserSurfaceSlot tabId="sheet-tab" visible className="h-40 w-40">
        <button type="button" className="pointer-events-auto" onClick={onFind}>
          Find in page
        </button>
      </BrowserSurfaceSlot>
    </RightPanelSheet>,
  );
  const sheet = document.querySelector('[data-slot="sheet-viewport"]');
  const sheetZIndex = Number(getComputedStyle(sheet!).zIndex);
  const webviewZIndex = useBrowserSurfaceStore.getState().byTabId["sheet-tab"]?.zIndex ?? 0;

  expect(sheetZIndex).toBe(46);
  expect(webviewZIndex).toBeGreaterThan(sheetZIndex);
  // The sheet aria-hides the webview's fixed layer, so the slot must own it for screen readers.
  expect(sheet!.querySelector("[data-browser-surface-slot]")?.getAttribute("aria-owns")).toBe(
    browserSurfaceElementId("sheet-tab"),
  );

  const find = page.getByRole("button", { name: "Find in page" });
  await expect.element(find).toBeVisible();
  const layer = find.element().closest<HTMLElement>("[data-browser-surface-overlay]");
  expect(Number(layer && getComputedStyle(layer).zIndex)).toBeGreaterThan(webviewZIndex);

  await find.click();
  expect(onFind).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
});

it("keeps a webview over its floating window while the window is dragged and restacked", async () => {
  await using _screen = await render(
    <section
      data-floating-pane="pane"
      className="fixed top-10 left-10 h-60 w-60 rounded-lg"
      style={{ zIndex: 43 }}
    >
      <BrowserSurfaceSlot tabId="pane-tab" visible className="h-40 w-40">
        <button type="button">Find in page</button>
      </BrowserSurfaceSlot>
    </section>,
  );
  const presented = () => useBrowserSurfaceStore.getState().byTabId["pane-tab"];
  const pane = document.querySelector<HTMLElement>("[data-floating-pane]")!;
  const { x, y } = presented()!.rect!;
  expect(presented()?.zIndex).toBe(44);

  pane.style.transform = "translate3d(30px, 20px, 0)";
  pane.style.zIndex = "45";
  announcePaneMoved(pane);
  expect(presented()?.rect).toMatchObject({ x: x + 30, y: y + 20 });
  expect(presented()?.zIndex).toBe(46);

  // The overlay cannot stay in the window, which the webview covers.
  const overlay = page
    .getByRole("button", { name: "Find in page" })
    .element()
    .closest<HTMLElement>("[data-browser-surface-overlay]");
  await expect.poll(() => overlay && getComputedStyle(overlay).zIndex).toBe("46");
  expect(overlay?.getBoundingClientRect().x).toBe(x + 30);
});
