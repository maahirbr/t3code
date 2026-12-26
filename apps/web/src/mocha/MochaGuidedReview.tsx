import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { createContext, lazy, type ReactNode, Suspense, useContext, useState } from "react";

import { Button } from "../components/ui/button";
import { Dialog, DialogPopup } from "../components/ui/dialog";

const GuidedReviewBody = lazy(() => import("./MochaGuidedReviewBody"));

interface ReviewTarget {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
}

const OpenReviewContext = createContext<((target: ReviewTarget) => void) | null>(null);

function ReviewDialog(props: {
  readonly target: ReviewTarget | null;
  readonly onClose: () => void;
}) {
  return (
    <Dialog open={props.target !== null} onOpenChange={(open) => (open ? null : props.onClose())}>
      <DialogPopup className="sm:max-w-6xl">
        {props.target === null ? null : (
          <Suspense fallback={null}>
            <GuidedReviewBody
              threadRef={props.target.threadRef}
              threadTitle={props.target.threadTitle}
            />
          </Suspense>
        )}
      </DialogPopup>
    </Dialog>
  );
}

/**
 * Holds the open review above the rows that open it, so a row that re-renders, moves or leaves
 * the list does not swap or close the dialog.
 */
export function MochaGuidedReviewHost({ children }: { readonly children: ReactNode }) {
  const [target, setTarget] = useState<ReviewTarget | null>(null);
  return (
    <OpenReviewContext value={setTarget}>
      {children}
      <ReviewDialog target={target} onClose={() => setTarget(null)} />
    </OpenReviewContext>
  );
}

/**
 * "Review this turn": the latest turn's change in reading-order sections, each with its diff. The
 * patch loads only once the dialog opens. Outside a host the button holds its own dialog.
 */
export function MochaReviewTurnButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const openInHost = useContext(OpenReviewContext);
  const [ownTarget, setOwnTarget] = useState<ReviewTarget | null>(null);
  const open = () => {
    const target = { threadRef: props.threadRef, threadTitle: props.threadTitle };
    if (openInHost === null) setOwnTarget(target);
    else openInHost(target);
  };
  return (
    <>
      <Button size="xs" variant="outline" onClick={open} aria-label={gt`Review this turn`}>
        {props.compact ? <T>Review</T> : <T>Review this turn</T>}
      </Button>
      {openInHost === null ? (
        <ReviewDialog target={ownTarget} onClose={() => setOwnTarget(null)} />
      ) : null}
    </>
  );
}
