import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import { useComposerDraftStore } from "../composerDraftStore";
import { cn } from "../lib/utils";
import { MOCHA_LINK } from "./MochaSectionLabel";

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
      className={cn(MOCHA_LINK, props.className)}
    >
      {gt`${{ count: held }} held`}
    </button>
  );
}
