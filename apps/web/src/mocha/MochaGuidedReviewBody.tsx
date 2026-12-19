import { useAtomValue } from "@effect/atom-react";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { StyledDiffCodeView } from "../components/diffs/StyledDiffCodeView";
import { DialogDescription, DialogHeader, DialogPanel, DialogTitle } from "../components/ui/dialog";
import { useRenderedAppearance } from "../hooks/useTheme";
import { useDiffThemeName } from "../lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "../lib/syntaxHighlighting";
import { cn } from "../lib/utils";
import { useThreadCheckpointSummaries } from "../state/entities";
import { useEnvironment } from "../state/environments";
import { useCheckpointDiff } from "../state/queries";
import { threadErrorText } from "@t3tools/client-runtime/state/threads";
import { environmentThreadDetails } from "../state/threads";
import { buildGuidedReview, type GuidedReviewSection } from "./guidedReview.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MOCHA_MONO_LABEL } from "./MochaSectionLabel";

function SectionTitle({ section }: { readonly section: GuidedReviewSection }) {
  switch (section.kind) {
    case "root":
      return <T>Top-level files</T>;
    case "other":
      return <T>Other files</T>;
    case "folder":
      return <MochaBroadcastText text={`${section.title}/`} />;
    case "agent":
      return <MochaBroadcastText text={section.title} />;
  }
}

function SectionDiff({ section }: { readonly section: GuidedReviewSection }) {
  const appearance = useRenderedAppearance();
  const theme = useDiffThemeName(appearance);
  return (
    // Broadcast blurs the diff, as it does the diff panel; holding it peeks.
    <div data-mocha-broadcast-cover="" className="min-h-0 min-w-0">
      <StyledDiffCodeView
        key={section.key}
        className="h-full min-h-0 overflow-auto"
        items={section.files.map((file) => ({
          id: file.id,
          type: "diff" as const,
          fileDiff: file.fileDiff,
        }))}
        options={{
          diffStyle: "unified",
          lineDiffType: "none",
          overflow: "scroll",
          theme,
          themeType: appearance,
          preferredHighlighter: PREFERRED_HIGHLIGHTER,
          stickyHeaders: true,
        }}
      />
    </div>
  );
}

/** Loaded only when the review opens: reads the latest turn's patch and that turn's reply. */
export default function MochaGuidedReviewBody(props: {
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
}) {
  const gt = useGT();
  const { threadRef } = props;
  // A saved snapshot shows first as "cached"; only live data has the newest turn.
  const loaded = useAtomValue(
    environmentThreadDetails.stateAtom(threadRef),
    (state) => state.status === "live" && Option.isSome(state.data),
  );
  const m = useMessages();
  const threadError = useAtomValue(environmentThreadDetails.errorAtom(threadRef));
  const online = useEnvironment(threadRef.environmentId)?.connection.phase === "connected";
  const thread = useAtomValue(environmentThreadDetails.threadAtom(threadRef));
  const latest = useThreadCheckpointSummaries(threadRef).reduce<ThreadCheckpointSummary | null>(
    (best, summary) =>
      best === null || summary.checkpointTurnCount > best.checkpointTurnCount ? summary : best,
    null,
  );
  // The review block comes from the reviewed turn's own reply, not the thread's last message.
  const message =
    latest?.assistantMessageId == null
      ? null
      : (thread?.projection.messages.find((entry) => entry.id === latest.assistantMessageId)
          ?.text ?? null);
  const query = useCheckpointDiff(
    {
      environmentId: threadRef.environmentId,
      threadId: threadRef.threadId,
      fromTurnCount: latest === null ? null : Math.max(0, latest.checkpointTurnCount - 1),
      toTurnCount: latest?.checkpointTurnCount ?? null,
      ignoreWhitespace: false,
      cacheScope: latest === null ? null : `turn:${latest.runId}`,
    },
    { enabled: latest !== null },
  );
  const review = query.data === null ? null : buildGuidedReview(query.data, message);
  const sections = review?.kind === "sections" ? review.sections : [];
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = sections.find((section) => section.key === openKey) ?? sections[0] ?? null;

  const status =
    threadError !== null ? (
      <span className="text-destructive">
        <MochaBroadcastText text={threadErrorText(threadError, m)} />
      </span>
    ) : !loaded && !online ? (
      <T>The server is offline, so the turn's changes can't load.</T>
    ) : !loaded ? (
      <T>Loading the turn's changes…</T>
    ) : latest === null ? (
      <T>No finished turn with file changes yet</T>
    ) : query.error !== null ? (
      <span className="text-destructive">
        <MochaBroadcastText text={query.error} />
      </span>
    ) : review === null ? (
      <T>Loading the turn's changes…</T>
    ) : review.kind === "empty" ? (
      <T>No file changes in this turn</T>
    ) : null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Review this turn</T>
        </DialogTitle>
        <DialogDescription>
          <MochaBroadcastText text={props.threadTitle} />
          {review?.kind === "sections" && review.fromAgent ? (
            <span className={cn(MOCHA_MONO_LABEL, "ml-(--mocha-space-row)")}>
              <T>Sections by the agent</T>
            </span>
          ) : null}
        </DialogDescription>
        {review?.incomplete ? (
          <p className="text-xs text-warning">
            <T>The patch was cut off at its size limit, so this review is incomplete.</T>
          </p>
        ) : null}
      </DialogHeader>
      <DialogPanel>
        {status !== null ? (
          <p className="text-sm text-muted-foreground">{status}</p>
        ) : review?.kind === "raw" ? (
          // Broadcast blurs the cover's children, so the cover wraps the patch.
          <div data-mocha-broadcast-cover="">
            <pre className="max-h-[60vh] overflow-auto font-mono text-xs whitespace-pre-wrap">
              <MochaBroadcastText text={review.text} />
            </pre>
          </div>
        ) : (
          <div className="grid h-[65vh] grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)] gap-(--mocha-space-plate)">
            <ol
              aria-label={gt`Sections`}
              className="grid min-h-0 content-start gap-(--mocha-space-mark) overflow-y-auto"
            >
              {sections.map((section, index) => (
                <li key={section.key}>
                  <button
                    type="button"
                    aria-current={section === open ? "true" : undefined}
                    onClick={() => setOpenKey(section.key)}
                    className={cn(
                      "grid w-full cursor-pointer gap-0.5 rounded-sm px-2 py-1.5 text-left outline-none transition-colors duration-200 hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                      section === open && "bg-accent",
                    )}
                  >
                    <span className="truncate text-sm text-foreground">
                      <span className="mr-1.5 font-mono text-xs text-muted-foreground">
                        {index + 1}
                      </span>
                      <SectionTitle section={section} />
                    </span>
                    {section.summary === "" ? null : (
                      <span className="line-clamp-2 text-xs text-muted-foreground">
                        <MochaBroadcastText text={section.summary} />
                      </span>
                    )}
                    <span className={MOCHA_MONO_LABEL}>
                      {gt`${plural(
                        { count: section.files.length },
                        {
                          one: part`${{ count: section.files.length }} file`,
                          other: part`${{ count: section.files.length }} files`,
                        },
                      )}`}{" "}
                      <span className="text-success-foreground">+{section.additions}</span>{" "}
                      <span className="text-destructive">−{section.deletions}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            {open === null ? null : <SectionDiff section={open} />}
          </div>
        )}
      </DialogPanel>
    </>
  );
}
