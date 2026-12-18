import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { useThreadCheckpointSummaries } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { useMochaBroadcast, useMochaBroadcastText } from "./mochaBroadcast";
import type { MochaHomeThread } from "./mochaHome.logic";
import { lastAgentMessage } from "./mochaProjects.logic";
import { MochaReviewTurnButton } from "./MochaGuidedReview";
import { MOCHA_MONO_LABEL, MOCHA_REVEAL } from "./MochaSectionLabel";
import {
  describeTurnChange,
  latestSettledThread,
  noteIsCurrent,
  SETTLE_NOTES_STORAGE_KEY,
  type SettleNote,
  whatIsLeft,
} from "./settleNote.logic";
import { latestTurnDiff } from "./turnDiff.logic";

const NotesSchema = Schema.Record(
  Schema.String,
  Schema.Struct({
    threadKey: Schema.String,
    settledAt: Schema.String,
    changed: Schema.String,
    left: Schema.String,
  }),
);
const NO_NOTES: Readonly<Record<string, SettleNote>> = {};

const QUIET_ACTION =
  "cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";
const FIELD =
  "h-6 w-full min-w-0 rounded-sm border border-border bg-background px-1.5 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Mounted once per new settle: reads that thread's snapshot, writes the note, then unmounts. */
function SettleNoteCapture(props: {
  readonly thread: MochaHomeThread;
  readonly settledAt: string;
  readonly onNote: (note: SettleNote) => void;
}) {
  const ref = { environmentId: props.thread.environmentId, threadId: props.thread.threadId };
  // A saved snapshot shows first as "cached"; wait for live data so the note is not stale.
  const loaded = useAtomValue(
    environmentThreadDetails.stateAtom(ref),
    (state) => state.status === "live" && Option.isSome(state.data),
  );
  const message = useAtomValue(environmentThreadDetails.threadAtom(ref), lastAgentMessage);
  const summaries = useThreadCheckpointSummaries(ref);
  const write = useEffectEvent(() =>
    props.onNote({
      threadKey: props.thread.key,
      settledAt: props.settledAt,
      changed: describeTurnChange(latestTurnDiff(summaries)),
      left: markdownPlainText(whatIsLeft(message)),
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The note is kept in localStorage; it is written once the settled thread's snapshot arrives.
  useEffect(() => {
    if (loaded) write();
  }, [loaded]);
  return null;
}

function NoteEditor(props: {
  readonly note: SettleNote;
  readonly onSave: (note: SettleNote) => void;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const [changed, setChanged] = useState(props.note.changed);
  const [left, setLeft] = useState(props.note.left);
  const save = () => props.onSave({ ...props.note, changed: changed.trim(), left: left.trim() });
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
    }
  };
  return (
    <div className="grid gap-(--mocha-space-mark)">
      <input
        autoFocus
        value={changed}
        onChange={(event) => setChanged(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label={gt`What changed`}
        className={FIELD}
      />
      <input
        value={left}
        onChange={(event) => setLeft(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label={gt`What's left`}
        placeholder={gt`What's left`}
        className={FIELD}
      />
      <div className={cn(MOCHA_MONO_LABEL, "flex gap-(--mocha-space-row)")}>
        <button type="button" onClick={save} className={QUIET_ACTION}>
          <T>Save</T>
        </button>
        <button type="button" onClick={props.onCancel} className={QUIET_ACTION}>
          <T>Cancel</T>
        </button>
      </div>
    </div>
  );
}

/**
 * The project's settle note: what the last settled thread changed and what it left. Derived on
 * the device from the thread itself, editable in place, kept per project in localStorage.
 */
export function MochaSettleNote(props: {
  readonly projectKey: string;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly className?: string;
}) {
  const gt = useGT();
  const [notes, setNotes] = useLocalStorage(SETTLE_NOTES_STORAGE_KEY, NO_NOTES, NotesSchema);
  const [editingRaw, setEditing] = useState(false);
  const broadcast = useMochaBroadcast();
  // The editor shows raw text, so Broadcast closes it.
  const editing = editingRaw && !broadcast;
  const settled = latestSettledThread(props.threads, props.projectKey);
  const note = notes[props.projectKey];
  // Only while the thread is still at the settle the note names: a later turn is not this one.
  const reviewed = props.threads.find(
    (thread) => thread.key === note?.threadKey && thread.settledAt === note.settledAt,
  );
  const changed = useMochaBroadcastText(note?.changed ?? "");
  const left = useMochaBroadcastText(note?.left ?? "");
  const save = (next: SettleNote) => {
    setNotes((current) => ({ ...current, [props.projectKey]: next }));
    setEditing(false);
  };
  // Not while editing: a new note would close the editor and drop the draft.
  const capture =
    !editing && settled !== null && !noteIsCurrent(note, settled) ? (
      <SettleNoteCapture
        key={`${settled.thread.key}:${settled.settledAt}`}
        thread={settled.thread}
        settledAt={settled.settledAt}
        onNote={save}
      />
    ) : null;
  if (note === undefined || (!editing && changed === "" && left === "")) return capture;

  return (
    <div
      data-mocha-settle-note=""
      className={cn("group/reveal grid min-w-0 gap-(--mocha-space-mark)", props.className)}
    >
      {capture}
      {/* The actions share the label's line, so revealing them adds no row below the note. */}
      <div className="flex min-w-0 items-baseline justify-between gap-(--mocha-space-row)">
        <span className={cn(MOCHA_MONO_LABEL, "shrink-0 whitespace-nowrap")}>
          <T>Settle note</T>
        </span>
        {editing ? null : (
          <div
            className={cn(
              MOCHA_MONO_LABEL,
              MOCHA_REVEAL,
              "flex whitespace-nowrap gap-(--mocha-space-row)",
            )}
          >
            {reviewed === undefined ? null : (
              <MochaReviewTurnButton
                threadRef={{
                  environmentId: reviewed.environmentId,
                  threadId: reviewed.threadId,
                }}
                compact
                threadTitle={reviewed.title}
                className={QUIET_ACTION}
              />
            )}
            {/* The editor holds the raw text, so Broadcast offers no Edit. */}
            {broadcast ? null : (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={gt`Edit settle note`}
                className={QUIET_ACTION}
              >
                <T>Edit</T>
              </button>
            )}
            <button
              type="button"
              onClick={() => save({ ...note, changed: "", left: "" })}
              aria-label={gt`Clear settle note`}
              className={QUIET_ACTION}
            >
              <T>Clear</T>
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <NoteEditor note={note} onSave={save} onCancel={() => setEditing(false)} />
      ) : (
        <>
          <p className="line-clamp-2 font-mono text-xs text-foreground/85">{changed}</p>
          {left === "" ? null : (
            <p className="line-clamp-2 text-xs text-muted-foreground">{left}</p>
          )}
        </>
      )}
    </div>
  );
}
