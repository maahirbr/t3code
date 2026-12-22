import type { ReactNode } from "react";
import { useState } from "react";
import { T, useGT } from "gt-react";

import { cn } from "../lib/utils";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MochaHeldMark } from "./MochaHeldMark";
import { modelLabel, type MochaHomeThread } from "./mochaHome.logic";
import { MOCHA_LABEL, MOCHA_LINK, MOCHA_TITLE } from "./MochaSectionLabel";
import { resolveModelHue } from "./threadStatusMark.logic";

/** A model's name beside its colour, the one place the colour means the model. */
export function ModelName({ thread }: { readonly thread: MochaHomeThread }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-(--mocha-space-mark)">
      <i
        aria-hidden
        className="size-1.5 rounded-xs"
        style={{ backgroundColor: resolveModelHue(thread.family) }}
      />
      {modelLabel(thread)}
    </span>
  );
}

/** One thread in a Home list: its title opens it, and the line under it says where it stands. */
export function MochaThreadRow(props: {
  readonly thread: MochaHomeThread;
  /** What happened and when, after the project and the model. */
  readonly state: string;
  readonly onOpen: () => void;
  readonly children?: ReactNode;
  /** What the thread said last, above the buttons on a phone. */
  readonly below?: ReactNode;
  /** The buttons go under the text, for a narrow column. */
  readonly stacked?: boolean;
}) {
  const { thread } = props;
  return (
    <li
      className={cn(
        "flex min-w-0 gap-(--mocha-space-body) px-(--mocha-space-plate) py-(--mocha-space-row) max-sm:flex-col max-sm:items-stretch max-sm:pointer-fine:gap-(--mocha-space-row)",
        props.stacked
          ? "flex-col items-stretch gap-(--mocha-space-row)"
          : props.below
            ? "items-start"
            : "items-center",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-(--mocha-space-row)">
          <button type="button" onClick={props.onOpen} className={MOCHA_TITLE}>
            <MochaBroadcastText text={thread.title} />
          </button>
          <MochaHeldMark
            threadRef={{ environmentId: thread.environmentId, threadId: thread.threadId }}
            onOpen={props.onOpen}
          />
        </div>
        <p
          data-mocha-meta=""
          className={cn(
            MOCHA_LABEL,
            "flex min-w-0 items-center gap-(--mocha-space-body) whitespace-nowrap",
          )}
        >
          {thread.projectName ? (
            <span className="shrink-99 truncate">{thread.projectName}</span>
          ) : null}
          <ModelName thread={thread} />
          <span className="truncate">{props.state}</span>
        </p>
        {props.below}
      </div>
      {props.children ? (
        <div
          className={cn(
            "flex shrink-0 items-center gap-(--mocha-space-row) max-sm:*:flex-1 pointer-coarse:*:h-9",
            props.stacked && "justify-end",
          )}
        >
          {props.children}
        </div>
      ) : null}
    </li>
  );
}

/** The rows on one panel, cut at `cap` until the person asks for the rest. */
export function MochaThreadRows(props: {
  readonly cap: number;
  readonly children: ReadonlyArray<ReactNode>;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? props.children : props.children.slice(0, props.cap);
  const hidden = props.children.length - shown.length;
  return (
    <>
      <ul className="grid min-w-0 grid-cols-1 rounded-(--radius) bg-card py-(--mocha-space-mark)">
        {shown}
      </ul>
      {hidden > 0 || (expanded && props.children.length > props.cap) ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={cn(MOCHA_LINK, "justify-self-start")}
        >
          {expanded ? <T>Show less</T> : gt`Show ${{ count: hidden }} more`}
        </button>
      ) : null}
    </>
  );
}
