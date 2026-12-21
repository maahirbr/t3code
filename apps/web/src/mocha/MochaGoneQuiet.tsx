import { T, useGT } from "gt-react";

import { Button } from "../components/ui/button";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  deriveGoneQuiet,
  GONE_QUIET_LIMIT,
  GONE_QUIET_SNOOZE_STORAGE_KEY,
  GoneQuietSnoozesSchema,
  snoozeGoneQuiet,
  type GoneQuietSnoozes,
} from "./goneQuiet.logic";
import type { MochaHomeThread } from "./mochaHome.logic";
import { MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { MochaThreadRow, MochaThreadRows } from "./MochaThreadRow";

const NO_SNOOZES: GoneQuietSnoozes = {};

/** Open threads nothing has touched for two days: open, settle, or snooze for a week. */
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
  const items = deriveGoneQuiet(props.threads, props.now, snoozes).filter(
    ({ thread }) => !props.except.has(thread.key),
  );
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="mocha-gone-quiet" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-gone-quiet">
        {gt`Idle threads · ${{ count: items.length }}`}
      </MochaSectionLabel>
      <MochaThreadRows cap={GONE_QUIET_LIMIT}>
        {items.map(({ thread, idleDays }) => (
          <MochaThreadRow
            key={thread.key}
            thread={thread}
            state={gt`idle ${{ count: idleDays }} days`}
            onOpen={() => props.onResume(thread)}
          >
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                setSnoozes((current) => snoozeGoneQuiet(current, thread.key, Date.now()))
              }
              aria-label={gt`Snooze ${{ title: thread.title }} for 7 days`}
            >
              <T>Snooze</T>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => props.onSettle(thread)}
              aria-label={gt`Settle ${{ title: thread.title }}`}
            >
              <T>Settle</T>
            </Button>
          </MochaThreadRow>
        ))}
      </MochaThreadRows>
    </section>
  );
}
