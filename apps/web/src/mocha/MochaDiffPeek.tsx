import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { cn } from "../lib/utils";
import { useThreadCheckpointSummaries } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { useMochaBroadcast } from "./mochaBroadcast";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { redactSensitiveTextCached } from "./redact.logic";
import { DIFF_PEEK_FILE_LIMIT, latestTurnDiff } from "./turnDiff.logic";

const TOGGLE =
  "cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Reads the thread only once opened; the same snapshot opening the thread would load. */
function DiffPeekBody({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const broadcast = useMochaBroadcast();
  const loaded = useAtomValue(
    environmentThreadDetails.quietThreadAtom(threadRef),
    (thread) => thread !== null,
  );
  const diff = latestTurnDiff(useThreadCheckpointSummaries(threadRef));
  if (!loaded) return null;
  if (diff === null) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>No file changes in the last finished turn</T>
      </p>
    );
  }
  const shown = diff.files.slice(0, DIFF_PEEK_FILE_LIMIT);
  const more = diff.fileCount - shown.length;
  return (
    <div className="grid max-w-xl gap-(--mocha-space-mark)">
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-(--mocha-space-row) font-mono text-xs">
        {shown.map((file) => (
          <li key={file.path} className="contents">
            <span className="min-w-0 truncate text-left text-foreground" dir="rtl">
              <bdi>{broadcast ? redactSensitiveTextCached(file.path) : file.path}</bdi>
            </span>
            <span className="text-right text-success-foreground">+{file.additions}</span>
            <span className="text-right text-destructive">−{file.deletions}</span>
          </li>
        ))}
      </ul>
      <p className={MOCHA_MONO_LABEL}>
        {more > 0
          ? gt`+ ${{ count: more }} more · +${{ additions: diff.additions }} −${{ deletions: diff.deletions }}`
          : gt`+${{ additions: diff.additions }} −${{ deletions: diff.deletions }}`}
      </p>
    </div>
  );
}

/**
 * The last finished turn's changed files behind a toggle. Checkpoints are taken only when a run
 * settles, so on a card waiting mid-run this is the turn before, and the label says so.
 */
export function MochaDiffPeek({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-(--mocha-space-row) grid gap-(--mocha-space-mark)">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(MOCHA_MONO_LABEL, TOGGLE, "justify-self-start")}
      >
        <span aria-hidden>{open ? "▾ " : "▸ "}</span>
        <T>Last finished turn</T>
      </button>
      {open ? <DiffPeekBody threadRef={threadRef} /> : null}
    </div>
  );
}
