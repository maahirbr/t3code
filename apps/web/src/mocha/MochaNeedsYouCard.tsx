import { part, plural, T, useGT } from "gt-react";
import { EllipsisIcon } from "lucide-react";
import { useEffect, useRef, type MouseEvent } from "react";

import { Button } from "../components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuShortcut,
  MenuTrigger,
} from "../components/ui/menu";
import { cn } from "../lib/utils";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { MochaDiffPeek } from "./MochaDiffPeek";
import { MochaHeldMark } from "./MochaHeldMark";
import { formatWaiting, modelLabel, type NeedsYouItem, type NeedsYouKind } from "./mochaHome.logic";
import { formatKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useNeedsYouActions } from "./MochaNeedsYouActions";
import { NeedsYouLines } from "./MochaNeedsYouContext";
import { MOCHA_LABEL, MOCHA_TITLE } from "./MochaSectionLabel";
import { ModelName } from "./MochaThreadRow";
import { mochaWaitStyle } from "./mochaWait";
import { CARD_ARM_MS } from "./needsYouShared";

function KindLabel({ kind }: { readonly kind: NeedsYouKind }) {
  const gt = useGT();
  switch (kind) {
    case "approval":
      return <T>Approval</T>;
    case "input":
      return <T>Question</T>;
    case "action":
      return gt({
        context: "thread status: the agent waits until the user does something outside the thread",
      })`Needs you`;
    case "request":
      return <T>Guest</T>;
    case "plan":
      return <T>Plan</T>;
    case "limited":
      return <T>Limit</T>;
    case "failed":
      return <T>Failed</T>;
  }
}

function useSince() {
  const gt = useGT();
  return (kind: NeedsYouKind, minutes: number): string => {
    if (kind === "failed" || kind === "limited") {
      if (minutes < 1) return gt`under 1 min ago`;
      if (minutes < 60) return gt`${{ count: minutes }} min ago`;
      return gt`${{ time: formatWaiting(minutes) }} ago`;
    }
    if (minutes < 1) return gt`waiting under 1 min`;
    if (minutes < 60) return gt`waiting ${{ count: minutes }} min`;
    return gt`waiting ${{ time: formatWaiting(minutes) }}`;
  };
}

/** What kind of answer it needs, in the level's colour, then where it runs and what it costs. */
function CardMeta({ item }: { readonly item: NeedsYouItem }) {
  const gt = useGT();
  const since = useSince();
  const { thread, cost } = item;
  return (
    <div
      className={cn(
        MOCHA_LABEL,
        "flex min-w-0 flex-wrap items-center gap-x-(--mocha-space-body) gap-y-(--mocha-space-mark)",
      )}
    >
      <span
        data-mocha-kind=""
        className="inline-flex shrink-0 items-center gap-(--mocha-space-mark) font-medium"
        style={{ color: item.hue }}
      >
        <i aria-hidden className="size-2 rounded-full bg-current" />
        <KindLabel kind={item.kind} />
      </span>
      {thread.projectName ? <span className="truncate">{thread.projectName}</span> : null}
      <ModelName thread={thread} />
      {thread.branch ? (
        <span className="max-w-48 truncate max-sm:hidden">
          <MochaBroadcastText text={thread.branch} />
        </span>
      ) : null}
      <span data-mocha-sensitive="">{since(item.kind, item.waitingMinutes)}</span>
      {cost.waiters > 0 ? (
        <span className="text-foreground">
          {gt`${plural(
            { count: cost.waiters },
            {
              one: part`${{ count: cost.waiters }} thread waits on this`,
              other: part`${{ count: cost.waiters }} threads wait on this`,
            },
          )}`}
        </span>
      ) : null}
      {cost.quotaOut ? (
        <span className="text-foreground">
          {gt`${{ model: modelLabel(thread) }} is out of quota`}
        </span>
      ) : null}
      {thread.muteLevel === null ? null : (
        <span>
          <T>Muted</T>
        </span>
      )}
    </div>
  );
}

function CardMenu(props: {
  readonly title: string;
  readonly muted: boolean;
  readonly onOpen: () => void;
  readonly onSettle: () => void;
  readonly onToggleMute: () => void;
  readonly onRemind: () => void;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`More for ${{ title: props.title }}`}
          />
        }
      >
        <EllipsisIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem onClick={props.onOpen}>
          <T>Open thread</T>
          <MenuShortcut className="pointer-coarse:hidden">
            {formatKeySpec(keybinds.open)}
          </MenuShortcut>
        </MenuItem>
        <MenuItem onClick={props.onSettle}>
          <T>Settle</T>
          <MenuItemDetail>
            <T>leaves Home, undo in Decided</T>
          </MenuItemDetail>
          <MenuShortcut className="pointer-coarse:hidden">
            {formatKeySpec(keybinds.settle)}
          </MenuShortcut>
        </MenuItem>
        <MenuItem onClick={props.onToggleMute}>
          {props.muted ? <T>Unmute</T> : <T>Mute until it needs me</T>}
          <MenuShortcut className="pointer-coarse:hidden">
            {formatKeySpec(keybinds.mute)}
          </MenuShortcut>
        </MenuItem>
        <MenuItem onClick={props.onRemind}>
          <T>Remind me</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

// Stable, so React calls it once, when the card an alert opened Home for mounts.
const scrollToCard = (card: HTMLElement | null) => card?.scrollIntoView({ block: "center" });

const isFootPress = (event: MouseEvent) =>
  event.target instanceof Element && event.target.closest("[data-mocha-card-foot]") !== null;

/**
 * Selecting a card can put Approve where the button that selected it was, so the foot takes no
 * press for the same beat as the card's keys. A new request on the card starts the beat again.
 */
function useFootArming(selected: boolean, waitingSince: string) {
  // Which request the beat runs for: a press before a new request is stamped never sends.
  const arming = useRef<{ readonly key: string | null; readonly since: number }>({
    key: null,
    since: 0,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stamps when these buttons came on screen, for the arm delay.
  useEffect(() => {
    if (selected) arming.current = { key: waitingSince, since: performance.now() };
  }, [selected, waitingSince]);
  return (event: MouseEvent) => {
    const { key, since } = arming.current;
    const isArmed = key === waitingSince && performance.now() - since >= CARD_ARM_MS;
    if (selected && !isArmed && isFootPress(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
}

/** One thread that waits on you. Only the selected card has a filled button. */
export function NeedsYouCard(props: {
  readonly item: NeedsYouItem;
  readonly scrollTo: boolean;
  readonly now: number;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onOpen: () => void;
  readonly onSettle: () => void;
  readonly onToggleMute: () => void;
  readonly onRemind: () => void;
}) {
  const { item, selected, onOpen } = props;
  const { thread } = item;
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const actions = useNeedsYouActions({ item, selected, onOpen, now: props.now });
  const holdEarlyPress = useFootArming(selected, thread.waitingSince);
  const select = (event: MouseEvent<HTMLElement>) => {
    // Review, Show plan and Answer leave with the resting card, and would take the focus along.
    if (!selected && isFootPress(event)) event.currentTarget.focus({ preventScroll: true });
    props.onSelect();
  };
  return (
    <article
      ref={props.scrollTo ? scrollToCard : undefined}
      data-mocha-card=""
      aria-current={selected ? "true" : undefined}
      style={mochaWaitStyle(item.waitingMinutes, item.hue)}
      tabIndex={-1}
      onClickCapture={holdEarlyPress}
      onClick={select}
      className={cn(
        "min-w-0 outline-none rounded-(--radius) border bg-card p-(--mocha-space-plate) transition-[border-color] duration-200",
        selected ? "border-foreground/50" : "border-transparent",
      )}
    >
      <div data-mocha-card-title="" className="flex min-w-0 items-center gap-(--mocha-space-row)">
        <button type="button" onClick={onOpen} className={cn(MOCHA_TITLE, "font-medium")}>
          <MochaBroadcastText text={thread.title} />
        </button>
        <MochaHeldMark threadRef={ref} onOpen={onOpen} />
        <span className="ml-auto flex">
          <CardMenu
            title={thread.title}
            muted={thread.muteLevel !== null}
            onOpen={onOpen}
            onSettle={props.onSettle}
            onToggleMute={props.onToggleMute}
            onRemind={props.onRemind}
          />
        </span>
      </div>
      <CardMeta item={item} />
      <NeedsYouLines thread={thread} kind={item.kind} selected={selected} />
      {selected ? <MochaDiffPeek threadRef={ref} /> : null}
      {actions}
    </article>
  );
}
