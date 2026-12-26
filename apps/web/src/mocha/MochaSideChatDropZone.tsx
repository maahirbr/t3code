import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T } from "gt-react";
import { Columns2Icon } from "lucide-react";
import { useRef } from "react";

import {
  threadContextDropTargetProps,
  useDraggedThreadKey,
  useThreadContextDrop,
} from "../components/chat/threadContextDrag";
import { canOpenSideBySide, openSideBySide } from "./sideChatSplit";

/**
 * The right half of the chat while a thread that can open beside it is dragged: an outline until
 * the pointer is over it, so a drag to the composer leaves the chat readable. `bottom` keeps it
 * clear of the composer, where the same drag attaches the thread to the message.
 */
export function MochaSideChatDropZone(props: {
  /** The thread the chat shows, or null where nothing can open beside it. */
  readonly panelRef: ScopedThreadRef | null;
  readonly bottom: number;
}) {
  const { panelRef } = props;
  const draggedKey = useDraggedThreadKey();
  const dragged = draggedKey === null ? null : parseScopedThreadKey(draggedKey);
  if (dragged === null || !canOpenSideBySide(dragged, panelRef)) return null;
  return <DropZone panelRef={panelRef} bottom={props.bottom} />;
}

function DropZone({ panelRef, bottom }: { panelRef: ScopedThreadRef; bottom: number }) {
  const targetRef = useRef<HTMLDivElement | null>(null);
  useThreadContextDrop(targetRef, panelRef.environmentId, scopedThreadKey(panelRef), ([thread]) => {
    if (thread) openSideBySide(thread, panelRef);
  });
  // `accent` is see-through in some themes, so it is painted over the opaque background.
  return (
    <div
      ref={targetRef}
      {...threadContextDropTargetProps()}
      data-testid="mocha-side-chat-drop-zone"
      aria-hidden
      className="absolute top-0 right-0 z-40 w-1/2 p-2 motion-safe:transition-opacity motion-safe:duration-150 starting:opacity-0"
      style={{ bottom }}
    >
      <div className="flex size-full flex-col items-center justify-center gap-2 rounded-lg border border-border px-4 text-center text-sm text-transparent motion-safe:transition-colors motion-safe:duration-150 in-data-[thread-context-over]:border-foreground/30 in-data-[thread-context-over]:bg-background in-data-[thread-context-over]:bg-linear-to-b in-data-[thread-context-over]:from-accent in-data-[thread-context-over]:to-accent in-data-[thread-context-over]:text-foreground">
        <Columns2Icon className="size-5" />
        <T>Drop to open side by side</T>
      </div>
    </div>
  );
}
