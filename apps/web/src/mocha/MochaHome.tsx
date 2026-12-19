import "./mochaHome.css";

import { useAtomValue } from "@effect/atom-react";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { SidebarInset } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import { useThreadActions } from "../hooks/useThreadActions";
import { planThreadUndo } from "@t3tools/client-runtime/state/thread-undo";
import { readThreadShell, useProjects } from "../state/entities";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { environmentPresentations } from "../state/presentation";
import { MacJobsPanel } from "./MacJobsPanel";
import { MochaActivity } from "./MochaActivity";
import { MochaAppDeck } from "./MochaAppDeck";
import { MochaBatchConfirm, useBatchGroups } from "./MochaBatchApprove";
import { MochaBroadcastPill, MochaBroadcastText } from "./MochaBroadcastUi";
import { latestUndoable } from "./mochaDecided.logic";
import { MochaDecidedLog, useDecidedUndo } from "./MochaDecidedLog";
import { recordDecision, useDecidedLog } from "./mochaDecided";
import { MochaDiffPeek } from "./MochaDiffPeek";
import { setMochaFocus, useMochaFocus } from "./mochaFocus";
import { MochaGoneQuiet } from "./MochaGoneQuiet";
import { MochaHomeControls } from "./MochaHomeControls";
import {
  deriveNeedsYou,
  deriveReadyToReview,
  deriveResetReadouts,
  deriveRunning,
  formatWaiting,
  isTypingTarget,
  modelLabel,
  moveSelection,
  NEEDS_YOU_SORT_STORAGE_KEY,
  type NeedsYouSelection,
  NEEDS_YOU_SORTS,
  type NeedsYouItem,
  type NeedsYouKind,
  type NeedsYouSort,
  quotaStatesKey,
  resolveSelection,
  type ReadyToReviewItem,
} from "./mochaHome.logic";
import {
  isMochaKeybindsOpen,
  matchesKeySpec,
  openMochaKeybinds,
  useMochaKeybinds,
} from "./mochaKeybinds";
import { type HomeSection, useHomeSections } from "./MochaHomeSections";
import { MochaLinks } from "./MochaLinks";
import { useMochaLook } from "./mochaLook";
import { MochaMailPeek } from "./MochaMailPeek";
import { useNeedsYouActions } from "./MochaNeedsYouActions";
import { MochaGuidedReviewHost, MochaReviewTurnButton } from "./MochaGuidedReview";
import { MochaHeldMark } from "./MochaHeldMark";
import { NeedsYouLines } from "./MochaNeedsYouContext";
import { MochaPlannerStrip } from "./MochaPlannerStrip";
import {
  MochaProjectCards,
  MochaReleaseBanner,
  RunLanes,
  useGithubFeed,
  useProjectCards,
} from "./MochaProjects";
import { MochaQuickLaunch, type QuickLaunchHandle } from "./MochaQuickLaunch";
import { openReminders, useReminders } from "./mochaReminders";
import { MochaScratch } from "./MochaScratch";
import { MochaSuggested } from "./MochaSuggested";
import {
  MOCHA_ACTION as ACTION,
  MOCHA_FLUSH_END as FLUSH_END,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_REVEAL,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { MochaToday } from "./MochaToday";
import { MochaWeeklyReceipt } from "./MochaWeeklyReceipt";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import { FloorPlan, type FloorPlanSpec } from "./FloorPlan";
import { clearThreadMute, setThreadMute } from "./threadMute";
import { HUE_INK } from "./threadStatusMark.logic";
import { mochaWaitStyle } from "./mochaWait";
import { suggestedThreadKeys } from "./suggestions.logic";
import { remindAboutThread } from "./threadRemind";
import { useMochaHomeThreads, useOpenMochaThread } from "./useMochaHomeThreads";
import { useSuggestions } from "./useSuggestions";
import { findVaultProject } from "./vaultInbox.logic";
import { VaultInboxPanel } from "./VaultInboxPanel";
import { mochaBroadcastText } from "./mochaBroadcast";
import { isDialogOpen } from "./needsYouShared";
import { formatClock } from "./localTime.logic";

// Home's desk: `max-w-6xl` centred, with the page's side padding and 24px above.
const DESK_WIDTH = 1152;
const DESK_PADDING = 24;
const PLAN_OFFSET = 12;
const WIDE_GUTTER = 88;

/**
 * One room drawn 12px outside the desk, with corridors that leave through the gutters. Every line
 * stays outside the text column at any size; narrow windows keep the room alone.
 */
function homePlan(w: number, h: number): FloorPlanSpec {
  const gutter = Math.max(0, (w - DESK_WIDTH) / 2) + DESK_PADDING;
  const left = gutter - PLAN_OFFSET;
  const right = w - left;
  const top = DESK_PADDING - PLAN_OFFSET;
  const bottom = h - DESK_PADDING;
  const x = (px: number) => px / w;
  const y = (px: number) => px / h;
  const room = [x(left), y(top), x(right - left), y(bottom - top)] as const;
  if (gutter < WIDE_GUTTER) return { rooms: [room], paths: [] };
  return {
    rooms: [room],
    paths: [
      [
        [x(right - 16), 0.3],
        [1.05, 0.3],
      ],
      [
        [x(left + 16), 0.62],
        [-0.05, 0.62],
      ],
    ],
    dots: [x(right + 20), 0.42, x(left - 40), 0.4],
    markers: [
      [x(left - 28), y(top + 12), "01"],
      [x(right + 12), y(top + 12), "02"],
    ],
  };
}

// The cost order needs only whether each quota lane is out, so Home skips every other provider push.
const quotaKeyAtom = Atom.family((now: number) =>
  Atom.make((get) =>
    quotaStatesKey(
      deriveResetReadouts(
        deriveQuotaMeterSnapshot(get(environmentPresentations.presentationsWithProvidersAtom), now)
          .lanes,
      ),
    ),
  ).pipe(Atom.setIdleTTL(0)),
);

const NeedsYouSortSchema = Schema.Literals(["cost", "urgent", "newest", "oldest"]);
const READY_TO_REVIEW_CAP = 5;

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

function KindTag({ kind, hue }: { readonly kind: NeedsYouKind; readonly hue: string }) {
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <span
      data-mocha-kind=""
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap",
        isMochaLook
          ? "rounded-xs px-1.5 py-0.5 font-mono text-2xs leading-3.75 tracking-wider uppercase"
          : "rounded-full px-2 py-0.5 text-xs",
      )}
      style={
        isMochaLook
          ? { backgroundColor: hue, color: HUE_INK }
          : { backgroundColor: `color-mix(in srgb, ${hue} 16%, transparent)`, color: hue }
      }
    >
      <KindLabel kind={kind} />
    </span>
  );
}

/** Mocha look card footer: a back tab that steps down on an S-shoulder, a front tab with one round corner. */
function CardFooter(props: {
  readonly left: ReactNode;
  readonly right: ReactNode;
  readonly hue: string;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  if (!isMochaLook) {
    return (
      <div className="mt-(--mocha-space-body) flex gap-(--mocha-space-plate) pb-(--mocha-space-body) text-xs text-muted-foreground">
        <span className="flex items-center gap-(--mocha-space-row)">
          <i aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: props.hue }} />
          {props.left}
        </span>
        <span className="min-w-0 truncate">{props.right}</span>
      </div>
    );
  }
  return (
    <div
      data-mocha-card-foot=""
      className={cn(
        "relative -mx-(--mocha-space-plate) mt-(--mocha-space-body) h-7.5",
        MOCHA_MONO_LABEL,
      )}
    >
      <svg aria-hidden className="absolute inset-y-0 left-0 h-full w-[202px] overflow-visible">
        <path d="M0 0.5H176C188 0.5 190 9.5 202 9.5" fill="none" stroke="var(--border)" />
        <path d="M0 8.5H164A8 8 0 0 1 172 16.5V30" fill="none" stroke="var(--border)" />
      </svg>
      <span
        aria-hidden
        data-mocha-card-tab=""
        className="absolute top-[9px] right-0 bottom-0 left-[202px] rounded-tr-lg border-t border-r border-border"
      />
      <span className="absolute top-3.25 left-(--mocha-space-plate) flex items-center gap-(--mocha-space-row) whitespace-nowrap">
        <i aria-hidden className="size-1.5 rounded-xs" style={{ backgroundColor: props.hue }} />
        {props.left}
      </span>
      <span className="absolute top-3.25 right-(--mocha-space-plate) left-[214px] truncate">
        {props.right}
      </span>
    </div>
  );
}

/** Why a card sits where it does: what it blocks, how long it waited, and whose quota it needs. */
function CostChip({ item }: { readonly item: NeedsYouItem }) {
  const gt = useGT();
  const parts = [
    item.cost.waiters > 0 ? gt`blocks ${{ count: item.cost.waiters }}` : null,
    formatWaiting(item.waitingMinutes),
    item.cost.quotaOut
      ? gt`${{ model: modelLabel(item.thread) }} out of quota`
      : modelLabel(item.thread),
  ].filter((part) => part !== null);
  return <span data-mocha-sensitive="">{parts.join(" · ")}</span>;
}

function NeedsYouCard(props: {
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
  const gt = useGT();
  const { thread, kind, hue } = props.item;
  const muted = thread.muteLevel !== null;
  const actions = useNeedsYouActions({
    item: props.item,
    selected: props.selected,
    onOpen: props.onOpen,
    now: props.now,
  });
  const route = [thread.branch, modelLabel(thread)].filter(Boolean).join(" · ");
  return (
    <article
      ref={props.scrollTo ? scrollToCard : undefined}
      data-mocha-card=""
      aria-current={props.selected ? "true" : undefined}
      style={mochaWaitStyle(props.item.waitingMinutes, hue)}
      onClick={props.onSelect}
      className={cn(
        "group/reveal min-w-0 rounded-(--radius) border bg-card px-(--mocha-space-plate) pt-(--mocha-space-plate) transition-[border-color] duration-200",
        props.selected ? "border-foreground/30" : "border-transparent",
      )}
    >
      {/* On a phone: the tag and Open, then the title on its own row, then the quiet actions. */}
      <div className="flex items-center gap-(--mocha-space-row) max-sm:flex-wrap">
        <KindTag kind={kind} hue={hue} />
        <div className="min-w-0 flex-1 max-sm:order-1 max-sm:basis-full">
          <div className="flex min-w-0 items-center gap-(--mocha-space-row)">
            <p className="min-w-0 truncate text-sm text-foreground">
              <MochaBroadcastText text={thread.title} />
            </p>
            <MochaHeldMark
              threadRef={{ environmentId: thread.environmentId, threadId: thread.threadId }}
              onOpen={props.onOpen}
            />
          </div>
          {thread.projectName ? (
            <p className={cn(MOCHA_MONO_LABEL, "mt-0.5 truncate")}>{thread.projectName}</p>
          ) : null}
        </div>
        {actions.headerButton}
        {/* A muted card keeps Muted in view: it is state, not only an action. */}
        <span
          className={cn(
            "flex items-center gap-(--mocha-space-mark) max-sm:order-2 max-sm:-ml-(--mocha-space-row) max-sm:basis-full",
            !props.selected && !muted && cn(MOCHA_REVEAL, "max-sm:hidden"),
          )}
        >
          <button
            type="button"
            onClick={props.onSettle}
            aria-keyshortcuts="s"
            aria-label={gt`Settle`}
            className={cn(MOCHA_MONO_LABEL, ACTION)}
          >
            <T>Settle</T>
          </button>
          <button
            type="button"
            onClick={props.onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? gt`Unmute` : gt`Mute until it needs me`}
            className={cn(MOCHA_MONO_LABEL, ACTION)}
          >
            {muted ? <T>Muted</T> : <T>Mute</T>}
          </button>
          <button
            type="button"
            onClick={props.onRemind}
            aria-label={gt`Remind me`}
            className={cn(MOCHA_MONO_LABEL, ACTION)}
          >
            <T context="verb, set a reminder">Remind</T>
          </button>
        </span>
        <button
          type="button"
          onClick={props.onOpen}
          data-mocha-key=""
          className={cn(
            MOCHA_MONO_LABEL,
            ACTION,
            "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground hover:opacity-90 max-sm:ml-auto",
          )}
        >
          <T>Open</T>
        </button>
      </div>
      <NeedsYouLines thread={thread} kind={kind} selected={props.selected} />
      {actions.body}
      <MochaDiffPeek
        threadRef={{ environmentId: thread.environmentId, threadId: thread.threadId }}
      />
      <CardFooter hue={hue} left={<CostChip item={props.item} />} right={`→ ${route}`} />
    </article>
  );
}

function SortLabel({ sort }: { readonly sort: NeedsYouSort }) {
  switch (sort) {
    case "cost":
      return <T>Cost</T>;
    case "urgent":
      return <T>Urgent</T>;
    case "newest":
      return <T>Newest</T>;
    case "oldest":
      return <T>Oldest</T>;
  }
}

function NeedsYouSortControl(props: {
  readonly sort: NeedsYouSort;
  readonly onSort: (sort: NeedsYouSort) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="radiogroup"
      aria-label={gt`Sort Needs you`}
      className={cn(
        MOCHA_MONO_LABEL,
        "flex items-center gap-(--mocha-space-mark) sm:gap-(--mocha-space-row)",
      )}
    >
      {NEEDS_YOU_SORTS.map((sort, index) => (
        <span
          key={sort}
          className="flex items-center gap-(--mocha-space-mark) sm:gap-(--mocha-space-row)"
        >
          {index > 0 ? <span aria-hidden>·</span> : null}
          <button
            type="button"
            role="radio"
            aria-checked={props.sort === sort}
            onClick={() => props.onSort(sort)}
            className={cn(
              "cursor-pointer rounded-sm uppercase outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
              props.sort === sort && "text-foreground",
            )}
          >
            <SortLabel sort={sort} />
          </button>
        </span>
      ))}
    </div>
  );
}

function ReadyToReviewRows(props: {
  readonly items: ReadonlyArray<ReadyToReviewItem>;
  readonly onOpen: (item: ReadyToReviewItem) => void;
  readonly onSettle: (item: ReadyToReviewItem) => void;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? props.items : props.items.slice(0, READY_TO_REVIEW_CAP);
  const hidden = props.items.length - shown.length;
  return (
    <>
      <ul className="grid grid-cols-[0.5rem_minmax(0,1fr)_auto_3.5rem_auto_auto_auto] items-baseline gap-x-(--mocha-space-row) gap-y-(--mocha-space-row)">
        {shown.map((item) => (
          <li key={item.thread.key} className="contents">
            <i
              aria-hidden
              className="size-2 self-center rounded-xs"
              style={{ backgroundColor: item.hue }}
            />
            <span className="flex min-w-0 items-baseline gap-(--mocha-space-row)">
              <button
                type="button"
                onClick={() => props.onOpen(item)}
                className="min-w-0 cursor-pointer truncate rounded-sm text-left text-sm text-foreground outline-none transition-colors duration-200 hover:text-foreground/80 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <MochaBroadcastText text={item.thread.title} />
              </button>
              <MochaHeldMark
                threadRef={{
                  environmentId: item.thread.environmentId,
                  threadId: item.thread.threadId,
                }}
                onOpen={() => props.onOpen(item)}
              />
            </span>
            <span className={cn(MOCHA_MONO_LABEL, "max-w-32 truncate")}>
              {item.thread.projectName ?? ""}
            </span>
            <span className={cn(MOCHA_MONO_LABEL, "text-right")}>
              {formatWaiting(item.finishedMinutes)}
            </span>
            <MochaReviewTurnButton
              compact
              threadRef={{
                environmentId: item.thread.environmentId,
                threadId: item.thread.threadId,
              }}
              threadTitle={item.thread.title}
              className={cn(MOCHA_MONO_LABEL, ACTION)}
            />
            <button
              type="button"
              onClick={() => props.onSettle(item)}
              aria-label={gt`Settle ${{ title: item.thread.title }}`}
              className={cn(MOCHA_MONO_LABEL, ACTION)}
            >
              <T>Settle</T>
            </button>
            <button
              type="button"
              onClick={() => props.onOpen(item)}
              aria-label={gt`Open ${{ title: item.thread.title }}`}
              className={cn(MOCHA_MONO_LABEL, ACTION, FLUSH_END)}
            >
              <T>Open</T>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={cn(MOCHA_MONO_LABEL, ACTION, "-ml-(--mocha-space-row) justify-self-start")}
        >
          {expanded ? <T>Show less</T> : gt`+ ${{ count: hidden }} more`}
        </button>
      ) : null}
    </>
  );
}

function ResetReadouts({ now }: { readonly now: number }) {
  const gt = useGT();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const readouts = deriveResetReadouts(deriveQuotaMeterSnapshot(presentations, now).lanes);
  return (
    <>
      {readouts.map((readout) => {
        const className = cn(
          "flex items-center gap-(--mocha-space-row)",
          readout.exhausted && "text-destructive",
        );
        const body = (
          <>
            <i
              aria-hidden
              className="size-1.5 rounded-xs"
              style={{ backgroundColor: readout.hue }}
            />
            {readout.exhausted
              ? gt`${{ name: readout.name }} out · ${{ reset: readout.resetLabel ?? "" }}`
              : gt`${{ name: readout.name }} ${{ percent: readout.usedPercent }}%`}
          </>
        );
        // A lane with quota left shows one figure; the sidebar meter carries its reset time.
        return (
          <span key={readout.name} data-mocha-sensitive="" className={className}>
            {body}
          </span>
        );
      })}
    </>
  );
}

/** Header pill while Focus mode trims Home; a click brings the full view back. */
function MochaFocusPill() {
  const gt = useGT();
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <button
      type="button"
      data-mocha-focus-pill=""
      onClick={() => setMochaFocus(false)}
      aria-label={gt`Focus mode is on. Click to turn off.`}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 bg-foreground font-mono text-2xs leading-3.75 font-medium tracking-wider whitespace-nowrap text-background uppercase outline-none transition-opacity duration-150 hover:opacity-85 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring [-webkit-app-region:no-drag]",
        isMochaLook ? "rounded-xs px-1.5 py-0.5" : "rounded-full px-2 py-0.5",
      )}
    >
      <i
        aria-hidden
        className={cn("size-1.5 bg-current", isMochaLook ? "rounded-none" : "rounded-full")}
      />
      <T>FOCUS</T>
    </button>
  );
}

// Stable, so React calls it once, when the card an alert opened Home for mounts.
const scrollToCard = (card: HTMLElement | null) => card?.scrollIntoView({ block: "center" });

/**
 * Answering a card removes the control that had focus. T3 would then focus the nearest button, such
 * as Settle on the next card, so Enter would act there. Home itself takes the focus instead.
 */
const keepCardFocus = (home: HTMLElement | null) => {
  if (home === null) return;
  const onFocusOut = (event: FocusEvent) => {
    const lost = event.target;
    if (event.relatedTarget !== null || !(lost instanceof HTMLElement)) return;
    if (lost.closest("[data-mocha-card]") === null) return;
    // Queued before T3's own recovery, which listens on the document.
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body || !document.hasFocus()) return;
      if (!lost.isConnected || lost.matches(":disabled")) home.focus({ preventScroll: true });
    });
  };
  home.addEventListener("focusout", onFocusOut);
  return () => home.removeEventListener("focusout", onFocusOut);
};

/** `/mocha`: what needs you first, then what runs, then today's count, with the vault beside it. */
export function MochaHome(props: {
  readonly capture: boolean;
  /** The thread key of the Needs you card an alert opened Home for. */
  readonly card: string | null;
}) {
  const { capture } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const look = useMochaLook();
  const isMochaLook = look === "mocha";
  const keybinds = useMochaKeybinds();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const threads = useMochaHomeThreads();
  const [sort, setSort] = useLocalStorage(NEEDS_YOU_SORT_STORAGE_KEY, "cost", NeedsYouSortSchema);
  const sections = useHomeSections();
  const focus = useMochaFocus();
  // Focus mode mounts Needs you and Running alone, whatever Sections says.
  const shows = (section: HomeSection) =>
    focus ? section === "needs-you" : sections.shows(section);
  const quotaKey = useAtomValue(quotaKeyAtom(now));
  const needsYou = shows("needs-you") ? deriveNeedsYou(threads, now, sort, quotaKey) : [];
  const readyToReview = deriveReadyToReview(threads, now);
  const { settleThread } = useThreadActions();
  const running = deriveRunning(threads, now);
  const github = useGithubFeed();
  const cards = useProjectCards({ shown: shows("projects"), threads, github, now });
  const { reminders } = useReminders();
  const suggestions = useSuggestions({
    mode: !sections.shows("suggested") ? "off" : focus ? "reminders" : "all",
    now,
    threads,
    reminders,
    cards,
    quotaKey,
  });
  const openThread = useOpenMochaThread();
  const captureRef = useRef<HTMLInputElement>(null);
  const launchRef = useRef<HTMLTextAreaElement>(null);
  const quickLaunch = useRef<QuickLaunchHandle>(null);
  // By key: the cost order moves cards on its own, and `a` must act on the card on screen.
  const [rawSelection, setSelection] = useState<NeedsYouSelection>({
    key: null,
    index: 0,
  });
  const cardLanded = needsYou.some((item) => item.thread.key === props.card);
  const selection = resolveSelection(
    needsYou.map((item) => item.thread.key),
    // Once it is listed, not on mount: Home may be open already, or still loading its threads.
    cardLanded ? { ...rawSelection, key: props.card } : rawSelection,
  );
  if (selection.key !== rawSelection.key || selection.index !== rawSelection.index) {
    setSelection(selection);
  }
  const selected = selection.index;
  const select = (index: number) =>
    setSelection({ key: needsYou[index]?.thread.key ?? null, index });
  const batchGroups = useBatchGroups(needsYou);
  // A snapshot: approvals leave the live groups as they are sent, the dialog keeps its list.
  const [batch, setBatch] = useState<(typeof batchGroups)[number] | null>(null);
  const decided = useDecidedLog();
  const undoDecision = useDecidedUndo();
  const openBatch = () => {
    const key = needsYou[selected]?.thread.key;
    const group =
      batchGroups.find((candidate) => candidate.members.some((m) => m.thread.key === key)) ??
      batchGroups[0];
    if (group !== undefined) setBatch(group);
  };

  const hasVault = findVaultProject(useProjects()) !== null;
  const focusCapture = () => {
    if (!hasVault) {
      toastManager.add({
        type: "info",
        title: gt`Inbox needs your Obsidian vault`,
        description: gt`Add the folder named Obsidian Vault as a project, then try again.`,
      });
      return;
    }
    if (shows("vault")) {
      captureRef.current?.focus();
      return;
    }
    // Asking for the capture field brings a hidden Vault back; focus waits for it to mount.
    setMochaFocus(false);
    sections.setShown("vault", true);
    requestAnimationFrame(() => captureRef.current?.focus());
  };
  // Both need Quick Launch, which Focus takes off the page.
  const focusLaunch = () => {
    setMochaFocus(false);
    requestAnimationFrame(() => launchRef.current?.focus());
  };
  const draftForChat = (text: string) => {
    setMochaFocus(false);
    requestAnimationFrame(() => quickLaunch.current?.draftForChat(text));
  };
  const openItem = (item: { thread: NeedsYouItem["thread"] }) =>
    openThread({ environmentId: item.thread.environmentId, threadId: item.thread.threadId });
  const settleItem = (item: { thread: NeedsYouItem["thread"] }) => {
    void (async () => {
      const ref = { environmentId: item.thread.environmentId, threadId: item.thread.threadId };
      const plan = planThreadUndo("settle", readThreadShell(ref));
      const result = await settleThread(ref);
      if (result._tag === "Success") {
        const settledAt = readThreadShell(ref)?.settledAt ?? null;
        recordDecision(ref, {
          kind: "settle",
          decision: "settled",
          undoPlan: { type: "thread", plan, ...(settledAt === null ? {} : { settledAt }) },
        });
      }
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add({
          type: "error",
          title: gt`Failed to settle thread`,
          description: mochaBroadcastText(item.thread.title),
        });
      }
    })();
  };
  const toggleMute = (item: NeedsYouItem) => {
    const ref = { environmentId: item.thread.environmentId, threadId: item.thread.threadId };
    const level = item.thread.muteLevel;
    if (level === null) {
      setThreadMute(ref, "until-needs-me");
      recordDecision(ref, {
        kind: "mute",
        decision: "muted",
        undoPlan: { type: "unmute", level: "until-needs-me" },
      });
    } else {
      clearThreadMute(ref);
      recordDecision(ref, { kind: "mute", decision: "unmuted", undoPlan: { type: "mute", level } });
    }
  };

  const onTriageKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isMochaKeybindsOpen()) return;
    if (isTypingTarget(event.target) || isCommandPaletteOpen()) return;
    // A dialog's keys are its own, even with focus on <body>: `s` or `m` must not act behind it.
    if (isDialogOpen()) return;
    const is = (spec: string) => matchesKeySpec(event, spec);
    // Focus is for staying put: a stray bare key must not pull the eye to Capture or end Focus.
    const bare = (spec: string) => !/(^|\+)(mod|ctrl|alt)\+/.test(spec);
    if (focus && [keybinds.capture, keybinds.launch].some((spec) => bare(spec) && is(spec))) return;
    if (is(keybinds.help)) {
      event.preventDefault();
      openMochaKeybinds();
      return;
    }
    if (is(keybinds.capture)) {
      event.preventDefault();
      focusCapture();
      return;
    }
    if (is(keybinds.launch)) {
      event.preventDefault();
      focusLaunch();
      return;
    }
    if (is(keybinds.remind)) {
      if (event.repeat) return;
      event.preventDefault();
      openReminders();
      return;
    }
    if (is(keybinds.undo)) {
      if (event.repeat) return;
      const entry = latestUndoable(decided);
      if (entry === null) return;
      event.preventDefault();
      void undoDecision(entry);
      return;
    }
    if (is(keybinds.batchApprove) && batchGroups.length > 0) {
      event.preventDefault();
      openBatch();
      return;
    }
    const count = needsYou.length;
    if (count === 0) return;
    const item = needsYou[selected];
    if (is(keybinds.next) || is("arrowdown")) {
      event.preventDefault();
      select(moveSelection(selected, 1, count));
    } else if (is(keybinds.prev) || is("arrowup")) {
      event.preventDefault();
      select(moveSelection(selected, -1, count));
    } else if (is(keybinds.open) && item) {
      // A focused button handles its own Enter.
      if (event.target instanceof HTMLElement && event.target.closest("button, a")) return;
      event.preventDefault();
      openItem(item);
    } else if (is(keybinds.mute) && item && !event.repeat) {
      event.preventDefault();
      toggleMute(item);
    } else if (is(keybinds.settle) && item && !event.repeat) {
      event.preventDefault();
      settleItem(item);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Triage keys are a window listener, live only while Home is mounted.
  useEffect(() => {
    window.addEventListener("keydown", onTriageKey);
    return () => window.removeEventListener("keydown", onTriageKey);
  }, []);

  const onCaptureRequest = useEffectEvent(focusCapture);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- `?capture` is a one-shot request to focus the capture field; the param is dropped once it lands.
  useEffect(() => {
    if (!capture) return;
    onCaptureRequest();
    void navigate({ to: "/mocha", search: {}, replace: true });
  }, [capture, navigate]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- `?card` is one-shot too: left in the URL, the page would jump again each time that card mounts.
  useEffect(() => {
    if (cardLanded) void navigate({ to: "/mocha", search: {}, replace: true });
  }, [cardLanded, navigate]);

  return (
    <MochaGuidedReviewHost>
      <SidebarInset
        {...workspaceAreaProps("mocha-home", 1)}
        className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
      >
        <div
          ref={keepCardFocus}
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col bg-background outline-none"
        >
          <WorkspacePageHeader electron={isElectron} className="bg-background">
            <h1
              className={
                isMochaLook
                  ? cn(MOCHA_MONO_LABEL, "truncate text-foreground sm:shrink-0")
                  : "text-sm font-medium"
              }
            >
              {isMochaLook ? gt`[ Mocha // Home ]` : <T>Mocha Home</T>}
            </h1>
            <MochaBroadcastPill />
            {focus ? <MochaFocusPill /> : null}
            <div
              className={cn(
                MOCHA_MONO_LABEL,
                "hidden min-w-0 items-center gap-(--mocha-space-plate) overflow-hidden whitespace-nowrap md:flex",
              )}
            >
              <span className="text-foreground">{formatClock(now)}</span>
              <ResetReadouts now={now} />
            </div>
            <div className="min-w-0 flex-1" />
            <MochaHomeControls sections={sections} now={now} onCapture={focusCapture} />
          </WorkspacePageHeader>

          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
            <div className="relative isolate min-h-full">
              <FloorPlan plan={homePlan} />
              <div
                className={cn(
                  "mx-auto grid max-w-6xl grid-cols-1 gap-x-8 gap-y-(--mocha-space-section) px-6 pt-6 pb-12",
                  !focus && "xl:grid-cols-[minmax(0,1fr)_340px]",
                )}
              >
                {focus ? null : (
                  <div className="grid min-w-0 gap-(--mocha-space-body) xl:col-span-2">
                    <MochaReleaseBanner github={github} now={now} />
                    <MochaQuickLaunch ref={quickLaunch} inputRef={launchRef} now={now} />
                  </div>
                )}
                {shows("planner") ? (
                  <div className="min-w-0 xl:col-span-2">
                    <MochaPlannerStrip github={github} now={now} />
                  </div>
                ) : null}
                <div className="grid min-w-0 grid-cols-1 content-start gap-(--mocha-space-section)">
                  {shows("needs-you") ? (
                    <section aria-labelledby="mocha-needs-you" className={MOCHA_SECTION}>
                      {needsYou.length === 0 ? (
                        <MochaSectionLabel id="mocha-needs-you">
                          {gt`All clear · ${{ count: running.length }} running`}
                        </MochaSectionLabel>
                      ) : (
                        <>
                          <div className={MOCHA_SECTION_HEADER}>
                            <MochaSectionLabel id="mocha-needs-you">
                              {gt`Needs you · ${{ count: needsYou.length }}`}
                            </MochaSectionLabel>
                            {batchGroups.length > 0 ? (
                              <button
                                type="button"
                                className={cn(MOCHA_MONO_LABEL, ACTION, "ml-auto")}
                                onClick={openBatch}
                              >
                                {gt`Approve alike · ${{ count: batchGroups[0]!.members.length }}`}
                              </button>
                            ) : null}
                            <NeedsYouSortControl sort={sort} onSort={setSort} />
                          </div>
                          <div className="grid grid-cols-1 gap-(--mocha-space-plate)">
                            {needsYou.map((item, index) => (
                              <NeedsYouCard
                                key={item.thread.key}
                                item={item}
                                scrollTo={item.thread.key === props.card}
                                now={now}
                                selected={index === selected}
                                onSelect={() => {
                                  if (index !== selected) select(index);
                                }}
                                onOpen={() => openItem(item)}
                                onSettle={() => settleItem(item)}
                                onToggleMute={() => toggleMute(item)}
                                onRemind={() =>
                                  remindAboutThread({
                                    environmentId: item.thread.environmentId,
                                    threadId: item.thread.threadId,
                                  })
                                }
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </section>
                  ) : null}

                  {sections.shows("suggested") ? (
                    <MochaSuggested
                      suggestions={suggestions}
                      reminders={reminders}
                      now={now}
                      actions={{
                        openThread: (thread) => openItem({ thread }),
                        draftForChat,
                        focusLaunch,
                      }}
                    />
                  ) : null}

                  {shows("needs-you") ? (
                    <MochaDecidedLog
                      threads={threads}
                      now={now}
                      onUndo={(entry) => void undoDecision(entry)}
                    />
                  ) : null}

                  {focus ? (
                    <section aria-labelledby="mocha-running" className={MOCHA_SECTION}>
                      <MochaSectionLabel id="mocha-running">
                        {running.length === 0
                          ? gt`Nothing running`
                          : gt`Running · ${{ count: running.length }}`}
                      </MochaSectionLabel>
                      {running.length > 0 ? (
                        <RunLanes items={running} onOpen={(thread) => openItem({ thread })} />
                      ) : null}
                    </section>
                  ) : null}

                  {shows("projects") ? (
                    <MochaProjectCards
                      cards={cards}
                      threads={threads}
                      now={now}
                      onOpen={(thread) => openItem({ thread })}
                    />
                  ) : null}

                  {readyToReview.length > 0 && !focus ? (
                    <section aria-labelledby="mocha-ready" className={MOCHA_SECTION}>
                      <MochaSectionLabel id="mocha-ready">
                        {gt`Ready to review · ${{ count: readyToReview.length }}`}
                      </MochaSectionLabel>
                      <ReadyToReviewRows
                        items={readyToReview}
                        onOpen={openItem}
                        onSettle={settleItem}
                      />
                    </section>
                  ) : null}

                  {shows("gone-quiet") ? (
                    <MochaGoneQuiet
                      threads={threads}
                      now={now}
                      except={suggestedThreadKeys(suggestions)}
                      onResume={(thread) => openItem({ thread })}
                      onSettle={(thread) => settleItem({ thread })}
                    />
                  ) : null}

                  {shows("activity") ? (
                    <MochaActivity
                      id="mocha-activity"
                      contributions={github?.contributions ?? null}
                    />
                  ) : null}
                </div>

                {focus ? null : (
                  <aside className="grid min-w-0 grid-cols-1 content-start gap-(--mocha-space-section)">
                    {shows("receipt") ? <MochaWeeklyReceipt github={github} now={now} /> : null}
                    {shows("today") ? <MochaToday now={now} /> : null}
                    <MochaAppDeck />
                    {shows("vault") ? <VaultInboxPanel inputRef={captureRef} now={now} /> : null}
                    {shows("links") ? <MochaLinks /> : null}
                    {shows("scratch") ? (
                      <MochaScratch
                        onSendToChat={(text) => quickLaunch.current?.draftForChat(text)}
                        onRemind={(text) => openReminders({ thread: null, text })}
                      />
                    ) : null}
                    {shows("mail") ? <MochaMailPeek /> : null}
                    <MacJobsPanel now={now} />
                  </aside>
                )}
              </div>
            </div>
          </div>
        </div>
      </SidebarInset>
      <MochaBatchConfirm group={batch} onClose={() => setBatch(null)} />
    </MochaGuidedReviewHost>
  );
}
