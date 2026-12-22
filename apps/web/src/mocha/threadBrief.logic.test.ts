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

  it("offers no yes that says too little, or that points at nothing on screen", () => {
    expect(labels("Do you want me to start?")).toEqual([]);
    expect(labels("Can I push it?")).toEqual([]);
    expect(labels("Done.\nShall I run the command above?")).toEqual([]);
    expect(labels("Should I merge it or wait?")).toEqual([]);
    expect(labels("Can you send me the link?")).toEqual([]);
    expect(labels("Can I push the\u202Eegnahc?")).toEqual([]);
    expect(labels("I will drop the old table.\n\nShall I go ahead?")).toEqual(["yes", "no"]);
  });

  it.each([
    ["code", "Here is the command:\n```\nrm -rf ~/projects\n```\nCan I run the cleanup?"],
    ["a quote", "> rm -rf build\n\nShall I run the command?"],
    ["a table", "| a | b |\n|---|---|\nShould I apply the changes?"],
    ["indented code", "I will run:\n\n    rm -rf build\n\nIs that okay?"],
    ["a link's target", "Can I run [the tests](https://example.com/other.sh) on main?"],
    ["a long text", `${"It changes a lot. ".repeat(20)}\n\nCan I push the change?`],
    ["a long question", `Can I push${" the change".repeat(40)}?`],
    ["a note after it", "Can I push the fix?\n\nNote: this also deletes the staging database."],
    ["a note after the options", "Which one?\n1. Keep\n2. Drop\n\nOption 2 deletes the backups."],
    ["a second line of an option", "Which one?\n1. Keep\n2. Drop\n   this deletes everything"],
  ])("knows that a row leaves out %s", (_, message) => {
    expect(readAsk(message)?.isWhole).toBe(false);
    expect(threadBrief([{ type: "assistant_message", text: message }])?.full).toBe(message);
  });

  it.each([
    ["steps", "Sound good?\n1. Drop the users table\n2. Push to main"],
    ["consequences", "Should I merge the branch?\n1. It deletes the API\n2. It force-pushes main"],
    ["a nested list", "Which one?\n1. Keep\n   - with backup\n   - without backup\n2. Drop"],
    ["half of a list", "- Red\n- Blue\nWhich one do you want?\n- Green\n- Yellow"],
    ["the same words twice", "- Same\n- Same\nWhich one?"],
  ])("does not read %s as options, and says the row leaves them out", (_, message) => {
    expect(readAsk(message)).toMatchObject({ isWhole: false, replies: [] });
  });

  it("offers no yes that can mean two things, or that the agent already gave", () => {
    expect(labels("Do you mind if I delete the branch?")).toEqual([]);
    expect(labels("Should I not push the fix?")).toEqual([]);
    expect(labels("Is the fix complete? Yes. I verified it.")).toEqual([]);
  });

  it("still offers yes and no when the agent only gives its advice after the question", () => {
    const text = "Is it OK to use that text and make the same edit in review-notes.md?";
    expect(labels(`Build 9 waits.\n\n${text} I'd say yes, because the line is old.`)).toEqual([
      "yes",
      "no",
    ]);
    for (const closing of [
      "I already did it.",
      "I'd suggest waiting for CI instead.",
      "I'd say yes, but only if the tests pass.",
      "I'd say yes. Otherwise I'll revert it.",
    ]) {
      expect(labels(`Build 9 waits.\n\n${text} ${closing}`)).toEqual([]);
    }
    expect(labels("Can I push it? I'd say yes.")).toEqual([]);
  });

  it("answers no single question when a message asks several", () => {
    expect(
      readAsk("1. Can I push the layout?\n2. Which films do you want?\nThe rest waits."),
    ).toMatchObject({ question: null, count: 2, git: ["push"], replies: [] });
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

it("offers no reply once the agent went on by itself", () => {
  const asked = { type: "assistant_message", text: "Can I push the fix?" };
  expect(threadBrief([asked])?.ask?.replies).toHaveLength(2);
  expect(threadBrief([asked, { type: "command_execution" }])?.ask?.replies).toEqual([]);
});

it("shows the whole message beside a reply to it", () => {
  const text = "Refactor done.\n\nI would also drop the legacy users table.\n\nIs that okay?";
  const brief = threadBrief([{ type: "assistant_message", text }]);
  expect(brief?.said).toBe("Refactor done.\nI would also drop the legacy users table.");
  expect(brief?.ask?.replies).toHaveLength(2);
});

it("sums a turn up by its first line, without link targets", () => {
  const text = "Both are pushed as [PR #31](https://example.com/31).\n\nCan I merge PR #31?";
  expect(threadBrief([{ type: "assistant_message", text }])).toMatchObject({
    said: "Both are pushed as PR #31.",
    ask: { git: ["merge", "pull request"] },
  });
});
