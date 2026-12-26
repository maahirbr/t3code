import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { Button } from "../components/ui/button";
import { Kbd } from "../components/ui/kbd";
import { useNowMinute } from "../hooks/useNowMinute";
import { isTerminalFocused } from "../lib/terminalFocus";
import { cn } from "../lib/utils";
import { endHomeVisit, moveHomeVisit, startHomeVisit, useHomeVisit } from "./homeVisit";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { useMochaFocus } from "./mochaFocus";
import {
  deriveNeedsYou,
  deriveReadyToReview,
  type HomeVisit,
  isParked,
  isVisitOver,
} from "./mochaHome.logic";
import {
  formatKeySpec,
  isMochaKeybindsOpen,
  matchesKeySpec,
  useMochaKeybinds,
} from "./mochaKeybinds";
import { MOCHA_LABEL, MOCHA_LINK } from "./MochaSectionLabel";
import { isDialogOpen } from "./needsYouShared";
import { KindLabel } from "./NeedsYouKindLabel";
import { useMochaHomeThreads, useOpenMochaThread } from "./useMochaHomeThreads";
import { useNeedsYouOrder } from "./useNeedsYouOrder";

/**
 * Over the composer of a thread opened from Home, once it wants nothing more: the next thread in
 * Home's order, and the way back. It only offers; nothing opens until the person asks.
 */
export function MochaNextBar({ threadRef }: { readonly threadRef: ScopedThreadRef | null }) {
  const visit = useHomeVisit();
  if (visit === null || threadRef === null) return null;
  return <NextBar visit={visit} threadKey={scopedThreadKey(threadRef)} />;
}

function NextBar({ visit, threadKey }: { readonly visit: HomeVisit; readonly threadKey: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const keybinds = useMochaKeybinds();
  const openThread = useOpenMochaThread();
  const focus = useMochaFocus();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const threads = useMochaHomeThreads();
  const { sort, quotaKey } = useNeedsYouOrder(now);

  const shownKey = useRef<string | null>(null);
  const onThreadChange = useEffectEvent((openKey: string) => {
    const previousKey = shownKey.current;
    shownKey.current = openKey;
    if (visit.key === openKey) return;
    const left = threads.find((thread) => thread.key === visit.key);
    const here = threads.find((thread) => thread.key === openKey);
    // Settling or snoozing the open thread makes T3 open another one, straight from this chat. Any
    // other move is the person's.
    const isMovedByT3 = previousKey === visit.key && (left === undefined || isParked(left, now));
    if (here !== undefined && isMovedByT3) moveHomeVisit(here);
    else endHomeVisit();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The visit outlives this chat, and only a change of the open thread moves or ends it.
  useEffect(() => {
    onThreadChange(threadKey);
  }, [threadKey]);

  const isOver =
    visit.key === threadKey &&
    isVisitOver(
      visit,
      threads.find((thread) => thread.key === threadKey),
      now,
    );
  const waiting = deriveNeedsYou(threads, now, sort, quotaKey).filter(
    (item) => item.thread.key !== threadKey,
  );
  // Focus mode keeps Done off Home, so it stays out of here too.
  const done = focus
    ? []
    : deriveReadyToReview(threads, now).filter((item) => item.thread.key !== threadKey);
  const next = waiting[0] ?? done[0];
  const left = waiting.length + done.length;

  const openNext = () => {
    if (next === undefined) return;
    const { thread } = next;
    if (openThread({ environmentId: thread.environmentId, threadId: thread.threadId })) {
      startHomeVisit(thread, now);
    }
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!isOver || event.defaultPrevented || event.repeat) return;
    if (!matchesKeySpec(event, keybinds.nextThread)) return;
    if (isMochaKeybindsOpen() || isCommandPaletteOpen() || isTerminalFocused() || isDialogOpen())
      return;
    event.preventDefault();
    if (next === undefined) void navigate({ to: "/mocha" });
    else openNext();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The bar's shortcut is a window listener, live only during a visit.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!isOver) return null;
  const hint = <Kbd>{formatKeySpec(keybinds.nextThread)}</Kbd>;
  return (
    <section
      aria-label={gt`Next thread from Home`}
      className="mb-2 flex min-w-0 items-center gap-(--mocha-space-body) rounded-(--radius) border bg-card py-(--mocha-space-row) pr-(--mocha-space-row) pl-(--mocha-space-plate)"
    >
      {next === undefined ? (
        <p className="min-w-0 flex-1 truncate text-sm">
          <T>Nothing else needs you</T>
        </p>
      ) : (
        <>
          <p className="min-w-0 flex-1 truncate text-sm">
            <MochaBroadcastText text={next.thread.title} />
          </p>
          <p
            className={cn(
              MOCHA_LABEL,
              "flex shrink-0 items-center gap-(--mocha-space-body) max-sm:hidden",
            )}
          >
            {"kind" in next ? (
              <KindLabel kind={next.kind} />
            ) : (
              <T context="thread status: the agent has finished">Done</T>
            )}
            <span>{gt`${{ count: left }} left`}</span>
          </p>
        </>
      )}
      <button type="button" className={MOCHA_LINK} onClick={endHomeVisit}>
        <T>Dismiss</T>
      </button>
      {next === undefined ? null : (
        <button
          type="button"
          className={MOCHA_LINK}
          onClick={() => void navigate({ to: "/mocha" })}
        >
          <T context="the home screen">Home</T>
        </button>
      )}
      <Button
        size="xs"
        variant="outline"
        onClick={next === undefined ? () => void navigate({ to: "/mocha" }) : openNext}
      >
        {next === undefined ? <T context="the home screen">Home</T> : <T>Next</T>}
        {hint}
      </Button>
    </section>
  );
}
