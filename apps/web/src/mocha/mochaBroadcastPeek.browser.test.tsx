import "./mochaSim.css";

import { describe, expect, it } from "vite-plus/test";

import { act, render } from "../../test/render";
import { setMochaBroadcast } from "./mochaBroadcast";
import { initMochaBroadcastPeek } from "./mochaBroadcastPeek";
import { MochaBroadcastText } from "./MochaBroadcastUi";

const KEY = "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

/** Starts the peek listener with Broadcast in the given state and a covered pane; disposal resets all of it. */
function setup(options: { broadcast: boolean; cover?: string }) {
  const stopPeek = initMochaBroadcastPeek();
  setMochaBroadcast(options.broadcast);
  const cover = document.createElement("div");
  cover.dataset.mochaBroadcastCover = options.cover ?? "";
  const header = document.createElement("div");
  const body = document.createElement("div");
  const inner = document.createElement("span");
  body.append(inner);
  cover.append(header, body);
  document.body.append(cover);
  return {
    cover,
    header,
    body,
    inner,
    [Symbol.dispose]() {
      stopPeek();
      setMochaBroadcast(false);
      document.documentElement.style.removeProperty("--mocha-broadcast-peek-label");
      cover.remove();
    },
  };
}

function press(target: Element) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
}

function release() {
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
}

const peeking = (cover: HTMLElement) => "mochaPeek" in cover.dataset;
const label = () => document.documentElement.style.getPropertyValue("--mocha-broadcast-peek-label");

describe("mochaBroadcastPeek", () => {
  it("does nothing while Broadcast is off", () => {
    using pane = setup({ broadcast: false });
    press(pane.inner);
    expect(peeking(pane.cover)).toBe(false);
    expect(getComputedStyle(pane.body).filter).toBe("none");
    expect(label()).toBe("");
  });

  it("blurs covered panes and lifts the blur only while held", () => {
    using pane = setup({ broadcast: true });
    expect(getComputedStyle(pane.body).filter).toContain("blur");
    expect(label()).toBe('"BROADCAST · HOLD TO PEEK"');

    press(pane.inner);
    expect(peeking(pane.cover)).toBe(true);
    expect(getComputedStyle(pane.body).filter).toBe("none");

    release();
    expect(peeking(pane.cover)).toBe(false);
    expect(getComputedStyle(pane.body).filter).toContain("blur");
  });

  it("keeps the header of a content cover sharp", () => {
    using pane = setup({ broadcast: true, cover: "content" });
    expect(getComputedStyle(pane.header).filter).toBe("none");
    expect(getComputedStyle(pane.body).filter).toContain("blur");
  });

  it("ignores presses outside a cover and stops listening when Broadcast turns off", () => {
    using pane = setup({ broadcast: true });
    press(document.body);
    expect(peeking(pane.cover)).toBe(false);

    press(pane.inner);
    setMochaBroadcast(false);
    expect(peeking(pane.cover)).toBe(false);
    press(pane.inner);
    expect(peeking(pane.cover)).toBe(false);
  });
});

describe("MochaBroadcastText", () => {
  it("passes text through while off and masks it while on", async () => {
    await using screen = await render(<MochaBroadcastText text={`Rotate ${KEY}`} />);
    expect(screen.container.textContent).toContain(KEY);

    try {
      await act(() => setMochaBroadcast(true));
      expect(screen.container.textContent).not.toContain(KEY);
      expect(screen.container.textContent).toContain("Rotate");
    } finally {
      setMochaBroadcast(false);
    }
  });
});
