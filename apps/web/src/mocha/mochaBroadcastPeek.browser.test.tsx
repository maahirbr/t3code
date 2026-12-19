import "./mochaLook.css";

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { getMessages } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../test/render";
import { __setClientSettingsForTests } from "../hooks/useSettings";
import { initMochaBroadcast, setMochaBroadcast } from "./mochaBroadcast";
import { initMochaBroadcastPeek } from "./mochaBroadcastPeek";
import { MochaBroadcastText } from "./MochaBroadcastUi";

const KEY = "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

/** Starts the peek listener with Broadcast in the given state and a covered pane; disposal resets all of it. */
function setup(options: { broadcast: boolean; cover?: string }) {
  const clock = fakeTimers();
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, broadcastMode: options.broadcast });
  const stopStamp = initMochaBroadcast();
  const stopPeek = initMochaBroadcastPeek();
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
      setMochaBroadcast(false);
      stopPeek();
      stopStamp();
      document.documentElement.style.removeProperty("--mocha-broadcast-peek-label");
      cover.remove();
      clock[Symbol.dispose]();
    },
  };
}

function press(target: Element, init: PointerEventInit = {}) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ...init }));
}

function hold(target: Element) {
  press(target);
  vi.advanceTimersByTime(300);
}

function release() {
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
}

const peeking = (cover: HTMLElement) => "mochaPeek" in cover.dataset;
const label = () => document.documentElement.style.getPropertyValue("--mocha-broadcast-peek-label");

describe("mochaBroadcastPeek", () => {
  it("does nothing while Broadcast is off", () => {
    using pane = setup({ broadcast: false });
    hold(pane.inner);
    expect(peeking(pane.cover)).toBe(false);
    expect(getComputedStyle(pane.body).filter).toBe("none");
    expect(label()).toBe("");
  });

  it("blurs covered panes and lifts the blur only while held", async () => {
    using pane = setup({ broadcast: true });
    expect(getComputedStyle(pane.body).filter).toContain("blur");
    await getMessages();
    await Promise.resolve();
    expect(label()).toBe('"BROADCAST · HOLD TO PEEK"');

    hold(pane.inner);
    expect(peeking(pane.cover)).toBe(true);
    expect(getComputedStyle(pane.body).filter).toBe("none");

    release();
    expect(peeking(pane.cover)).toBe(false);
    expect(getComputedStyle(pane.body).filter).toContain("blur");
  });

  it("never uncovers on a short click", () => {
    using pane = setup({ broadcast: true });
    press(pane.inner);
    vi.advanceTimersByTime(100);
    expect(peeking(pane.cover)).toBe(false);
    release();
    vi.advanceTimersByTime(500);
    expect(peeking(pane.cover)).toBe(false);
  });

  it("ignores ctrl-presses and presses on a content cover's header", () => {
    using pane = setup({ broadcast: true, cover: "content" });
    press(pane.inner, { ctrlKey: true });
    vi.advanceTimersByTime(300);
    expect(peeking(pane.cover)).toBe(false);
    hold(pane.header);
    expect(peeking(pane.cover)).toBe(false);
    hold(pane.inner);
    expect(peeking(pane.cover)).toBe(true);
  });

  it("keeps the header of a content cover sharp", () => {
    using pane = setup({ broadcast: true, cover: "content" });
    expect(getComputedStyle(pane.header).filter).toBe("none");
    expect(getComputedStyle(pane.body).filter).toContain("blur");
  });

  it("ignores presses outside a cover and stops listening when Broadcast turns off", () => {
    using pane = setup({ broadcast: true });
    hold(document.body);
    expect(peeking(pane.cover)).toBe(false);

    hold(pane.inner);
    setMochaBroadcast(false);
    expect(peeking(pane.cover)).toBe(false);
    hold(pane.inner);
    expect(peeking(pane.cover)).toBe(false);
  });
});

describe("MochaBroadcastText", () => {
  it("passes text through while off and masks it while on", async () => {
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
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
