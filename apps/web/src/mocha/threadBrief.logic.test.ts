import { describe, expect, it } from "vite-plus/test";

import { readAsk, threadBrief } from "./threadBrief.logic";

const labels = (message: string) =>
  readAsk(message)?.replies.map(({ type, label }) => label || type);

describe("readAsk", () => {
  it("offers yes and no for one question that names what a yes does", () => {
    const ask = readAsk("The layout is done.\n\nIt is not live. Can I commit and push it?");
    expect(ask).toMatchObject({
      question: "It is not live. Can I commit and push it?",
      git: ["commit", "push"],
    });
    expect(ask?.replies.map(({ text }) => text)).toEqual(["Yes.", "No."]);
  });

  it("offers no yes when the row cannot show what it would agree to", () => {
    expect(labels("I will drop the old table.\n\nShall I go ahead?")).toEqual([]);
    expect(labels("Do you want me to start?")).toEqual([]);
    expect(labels("Should I merge it or wait?")).toEqual([]);
    expect(labels("Can you send me the link?")).toEqual([]);
    expect(labels(`Can I push${" the change".repeat(40)}?`)).toEqual([]);
    expect(labels("Can I push the\u202Eegnahc?")).toEqual([]);
  });

  it("answers no single question when a message asks several", () => {
    expect(
      readAsk("1. Can I push the layout?\n2. Which films do you want?\nThe rest waits."),
    ).toEqual({ question: null, count: 2, git: ["push"], replies: [] });
  });

  it("offers each choice of a short list, and none of a long one", () => {
    const ask = readAsk("Which version wins?\n1. **The newest** edit\n2. The longer one");
    expect(ask?.replies).toEqual([
      { type: "option", label: "The newest edit", text: "1. The newest edit" },
      { type: "option", label: "The longer one", text: "2. The longer one" },
    ]);
    expect(labels("- Red\n- Blue\nWhich one do you want?")).toEqual(["Red", "Blue"]);
    expect(labels(`Which one?\n- ${"a".repeat(81)}\n- b`)).toEqual([]);
    expect(labels("Which one?\n- a\n- b\n- c\n- d\n- e")).toEqual([]);
  });

  it("leaves a question the message moved on from, and one inside code", () => {
    expect(readAsk("Why did it fail? The cache was old.\nI cleared it.\nAll tests pass.")).toBe(
      null,
    );
    expect(readAsk("Done.\n```\nReady?\n```")).toBe(null);
  });
});

it("sums a turn up by its first line, without link targets", () => {
  const text = "Both are pushed as [PR #31](https://example.com/31).\n\nCan I merge PR #31?";
  expect(threadBrief([{ type: "assistant_message", text }])).toMatchObject({
    said: "Both are pushed as PR #31.",
    ask: { git: ["merge", "pull request"] },
  });
});
