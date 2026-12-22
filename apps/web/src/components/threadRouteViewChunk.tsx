import { useSyncExternalStore, type ComponentProps, type ReactNode } from "react";

import { preloadChunk, trackRequiredChunkLoad } from "../lib/chunkReloadGuard";

type ThreadRouteViewProps = ComponentProps<typeof import("./ThreadRouteView").ThreadRouteView>;
type RenderThread = (props: ThreadRouteViewProps) => ReactNode;

let renderThread: RenderThread | null = null;
const listeners = new Set<() => void>();

async function load() {
  const { ThreadRouteView } = await import("./ThreadRouteView");
  renderThread ??= (props) => <ThreadRouteView {...props} />;
  for (const listener of listeners) listener();
}

/** Resolves once `useRenderThread` returns the thread view. */
export async function loadThreadRouteView() {
  if (renderThread === null) await trackRequiredChunkLoad(load);
}

export function preloadThreadRouteView() {
  if (renderThread === null) preloadChunk(load);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Null until the chat has loaded: it is a third of a page load that shows no thread. Not `lazy`,
 * because Tiptap destroys an editor that React creates in a suspended tree. The route waits for
 * the chunk instead.
 */
export function useRenderThread(): RenderThread | null {
  return useSyncExternalStore(subscribe, () => renderThread);
}
