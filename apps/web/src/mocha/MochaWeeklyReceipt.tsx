import { useAtomValue } from "@effect/atom-react";
import { formatUsd, makeWindow } from "@t3tools/shared/usageFormat";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { part, plural, T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { agentThreadOfHome, agentThreadOfShell } from "./agentHeatmap.logic";
import type { GithubFeed } from "./ambientGlance.logic";
import { modelLabel } from "./mochaHome.logic";
import {
  MOCHA_ACTION,
  MOCHA_FLUSH_END,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { resolveSimModelHue } from "./simThreadStatus.logic";
import { olderSettledShellsAtom } from "./useAgentActivity";
import { useMochaHomeThreads } from "./useMochaHomeThreads";
import { useWindowCost } from "./useMonthCost";
import {
  deriveWeeklyReceipt,
  isoWeekKey,
  lastWeek,
  RECEIPT_DISMISSED_STORAGE_KEY,
} from "./weeklyReceipt.logic";

const DismissedSchema = Schema.NullOr(Schema.String);
const dayRange = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function Row(props: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <>
      <dt className={MOCHA_MONO_LABEL}>{props.label}</dt>
      <dd className="min-w-0 text-xs text-foreground tabular-nums">{props.children}</dd>
    </>
  );
}

/** Last week, Monday to Sunday, from this week's Monday until dismissed for the week. */
export function MochaWeeklyReceipt(props: {
  readonly github: GithubFeed | null;
  readonly now: number;
}) {
  const [dismissed, setDismissed] = useLocalStorage(
    RECEIPT_DISMISSED_STORAGE_KEY,
    null,
    DismissedSchema,
  );
  const thisWeek = isoWeekKey(props.now);
  if (dismissed === thisWeek) return null;
  // Mounted only while shown, so older settled threads are read only for an open receipt.
  return <Receipt {...props} onDismiss={() => setDismissed(thisWeek)} />;
}

function Receipt(props: {
  readonly github: GithubFeed | null;
  readonly now: number;
  readonly onDismiss: () => void;
}) {
  const gt = useGT();
  const week = lastWeek(props.now);
  const held = useMochaHomeThreads();
  const older = useAtomValue(olderSettledShellsAtom);
  const cost = useWindowCost(makeWindow(7, week.sundayNoon));
  const receipt = deriveWeeklyReceipt(
    {
      settled: [
        ...held.map((thread) => ({
          key: thread.key,
          settledAt: thread.settledAt === null ? null : Date.parse(thread.settledAt),
        })),
        ...older.map(({ environmentId, shell }) => ({
          key: agentThreadOfShell(environmentId, shell).key,
          settledAt: shell.settledAt === null ? null : DateTime.toEpochMillis(shell.settledAt),
        })),
      ],
      active: [
        ...held.map(agentThreadOfHome),
        ...older.map(({ environmentId, shell }) => agentThreadOfShell(environmentId, shell)),
      ],
      github: props.github,
      cost,
    },
    week,
  );
  if (receipt === null) return null;
  const range = dayRange.formatRange(week.start, week.end - 1);
  const count = receipt.settled;
  const settled = gt`${plural({ count }, { one: part`${{ count }} thread`, other: part`${{ count }} threads` })}`;
  return (
    <section aria-labelledby="mocha-receipt" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-receipt">{gt`Last week · ${{ range }}`}</MochaSectionLabel>
        <button
          type="button"
          onClick={props.onDismiss}
          aria-label={gt`Dismiss last week's receipt`}
          className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION, MOCHA_FLUSH_END)}
        >
          <T>Dismiss</T>
        </button>
      </div>
      <dl
        data-mocha-sensitive=""
        className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-(--mocha-space-plate) gap-y-(--mocha-space-mark)"
      >
        <Row label={<T>Settled</T>}>{settled}</Row>
        {receipt.models.length > 0 ? (
          <Row label={<T>Active</T>}>
            <span className="flex flex-wrap gap-x-(--mocha-space-row)">
              {receipt.models.map(({ family, threads }) => (
                <span key={family} className="flex items-center gap-(--mocha-space-mark)">
                  <i
                    aria-hidden
                    className="size-1.5 rounded-xs"
                    style={{ backgroundColor: resolveSimModelHue(family) }}
                  />
                  {`${modelLabel({ family, model: gt`Other` })} ${threads}`}
                </span>
              ))}
            </span>
          </Row>
        ) : null}
        {receipt.cost !== null ? (
          <Row label={<T>Cost</T>}>{gt`${{ cost: formatUsd(receipt.cost) }} · API estimate`}</Row>
        ) : null}
        {receipt.contributions !== null ? (
          <Row label={<T>GitHub</T>}>
            {gt`${plural({ count: receipt.contributions }, { one: part`${{ count: receipt.contributions }} contribution`, other: part`${{ count: receipt.contributions }} contributions` })}`}
          </Row>
        ) : null}
        {receipt.releases !== null ? <Row label={<T>Releases</T>}>{receipt.releases}</Row> : null}
      </dl>
    </section>
  );
}
