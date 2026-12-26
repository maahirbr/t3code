import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import {
  buildComposerPromptHistoryEntries,
  type ComposerPromptHistory,
} from "../components/chat/composerPromptHistory";
import { useComposerDraftStore } from "../composerDraftStore";
import {
  isThreadDraftEmpty,
  rememberCancelledPrompt,
  restoreCancelledPrompt,
  withCancelledPrompts,
} from "./composerHistoryStore";

const thread = (id: string) =>
  scopeThreadRef(EnvironmentId.make("environment:test"), ThreadId.make(id));
const at = (minute: number) => `2026-12-23T10:${String(minute).padStart(2, "0")}:00.000Z`;
const user = (text: string) => ({ id: `message:${text}`, role: "user", text });
const sent = (...prompts: ReadonlyArray<readonly [text: string, minute: number]>) =>
  buildComposerPromptHistoryEntries(
    prompts.map(([text, minute]) => ({ ...user(text), createdAt: at(minute) })),
  );
const prompts = (history: ComposerPromptHistory) => history.entries.map(({ prompt }) => prompt);

it("recalls a cancelled message where it was cancelled, until it is sent again", () => {
  const ref = thread("thread:order");
  rememberCancelledPrompt(ref, user("cancelled"), at(5));

  const history = { entries: sent(["one", 1], ["two", 9]), earlier: null };
  expect(prompts(withCancelledPrompts(ref, history))).toEqual(["one", "cancelled", "two"]);
  expect(prompts(withCancelledPrompts(thread("thread:other"), history))).toEqual(["one", "two"]);

  const resent = { entries: sent(["one", 1], ["cancelled", 7], ["two", 9]), earlier: null };
  expect(prompts(withCancelledPrompts(ref, resent))).toEqual(["one", "cancelled", "two"]);
});

it("holds back a cancelled message older than the loaded history", () => {
  const ref = thread("thread:paged");
  rememberCancelledPrompt(ref, user("old"), at(1));
  rememberCancelledPrompt(ref, user("new"), at(8));

  const earlier = { cursor: "cursor", load: async () => {} };
  const history = withCancelledPrompts(ref, { entries: sent(["five", 5]), earlier });
  expect(prompts(history)).toEqual(["five", "new"]);
});

it("keeps only the user's own words, for the last 30 messages", () => {
  const ref = thread("thread:bounds");
  expect(rememberCancelledPrompt(ref, { ...user("x"), createdBy: "agent" }, at(0))).toBeNull();
  for (let index = 0; index < 35; index += 1) {
    rememberCancelledPrompt(ref, user(`message ${index}`), at(index));
  }
  const kept = prompts(withCancelledPrompts(ref, { entries: [], earlier: null }));
  expect(kept).toHaveLength(30);
  expect(kept[0]).toBe("message 5");
});

it("restores a cancelled message without replacing the draft", () => {
  const ref = thread("thread:restore");
  const cancelled = rememberCancelledPrompt(ref, user("cancelled"), at(1))!;
  const prompt = () => useComposerDraftStore.getState().getComposerDraft(ref)?.prompt;

  expect(isThreadDraftEmpty(ref)).toBe(true);
  restoreCancelledPrompt(ref, cancelled);
  expect(prompt()).toBe("cancelled");

  useComposerDraftStore.getState().setPrompt(ref, "newer draft");
  expect(isThreadDraftEmpty(ref)).toBe(false);
  restoreCancelledPrompt(ref, cancelled);
  expect(prompt()).toBe("newer draft\n\ncancelled");
});
