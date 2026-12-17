import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { useComposerDraftStore } from "../composerDraftStore";
import { cn } from "../lib/utils";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";

/**
 * `N held`: review comments and preview annotations waiting in the thread's draft for the next
 * Send. The selector returns a number, so other draft edits do not re-render the row.
 */
export function MochaHeldMark(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onOpen: () => void;
  readonly className?: string;
}) {
  const gt = useGT();
  const held = useComposerDraftStore((store) => {
    const draft = store.getComposerDraft(props.threadRef);
    return (draft?.reviewComments.length ?? 0) + (draft?.previewAnnotations.length ?? 0);
  });
  if (held === 0) return null;
  return (
    <button
      type="button"
      onClick={props.onOpen}
      aria-label={gt`${{ count: held }} held for the next message. Open the thread`}
      className={cn(
        MOCHA_MONO_LABEL,
        "shrink-0 cursor-pointer rounded-sm px-1 text-foreground outline-none ring-1 ring-inset ring-border transition-colors duration-200 hover:bg-accent focus-visible:ring-ring",
        props.className,
      )}
    >
      {gt`${{ count: held }} held`}
    </button>
  );
}
