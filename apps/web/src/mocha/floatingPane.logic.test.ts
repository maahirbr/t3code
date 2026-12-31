import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  type FloatingPane,
  type FloatingTab,
  floatingTabKey,
  floatTab,
  keepFloatingTabs,
  MAX_FLOATING_PANES,
  parseFloatingPanes,
  saveFloatingPanes,
} from "./floatingPane.logic";

const viewport = { width: 1200, height: 800 };
const tab = (thread: string, surfaceId = "diff"): FloatingTab => ({
  hostRef: { environmentId: EnvironmentId.make("mac"), threadId: ThreadId.make(thread) },
  surfaceId,
});
const float = (panes: ReadonlyArray<FloatingPane>, next: FloatingTab) =>
  floatTab(panes, next, { newId: `pane-${panes.length + 1}`, viewport });
const shape = (panes: ReadonlyArray<FloatingPane>) =>
  panes.map((pane) => [pane.id, pane.tabs.map((entry) => entry.hostRef.threadId)]);

describe("floating windows", () => {
  it("opens at most three windows, then adds to the front one that is not minimized", () => {
    let panes: ReadonlyArray<FloatingPane> = [];
    for (const thread of ["a", "b", "c"]) panes = float(panes, tab(thread));
    expect(panes).toHaveLength(MAX_FLOATING_PANES);
    panes = panes.map((pane) => (pane.id === "pane-3" ? { ...pane, minimized: true } : pane));
    expect(shape(float(panes, tab("d")))).toEqual([
      ["pane-1", ["a"]],
      ["pane-3", ["c"]],
      ["pane-2", ["b", "d"]],
    ]);
  });

  it("raises the window of a tab that already floats instead of floating it twice", () => {
    const panes = float(float([], tab("a")), tab("b"));
    expect(shape(float(panes, tab("a")))).toEqual([
      ["pane-2", ["b"]],
      ["pane-1", ["a"]],
    ]);
  });

  it("selects the next tab when the selected one goes, and closes an empty window", () => {
    const pane: FloatingPane = {
      ...float([], tab("a"))[0]!,
      tabs: [tab("a"), tab("b"), tab("c")],
      activeTab: floatingTabKey(tab("b")),
    };
    const without = (panes: ReadonlyArray<FloatingPane>, thread: string) =>
      keepFloatingTabs(panes, (entry) => entry.hostRef.threadId !== thread);
    const left = without([pane], "b");
    expect(left[0]?.activeTab).toBe(floatingTabKey(tab("c")));
    expect(without(without(left, "a"), "c")).toEqual([]);
  });

  it("restores saved windows in order and drops what a damaged save got wrong", () => {
    const panes = float(float(float([], tab("a")), tab("b")), tab("c"));
    const saved = saveFloatingPanes(float(panes, tab("a")));
    const [first] = panes;
    expect(
      shape(
        parseFloatingPanes({
          ...saved,
          panes: {
            "no-tabs": { ...first, id: "no-tabs", tabs: "junk" },
            "no-width": { ...first, id: "no-width", width: null },
            ...saved.panes,
          },
        }),
      ),
    ).toEqual([
      ["pane-2", ["b"]],
      ["pane-3", ["c"]],
      ["pane-1", ["a"]],
    ]);
    expect(parseFloatingPanes({ panes: "junk" })).toEqual([]);
  });
});
