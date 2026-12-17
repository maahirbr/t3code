import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { lazy, Suspense, useState } from "react";

import { Dialog, DialogPopup } from "../components/ui/dialog";

const GuidedReviewBody = lazy(() => import("./MochaGuidedReviewBody"));

/**
 * "Review this turn": the latest turn's change in reading-order sections, each with its diff. The
 * patch loads only once the dialog opens.
 */
export function MochaReviewTurnButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
  readonly compact?: boolean;
  readonly className?: string;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={gt`Review this turn`}
        className={props.className}
      >
        {props.compact ? <T>Review</T> : <T>Review this turn</T>}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="sm:max-w-6xl">
          {open ? (
            <Suspense fallback={null}>
              <GuidedReviewBody threadRef={props.threadRef} threadTitle={props.threadTitle} />
            </Suspense>
          ) : null}
        </DialogPopup>
      </Dialog>
    </>
  );
}
