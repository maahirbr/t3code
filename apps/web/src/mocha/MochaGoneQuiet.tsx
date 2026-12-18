import { T, useGT } from "gt-react";
import { useState } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import {
  deriveGoneQuiet,
  GONE_QUIET_LIMIT,
  GONE_QUIET_SNOOZE_STORAGE_KEY,
  GoneQuietSnoozesSchema,
  snoozeGoneQuiet,
  type GoneQuietSnoozes,
} from "./goneQuiet.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import type { MochaHomeThread } from "./mochaHome.logic";
import {
  MOCHA_ACTION,
  MOCHA_FLUSH_END,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { resolveModelHue } from "./threadStatusMark.logic";

const NO_SNOOZES: GoneQuietSnoozes = {};

/** Open threads nothing has touched for two days: resume, settle, or snooze for a week. */
export function MochaGoneQuiet(props: {
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly now: number;
  /** Threads Suggested already shows. */
  readonly except: ReadonlySet<string>;
  readonly onResume: (thread: MochaHomeThread) => void;
  readonly onSettle: (thread: MochaHomeThread) => void;
}) {
  const gt = useGT();
  const [snoozes, setSnoozes] = useLocalStorage(
    GONE_QUIET_SNOOZE_STORAGE_KEY,
    NO_SNOOZES,
    GoneQuietSnoozesSchema,
  );
  const [expanded, setExpanded] = useState(false);
  const items = deriveGoneQuiet(props.threads, props.now, snoozes).filter(
    ({ thread }) => !props.except.has(thread.key),
  );
  if (items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, GONE_QUIET_LIMIT);
  const hidden = items.length - shown.length;
  return (
    <section aria-labelledby="mocha-gone-quiet" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-gone-quiet">
        {gt`Idle threads · ${{ count: items.length }}`}
      </MochaSectionLabel>
      <ul className="grid grid-cols-[0.5rem_minmax(0,1fr)_auto_2.5rem_auto_auto_auto] items-baseline gap-x-(--mocha-space-row) gap-y-(--mocha-space-row)">
        {shown.map(({ thread, idleDays }) => (
          <li key={thread.key} className="contents">
            <i
              aria-hidden
              className="size-2 self-center rounded-xs"
              style={{ backgroundColor: resolveModelHue(thread.family) }}
            />
            <span className="min-w-0 truncate text-sm text-foreground">
              <MochaBroadcastText text={thread.title} />
            </span>
            <span className={cn(MOCHA_MONO_LABEL, "max-w-32 truncate")}>
              {thread.projectName ?? ""}
            </span>
            <span className={cn(MOCHA_MONO_LABEL, "text-right")}>{`${idleDays}d`}</span>
            <button
              type="button"
              onClick={() =>
                setSnoozes((current) => snoozeGoneQuiet(current, thread.key, Date.now()))
              }
              aria-label={gt`Snooze ${{ title: thread.title }} for 7 days`}
              className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}
            >
              <T>Snooze</T>
            </button>
            <button
              type="button"
              onClick={() => props.onSettle(thread)}
              aria-label={gt`Settle ${{ title: thread.title }}`}
              className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}
            >
              <T>Settle</T>
            </button>
            <button
              type="button"
              onClick={() => props.onResume(thread)}
              aria-label={gt`Resume ${{ title: thread.title }}`}
              className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION, MOCHA_FLUSH_END)}
            >
              <T>Resume</T>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION, "justify-self-start")}
        >
          {expanded ? <T>Show less</T> : gt`+ ${{ count: hidden }} more`}
        </button>
      ) : null}
    </section>
  );
}
