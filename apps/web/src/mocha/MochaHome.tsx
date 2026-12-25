import "./mochaHome.css";

import { useAtomValue } from "@effect/atom-react";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { Button } from "../components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../components/ui/menu";
import { SidebarInset } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useMediaQuery } from "../hooks/useMediaQuery";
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
import { MochaBroadcastPill } from "./MochaBroadcastUi";
import { MochaClashes } from "./MochaClashes";
import { latestUndoable } from "./mochaDecided.logic";
import { MochaDecidedLog, useDecidedUndo } from "./MochaDecidedLog";
import { recordDecision, useDecidedLog } from "./mochaDecided";
import { MochaDecisionResult, useDecisionResult } from "./MochaDecisionResult";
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
  type NeedsYouSelection,
  NEEDS_YOU_SORTS,
  type MochaHomeThread,
  type NeedsYouItem,
  type NeedsYouSort,
  resolveSelection,
  stepQueue,
} from "./mochaHome.logic";
import {
  formatKeySpec,
  isMochaKeybindsOpen,
  matchesKeySpec,
  openMochaKeybinds,
  useMochaKeybinds,
} from "./mochaKeybinds";
import { type HomeSection, MochaMoreSections, useHomeSections } from "./MochaHomeSections";
import { MochaLinks } from "./MochaLinks";
import { MochaMailPeek } from "./MochaMailPeek";
import { startHomeVisit } from "./homeVisit";
import { NeedsYouCard } from "./MochaNeedsYouCard";
import { MochaGuidedReviewHost, MochaReviewTurnButton } from "./MochaGuidedReview";
import { MochaPlannerStrip } from "./MochaPlannerStrip";
import {
  MochaProjectCards,
  MochaReleaseBanner,
  useGithubFeed,
  useProjectCards,
} from "./MochaProjects";
import { MochaQuickLaunch, type QuickLaunchHandle } from "./MochaQuickLaunch";
import { openReminders, useReminders } from "./mochaReminders";
import { MochaScratch } from "./MochaScratch";
import { MochaSuggested } from "./MochaSuggested";
import {
  MOCHA_LABEL,
  MOCHA_LINK,
  MOCHA_PILL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { MochaToday } from "./MochaToday";
import { MochaWeeklyReceipt } from "./MochaWeeklyReceipt";
import { deriveQuotaMeterSnapshot } from "./quotaMeter.logic";
import { FloorPlan, type FloorPlanSpec } from "./FloorPlan";
import { clearThreadMute, setThreadMute } from "./threadMute";
import { MochaThreadBrief } from "./MochaThreadBrief";
import { MochaThreadRow, MochaThreadRows } from "./MochaThreadRow";
import { suggestedThreadKeys } from "./suggestions.logic";
import { remindAboutThread } from "./threadRemind";
import { useMochaConnected, useMochaHomeThreads, useOpenMochaThread } from "./useMochaHomeThreads";
import { useNeedsYouOrder } from "./useNeedsYouOrder";
import { useSuggestions } from "./useSuggestions";
import { findVaultProject } from "./vaultInbox.logic";
import { VaultInboxPanel } from "./VaultInboxPanel";
import { mochaBroadcastText } from "./mochaBroadcast";
import { isDialogOpen } from "./needsYouShared";
import { formatClock } from "./localTime.logic";

// Home's desk with its side padding: `max-w-6xl`, or one `max-w-3xl` column.
const DESK_WIDTH = 1152;
const COLUMN_WIDTH = 816;
const DESK_PADDING = 24;
const PLAN_OFFSET = 12;
const WIDE_GUTTER = 88;

/**
 * One room drawn just outside the desk, with corridors that leave through wide gutters. Every line
 * stays outside the text at any size; narrow windows keep the room alone.
 */
function planAround(desk: number, w: number, h: number): FloorPlanSpec {
  const isPhone = w < 640;
  const gutter = Math.max(0, (w - desk) / 2) + DESK_PADDING;
  // A phone's padding is 16px, so its line sits 8px out.
  const left = isPhone ? 8 : gutter - PLAN_OFFSET;
  const top = isPhone ? 8 : DESK_PADDING - PLAN_OFFSET;
  const right = w - left;
  const bottom = h - DESK_PADDING;
  const x = (px: number) => px / w;
  const y = (px: number) => px / h;
  const rooms = [[x(left), y(top), x(right - left), y(bottom - top)]] as const;
  if (gutter < WIDE_GUTTER) return { rooms, paths: [] };
  // From the top, so a card that opens does not move them.
  const down = (px: number) => Math.min(px / h, px / 900);
  return {
    rooms,
    paths: [
      [
        [x(right - 16), down(270)],
        [1.05, down(270)],
      ],
      [
        [x(left + 16), down(560)],
        [-0.05, down(560)],
      ],
    ],
    dots: [x(right + 20), down(380), x(left - 40), down(360)],
  };
}

const deskPlan = (w: number, h: number) => planAround(DESK_WIDTH, w, h);
const columnPlan = (w: number, h: number) => planAround(COLUMN_WIDTH, w, h);

const READY_TO_REVIEW_CAP = 5;
const RUNNING_CAP = 3;
/** How long an empty Home speaks of what the person just cleared. */
const CLEARED_MS = 60 * 60_000;

function SortMenu(props: {
  readonly sort: NeedsYouSort;
  readonly onSort: (sort: NeedsYouSort) => void;
}) {
  const gt = useGT();
  const names: Record<NeedsYouSort, string> = {
    priority: gt({ context: "sort order" })`Priority`,
    newest: gt({ context: "sort order" })`Newest`,
    oldest: gt({ context: "sort order" })`Oldest`,
  };
  return (
    <Menu>
      <MenuTrigger render={<button type="button" className={MOCHA_LINK} />}>
        {gt`Sort: ${{ order: names[props.sort] }}`}
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuRadioGroup
          value={props.sort}
          onValueChange={(next) => props.onSort(next as NeedsYouSort)}
        >
          {NEEDS_YOU_SORTS.map((sort) => (
            <MenuRadioItem key={sort} value={sort} closeOnClick>
              <span className="flex w-full items-center justify-between gap-(--mocha-space-body)">
                {names[sort]}
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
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

/** Stays in the header while Focus mode trims Home; a click brings the full view back. */
function MochaFocusPill() {
  const gt = useGT();
  return (
    <button
      type="button"
      data-mocha-focus-pill=""
      onClick={() => setMochaFocus(false)}
      aria-label={gt`Focus mode is on. Click to turn off.`}
      className={cn(MOCHA_PILL, "bg-foreground text-background")}
    >
      <T>Focus on</T>
    </button>
  );
}

/**
 * Answering a card or settling a row removes the control that had focus. T3 would then focus the nearest button, such
 * as Settle on the next card, so Enter would act there. Home itself takes the focus instead.
 */
const keepCardFocus = (home: HTMLElement | null) => {
  if (home === null) return;
  const onFocusOut = (event: FocusEvent) => {
    const lost = event.target;
    if (event.relatedTarget !== null || !(lost instanceof HTMLElement)) return;
    if (lost.closest("[data-mocha-card], [data-mocha-row]") === null) return;
    // Queued before T3's own recovery, which listens on the document.
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body || !document.hasFocus()) return;
      if (!lost.isConnected || lost.matches(":disabled")) home.focus({ preventScroll: true });
    });
  };
  home.addEventListener("focusout", onFocusOut);
  return () => home.removeEventListener("focusout", onFocusOut);
};

/** Whether the element it is put on holds anything, since a panel without data draws nothing. */
function useIsFilled() {
  const [isFilled, setIsFilled] = useState(false);
  const watch = (element: HTMLElement | null) => {
    if (element === null) return;
    const read = () => setIsFilled(element.childElementCount > 0);
    const observer = new MutationObserver(read);
    observer.observe(element, { childList: true });
    read();
    return () => {
      observer.disconnect();
      setIsFilled(false);
    };
  };
  return [isFilled, watch] as const;
}

const threadRefOf = (thread: MochaHomeThread) => ({
  environmentId: thread.environmentId,
  threadId: thread.threadId,
});

/** `/mocha`: what needs you first. A wide window puts what is done, runs or is suggested beside it. */
export function MochaHome(props: {
  readonly capture: boolean;
  /** The thread key of the Needs you card an alert opened Home for. */
  readonly card: string | null;
}) {
  const { capture } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const keybinds = useMochaKeybinds();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const threads = useMochaHomeThreads();
  const connected = useMochaConnected();
  const { sort, setSort, quotaKey } = useNeedsYouOrder(now);
  const sections = useHomeSections();
  const focus = useMochaFocus();
  // Focus mode mounts Needs you and Running alone, whatever Sections says.
  const shows = (section: HomeSection) =>
    focus ? section === "needs-you" : sections.shows(section);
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
  const [hasPanels, watchPanels] = useIsFilled();
  // Only beside panels that stay: a run that starts or ends must not change the page's columns.
  const isBeside = useMediaQuery("xl") && hasPanels;
  const captureRef = useRef<HTMLInputElement>(null);
  const launchRef = useRef<HTMLTextAreaElement>(null);
  const quickLaunch = useRef<QuickLaunchHandle>(null);
  // By key: the priority order moves cards on its own, and `a` must act on the card on screen.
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
  const [doneExpanded, setDoneExpanded] = useState(false);
  // The Done rows on screen: `j` and `k` carry on into them after the last card.
  const doneRows = focus
    ? []
    : doneExpanded
      ? readyToReview
      : readyToReview.slice(0, READY_TO_REVIEW_CAP);
  // Null while a card has the selection. Only a key press or a click moves it between the lists: a
  // stray `s` after the last card, or after the last Done row, must not settle one nobody picked.
  const [rawDoneSelection, setDoneSelection] = useState<NeedsYouSelection | null>(null);
  const isInDone =
    rawDoneSelection !== null && !cardLanded && !focus && needsYou.length + doneRows.length > 0;
  const doneSelection = isInDone
    ? resolveSelection(
        doneRows.map((item) => item.thread.key),
        rawDoneSelection,
      )
    : null;
  if (
    doneSelection?.key !== rawDoneSelection?.key ||
    doneSelection?.index !== rawDoneSelection?.index
  ) {
    setDoneSelection(doneSelection);
  }
  const selectedCard = isInDone ? undefined : needsYou[selected];
  /** By place in the one queue: every card, then every Done row. */
  const select = (index: number) => {
    const done = index - needsYou.length;
    if (done >= 0) {
      setDoneSelection({ key: doneRows[done]?.thread.key ?? null, index: done });
      return;
    }
    setDoneSelection(null);
    setSelection({ key: needsYou[index]?.thread.key ?? null, index });
  };
  const step = (delta: 1 | -1) => {
    const at =
      doneSelection === null
        ? needsYou.length > 0
          ? selected
          : null
        : doneRows.length > 0
          ? needsYou.length + doneSelection.index
          : null;
    select(stepQueue(at, delta, needsYou.length + doneRows.length));
  };
  const result = useDecisionResult({
    selected,
    listed: (key) => needsYou.some((item) => item.thread.key === key),
    now,
  });
  const batchGroups = useBatchGroups(needsYou);
  // A snapshot: approvals leave the live groups as they are sent, the dialog keeps its list.
  const [batch, setBatch] = useState<(typeof batchGroups)[number] | null>(null);
  const decided = useDecidedLog();
  const undoDecision = useDecidedUndo();
  const openBatch = () => {
    const key = selectedCard?.thread.key;
    const group =
      batchGroups.find((candidate) => candidate.members.some((m) => m.thread.key === key)) ??
      batchGroups[0];
    if (group !== undefined) setBatch(group);
  };

  const hasVault = findVaultProject(useProjects()) !== null;
  const focusCapture = () => {
    // The button is hidden without a vault, so only the shortcut and the palette land here.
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
  const openItem = ({ thread }: { thread: NeedsYouItem["thread"] }) => {
    if (openThread(threadRefOf(thread))) startHomeVisit(thread, now);
  };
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
    if (needsYou.length + doneRows.length === 0) return;
    const item =
      selectedCard ?? (doneSelection === null ? undefined : doneRows[doneSelection.index]);
    if (is(keybinds.next) || is("arrowdown")) {
      event.preventDefault();
      step(1);
    } else if (is(keybinds.prev) || is("arrowup")) {
      event.preventDefault();
      step(-1);
    } else if (is(keybinds.open) && item && !event.repeat) {
      // A focused button handles its own Enter.
      if (event.target instanceof HTMLElement && event.target.closest("button, a")) return;
      event.preventDefault();
      openItem(item);
    } else if (is(keybinds.mute) && selectedCard && !event.repeat) {
      event.preventDefault();
      toggleMute(selectedCard);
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

  const resultThread = threads.find((thread) => thread.key === result?.entry.threadKey);
  const resultRow =
    result === null ? null : (
      <MochaDecisionResult
        result={result}
        thread={resultThread}
        onOpen={() => {
          if (resultThread !== undefined) openItem({ thread: resultThread });
        }}
      />
    );

  // The finish line: Quick Launch comes straight after "Nothing needs you".
  const isAllClear =
    connected && !focus && needsYou.length === 0 && readyToReview.length === 0 && result === null;

  const lastDecidedAt = decided[0]?.at;
  const isFreshlyCleared =
    lastDecidedAt !== undefined && now - Date.parse(lastDecidedAt) < CLEARED_MS;

  const runningSection =
    running.length > 0 ? (
      <section aria-labelledby="mocha-running" className={MOCHA_SECTION}>
        <MochaSectionLabel id="mocha-running">
          {gt`Running · ${{ count: running.length }}`}
        </MochaSectionLabel>
        <MochaThreadRows cap={focus ? running.length : RUNNING_CAP}>
          {running.map((item) => (
            <MochaThreadRow
              key={item.thread.key}
              thread={item.thread}
              state={
                item.elapsedMinutes < 1
                  ? gt`started just now`
                  : gt`started ${{ time: formatWaiting(item.elapsedMinutes) }} ago`
              }
              onOpen={() => openItem(item)}
            />
          ))}
        </MochaThreadRows>
      </section>
    ) : null;
  const doneSection =
    readyToReview.length > 0 && !focus ? (
      <section aria-labelledby="mocha-done" className={MOCHA_SECTION}>
        <MochaSectionLabel id="mocha-done">
          {gt({
            context: "heading of the list of threads whose agent has finished",
          })`Done · ${{ count: readyToReview.length }}`}
        </MochaSectionLabel>
        <MochaThreadRows
          cap={READY_TO_REVIEW_CAP}
          expanded={doneExpanded}
          onExpandedChange={setDoneExpanded}
        >
          {readyToReview.map((item, index) => (
            <MochaThreadRow
              key={item.thread.key}
              thread={item.thread}
              stacked={isBeside}
              selected={doneSelection?.index === index}
              below={
                // Each brief streams its thread, so "Show more" must not add any.
                index < READY_TO_REVIEW_CAP ? (
                  <MochaThreadBrief thread={item.thread} place={index} />
                ) : null
              }
              state={
                item.finishedMinutes < 1
                  ? gt`finished just now`
                  : gt`finished ${{ time: formatWaiting(item.finishedMinutes) }} ago`
              }
              onOpen={() => openItem(item)}
            >
              <Button
                size="xs"
                variant="outline"
                onClick={() => settleItem(item)}
                aria-label={gt`Settle ${{ title: item.thread.title }}`}
              >
                <T>Settle</T>
              </Button>
              <MochaReviewTurnButton
                compact
                threadRef={threadRefOf(item.thread)}
                threadTitle={item.thread.title}
              />
            </MochaThreadRow>
          ))}
        </MochaThreadRows>
      </section>
    ) : null;
  const suggestedSection = sections.shows("suggested") ? (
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
  ) : null;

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
            <h1 className="text-sm font-medium">
              <T context="the home screen">Home</T>
            </h1>
            <MochaBroadcastPill />
            {focus ? <MochaFocusPill /> : null}
            <div
              data-mocha-meta=""
              className={cn(
                MOCHA_LABEL,
                "hidden min-w-0 items-center gap-(--mocha-space-plate) overflow-hidden whitespace-nowrap md:flex",
              )}
            >
              <span className="text-foreground">{formatClock(now)}</span>
              <ResetReadouts now={now} />
            </div>
            <div className="min-w-0 flex-1" />
            <MochaHomeControls
              sections={sections}
              now={now}
              onCapture={hasVault ? focusCapture : null}
            />
          </WorkspacePageHeader>

          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
            <div className="relative isolate min-h-full">
              <FloorPlan plan={hasPanels ? deskPlan : columnPlan} />
              <div
                className={cn(
                  "mx-auto grid max-w-6xl grid-cols-1 gap-x-8 gap-y-(--mocha-space-section) px-6 pt-6 pb-12 max-sm:px-4 max-sm:pt-4",
                  // One centred column while nothing stands beside it.
                  hasPanels
                    ? "xl:grid-cols-[minmax(0,1fr)_340px]"
                    : "*:mx-auto *:w-full *:max-w-3xl",
                )}
              >
                <div
                  data-mocha-column=""
                  className="grid min-w-0 grid-cols-1 content-start gap-(--mocha-space-section) self-start"
                >
                  {focus ? null : <MochaReleaseBanner github={github} now={now} />}
                  {shows("needs-you") ? (
                    <section aria-labelledby="mocha-needs-you" className={MOCHA_SECTION}>
                      <div className={MOCHA_SECTION_HEADER}>
                        <MochaSectionLabel id="mocha-needs-you">
                          {needsYou.length > 0
                            ? gt`Needs you · ${{ count: needsYou.length }}`
                            : connected
                              ? gt`Nothing needs you`
                              : gt`Connecting…`}
                        </MochaSectionLabel>
                        {needsYou.length > 1 ? (
                          <div className="flex items-center gap-(--mocha-space-plate)">
                            {batchGroups.length > 0 ? (
                              <button type="button" className={MOCHA_LINK} onClick={openBatch}>
                                {gt`Approve ${{ count: batchGroups[0]!.members.length }} alike`}
                              </button>
                            ) : null}
                            <SortMenu sort={sort} onSort={setSort} />
                          </div>
                        ) : null}
                      </div>
                      <div className="grid min-w-0 grid-cols-1 gap-(--mocha-space-body)">
                        {needsYou.map((item, index) => (
                          <Fragment key={item.thread.key}>
                            {result?.index === index ? resultRow : null}
                            <NeedsYouCard
                              item={item}
                              scrollTo={item.thread.key === props.card}
                              now={now}
                              selected={doneSelection === null && index === selected}
                              place={index}
                              onSelect={() => {
                                if (doneSelection !== null || index !== selected) select(index);
                              }}
                              onOpen={() => openItem(item)}
                              onSettle={() => settleItem(item)}
                              onToggleMute={() => toggleMute(item)}
                              onRemind={() => remindAboutThread(threadRefOf(item.thread))}
                            />
                          </Fragment>
                        ))}
                        {result !== null && result.index >= needsYou.length ? resultRow : null}
                        {needsYou.length === 0 && result === null && connected ? (
                          <p className="text-sm text-muted-foreground">
                            {isAllClear && isFreshlyCleared ? (
                              gt`Everything is answered and read. Press ${{ key: formatKeySpec(keybinds.launch) }} to start something new.`
                            ) : (
                              <T>
                                When an agent asks for approval, asks a question or fails, it shows
                                here.
                              </T>
                            )}
                          </p>
                        ) : null}
                      </div>
                    </section>
                  ) : null}

                  {focus ? null : <MochaClashes threads={threads} now={now} />}

                  {isBeside ? null : doneSection}

                  {isBeside || isAllClear ? null : runningSection}

                  {focus ? null : (
                    <MochaQuickLaunch
                      ref={quickLaunch}
                      inputRef={launchRef}
                      now={now}
                      connected={connected}
                    />
                  )}

                  {!isBeside && isAllClear ? runningSection : null}

                  {isBeside ? null : suggestedSection}

                  {shows("needs-you") ? (
                    <MochaDecidedLog
                      threads={threads}
                      now={now}
                      onUndo={(entry) => void undoDecision(entry)}
                    />
                  ) : null}

                  {shows("projects") ? (
                    <MochaProjectCards
                      cards={cards}
                      threads={threads}
                      now={now}
                      onOpen={(thread) => openItem({ thread })}
                    />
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

                  {focus ? null : <MochaMoreSections sections={sections} now={now} />}
                </div>

                {focus ? null : (
                  <aside className="grid min-w-0 grid-cols-1 content-start gap-(--mocha-space-section)">
                    {isBeside ? doneSection : null}
                    {isBeside ? runningSection : null}
                    {isBeside ? suggestedSection : null}
                    <div ref={watchPanels} className="contents">
                      {shows("planner") ? <MochaPlannerStrip github={github} now={now} /> : null}
                      {shows("receipt") ? <MochaWeeklyReceipt github={github} now={now} /> : null}
                      {shows("today") ? <MochaToday now={now} /> : null}
                      {shows("apps") ? <MochaAppDeck /> : null}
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
                    </div>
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
