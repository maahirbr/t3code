import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import {
  buildComposerPromptHistoryEntries,
  type ComposerPromptHistory,
} from "../components/chat/composerPromptHistory";
import { composerDraftHasUserContent, useComposerDraftStore } from "../composerDraftStore";

const MAX_PROMPTS_PER_THREAD = 30;
const MAX_THREADS = 50;

type HistoryEntry = ComposerPromptHistory["entries"][number];
type CancelledPrompt = HistoryEntry & { readonly createdAt: string };
type QueuedMessage = Omit<
  Parameters<typeof buildComposerPromptHistoryEntries>[0][number],
  "createdAt"
>;

// Sent prompts are not kept here: recall already reads them from the thread itself.
const cancelledByThread = new Map<string, ReadonlyArray<CancelledPrompt>>();

/** Keeps a cancelled message for recall. Null when it holds no words the user typed. */
export function rememberCancelledPrompt(
  threadRef: ScopedThreadRef,
  message: QueuedMessage,
  cancelledAt: string,
): CancelledPrompt | null {
  const [entry] = buildComposerPromptHistoryEntries([message]);
  if (entry === undefined) return null;
  const cancelled = { ...entry, createdAt: cancelledAt };
  const key = scopedThreadKey(threadRef);
  const others = (cancelledByThread.get(key) ?? []).filter(({ prompt }) => prompt !== entry.prompt);
  // Set again so the map's order says which thread cancelled a message longest ago.
  cancelledByThread.delete(key);
  cancelledByThread.set(key, [...others, cancelled].slice(-MAX_PROMPTS_PER_THREAD));
  if (cancelledByThread.size > MAX_THREADS) {
    const [oldest] = cancelledByThread.keys();
    if (oldest !== undefined) cancelledByThread.delete(oldest);
  }
  return cancelled;
}

/** The thread's recall history with its cancelled messages at the time they were cancelled. */
export function withCancelledPrompts(
  threadRef: ScopedThreadRef,
  history: ComposerPromptHistory,
): ComposerPromptHistory {
  const cancelled = cancelledByThread.get(scopedThreadKey(threadRef));
  if (cancelled === undefined) return history;
  // A cancelled message older than the loaded page waits, or recall would skip the unloaded prompts.
  const loadedSince = history.earlier === null ? "" : (history.entries[0]?.createdAt ?? "");
  const entries = [...history.entries];
  for (const entry of cancelled) {
    if (entry.createdAt < loadedSince) continue;
    const sentAgain = history.entries.some(
      (sent) => sent.prompt === entry.prompt && (sent.createdAt ?? "") >= entry.createdAt,
    );
    if (sentAgain) continue;
    const before = entries.findLastIndex(({ createdAt = "" }) => createdAt <= entry.createdAt);
    if (entries[before]?.prompt !== entry.prompt) entries.splice(before + 1, 0, entry);
  }
  return { ...history, entries };
}

export function isThreadDraftEmpty(threadRef: ScopedThreadRef): boolean {
  return !composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(threadRef));
}

/** Puts a cancelled message in the thread's draft, after anything already typed there. */
export function restoreCancelledPrompt(
  threadRef: ScopedThreadRef,
  { prompt, mentions }: HistoryEntry,
): void {
  const store = useComposerDraftStore.getState();
  const current = store.getComposerDraft(threadRef)?.prompt ?? "";
  store.setPrompt(threadRef, /\S/.test(current) ? `${current}\n\n${prompt}` : prompt);
  store.addThreadContexts(threadRef, mentions.threadContexts, { appendReference: false });
  store.addEnvironmentContexts(threadRef, mentions.environmentContexts, {
    appendReference: false,
  });
}
