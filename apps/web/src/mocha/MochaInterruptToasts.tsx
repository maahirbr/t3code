import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { useClientSettings } from "../hooks/useSettings";
import { dispatchSnapShotComposerFocus } from "../lib/desktopSnapShot";
import { cn } from "../lib/utils";
import { revealThreadPopout, useThreadPopout } from "../threadPopoutStore";
import { useMochaBroadcastText } from "./mochaBroadcast";
import type { MochaHomeThread, NeedsYouKind } from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import {
  dropMochaInterrupts,
  leaveMochaInterrupt,
  readMochaInterrupts,
  setMochaInterruptsExpanded,
  useMochaInterrupts,
} from "./mochaNotify";
import {
  liveInterrupts,
  previewShowsWhole,
  resolveStackMode,
  type MochaInterrupt,
} from "./mochaNotify.logic";
import { MOCHA_ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { useNeedsYouApproval } from "./MochaNeedsYouActions";
import { resolveModelHue } from "./threadStatusMark.logic";
import { setThreadMute } from "./threadMute";
import { useMochaHomeThreads } from "./useMochaHomeThreads";
import { CARD_ARM_MS, APPROVE_STYLE } from "./needsYouShared";

const CARD =
  "relative block w-full min-w-0 rounded-(--control-radius) border border-border border-l-3 border-l-(--mocha-notify-hue) bg-popover px-(--mocha-space-body) py-(--mocha-space-row) text-start text-popover-foreground shadow-lg";

function hueStyle(thread: MochaHomeThread): CSSProperties {
  return { "--mocha-notify-hue": resolveModelHue(thread.family) } as CSSProperties;
}

/**
 * The Mocha look's Needs-you toasts, top right under the top bar, clear of the composer. T3's own
 * short toasts show over them. Home already lists every ask, so it shows none. The live region stays
 * mounted while empty, so screen readers announce the first toast.
 */
export function MochaInterruptToasts() {
  const gt = useGT();
  const { queue } = useMochaInterrupts();
  const isMochaLook = useMochaLook() === "mocha";
  const inApp = useClientSettings((settings) => settings.inAppNotificationsEnabled);
  const onHome = useLocation({ select: (location) => location.pathname === "/mocha" });
  if (!isMochaLook || !inApp) return null;
  return (
    <section
      aria-label={gt`Notifications`}
      aria-live="polite"
      data-mocha-notify=""
      className="fixed top-[calc(var(--workspace-topbar-height)+1rem)] right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-(--mocha-space-row)"
    >
      {queue.length > 0 && !onHome ? <InterruptStack /> : null}
    </section>
  );
}

function InterruptStack() {
  const gt = useGT();
  const { queue, expanded } = useMochaInterrupts();
  const params = useParams({ strict: false }) as {
    environmentId?: EnvironmentId;
    threadId?: ThreadId;
  };
  const openRef =
    params.environmentId !== undefined && params.threadId !== undefined
      ? { environmentId: params.environmentId, threadId: params.threadId }
      : null;
  // The main window shows only a placeholder for a popped-out thread.
  const openPopout = useThreadPopout(openRef);
  const openKey = openRef === null || openPopout !== undefined ? null : scopedThreadKey(openRef);
  const threads = new Map(useMochaHomeThreads().map((thread) => [thread.key, thread]));
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const live = liveInterrupts(queue, threads, openKey, now);
  const liveKeys = new Set(live.map(({ item }) => item.key));
  const stale = queue.filter((item) => !liveKeys.has(item.key)).map((item) => item.key);
  const staleKey = stale.join("\n");
  const newest = live[0];
  const newestTitle = useMochaBroadcastText(newest?.thread.title ?? "");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prunes the module toast queue of threads that stopped asking, so an old ask never comes back
  useEffect(() => {
    if (staleKey !== "") dropMochaInterrupts(new Set(staleKey.split("\n")));
  }, [staleKey]);

  const mode = resolveStackMode(live.length, expanded);
  if (mode === null || newest === undefined) return null;

  return mode === "collapsed" ? (
    <button
      type="button"
      data-mocha-notify-item=""
      data-mocha-notify-stack=""
      aria-expanded={false}
      onClick={() => setMochaInterruptsExpanded(true)}
      className={cn(
        CARD,
        "cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
      )}
      style={hueStyle(newest.thread)}
    >
      <span className="flex items-center justify-between gap-(--mocha-space-row)">
        <span className={MOCHA_MONO_LABEL}>
          {"[ "}
          {gt`Needs you · ${{ count: live.length }}`}
          {" ]"}
        </span>
        <span className={MOCHA_MONO_LABEL}>{gt`Show all`}</span>
      </span>
      <span className="mt-(--mocha-space-mark) block truncate text-sm font-medium">
        {newestTitle}
      </span>
    </button>
  ) : (
    <>
      {mode === "expanded" ? (
        <div className="flex items-center justify-between gap-(--mocha-space-row) rounded-(--control-radius) border border-border bg-popover py-(--mocha-space-mark) pr-(--mocha-space-mark) pl-(--mocha-space-body) shadow-lg">
          <span className={MOCHA_MONO_LABEL}>
            {"[ "}
            {gt`Needs you · ${{ count: live.length }}`}
            {" ]"}
          </span>
          <button
            type="button"
            aria-expanded
            onClick={() => setMochaInterruptsExpanded(false)}
            className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}
          >
            {gt`Show less`}
          </button>
        </div>
      ) : null}
      <ul
        className={cn(
          "flex flex-col gap-(--mocha-space-row)",
          // The bottom padding holds the slide-in offset, so entering cards never scroll.
          mode === "expanded" && "max-h-[min(32rem,70vh)] overflow-y-auto pb-2",
        )}
      >
        {live.map(({ item, thread }) => (
          <InterruptCard key={item.key} item={item} thread={thread} />
        ))}
      </ul>
    </>
  );
}

function InterruptCard(props: { readonly item: MochaInterrupt; readonly thread: MochaHomeThread }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { item, thread } = props;
  const approval = useNeedsYouApproval(item.ref, thread.status as NeedsYouKind);
  const { action, canOperate, busy } = approval;
  const title = useMochaBroadcastText(thread.title);
  const preview = useMochaBroadcastText(action.type === "approve" ? action.preview : "");
  const error = useMochaBroadcastText(approval.error ?? "");
  const requestId = action.type === "approve" ? action.approval.requestId : null;
  const [armedId, setArmedId] = useState<typeof requestId>(null);
  const canApprove =
    action.type === "approve" &&
    previewShowsWhole(action.approval.detail || action.approval.requestKind, action.preview);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- arms Approve a beat after a new request shows, so a click aimed at the previous toast cannot approve it
  useEffect(() => {
    if (requestId === null) return;
    const timer = window.setTimeout(() => setArmedId(requestId), CARD_ARM_MS);
    return () => window.clearTimeout(timer);
  }, [requestId]);

  const reply = () => {
    leaveMochaInterrupt(item.key);
    if (revealThreadPopout(item.ref)) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: item.ref.environmentId, threadId: item.ref.threadId },
    }).then(() => requestAnimationFrame(dispatchSnapShotComposerFocus));
  };

  const openHome = () => {
    leaveMochaInterrupt(item.key);
    void navigate({ to: "/mocha", search: { card: item.key } });
  };

  const approve = async () => {
    const approved = await approval.decide("accept");
    // A newer ask from the same thread replaces this toast; leave only the one that was clicked.
    const queued = readMochaInterrupts().queue.find((queuedItem) => queuedItem.key === item.key);
    if (approved && queued === item) leaveMochaInterrupt(item.key);
  };

  return (
    <li
      data-mocha-notify-item=""
      data-leaving={item.leaving ? "" : undefined}
      onAnimationEnd={(event) => {
        if (item.leaving && event.target === event.currentTarget) {
          dropMochaInterrupts(new Set([item.key]));
        }
      }}
      className={CARD}
      style={hueStyle(thread)}
    >
      <div className="flex items-center justify-between gap-(--mocha-space-row)">
        <span className={MOCHA_MONO_LABEL}>
          {"[ "}
          {gt`Needs you`}
          {" ]"}
        </span>
        <button
          type="button"
          aria-label={gt`Dismiss`}
          onClick={() => leaveMochaInterrupt(item.key)}
          className={cn(MOCHA_ACTION, "relative z-1 -mr-(--mocha-space-row) text-muted-foreground")}
        >
          <XIcon aria-hidden className="size-3" />
        </button>
      </div>
      {/* Its hit area is the whole card; the other buttons sit above it. */}
      <button
        type="button"
        onClick={openHome}
        className="block w-full cursor-pointer truncate text-start text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-(--control-radius) focus-visible:after:ring-1 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        {title}
      </button>
      {action.type === "approve" ? (
        <p className="mt-(--mocha-space-mark) font-mono text-xs wrap-anywhere text-muted-foreground">
          {preview}
        </p>
      ) : null}
      <div className="pointer-events-none relative z-1 mt-(--mocha-space-row) flex items-center justify-end gap-(--mocha-space-mark) *:pointer-events-auto">
        {canApprove ? (
          <button
            type="button"
            disabled={busy || !canOperate || armedId !== requestId}
            onClick={() => void approve()}
            className={cn(
              MOCHA_MONO_LABEL,
              MOCHA_ACTION,
              "hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
            )}
            data-mocha-approve=""
            style={APPROVE_STYLE}
          >
            {gt({ context: "verb, response to an approval request" })`Approve`}
          </button>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={() => {
                  leaveMochaInterrupt(item.key);
                  setThreadMute(item.ref, "all");
                }}
                className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}
              />
            }
          >
            {gt({ context: "verb, silence a thread's notifications" })`Mute`}
          </TooltipTrigger>
          <TooltipPopup>
            {gt`Mutes this thread: no sound, no toast, and it leaves Needs you. Undo from the thread's Mute menu.`}
          </TooltipPopup>
        </Tooltip>
        <button type="button" onClick={reply} className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}>
          {gt`Reply`}
        </button>
      </div>
      {approval.error === null ? null : (
        <p role="alert" className="mt-(--mocha-space-mark) truncate text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
