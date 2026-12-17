import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useEffect, type CSSProperties } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { dispatchSnapShotComposerFocus } from "../lib/desktopSnapShot";
import { cn } from "../lib/utils";
import { isThreadPoppedOut, revealThreadPopout } from "../threadPopoutStore";
import { useMochaBroadcastText } from "./mochaBroadcast";
import type { MochaHomeThread, NeedsYouKind } from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import {
  dropMochaInterrupts,
  leaveMochaInterrupt,
  setMochaInterruptsExpanded,
  useMochaInterrupts,
} from "./mochaNotify";
import { liveInterrupts, resolveStackMode, type MochaInterrupt } from "./mochaNotify.logic";
import { MOCHA_ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { SIM_APPROVE, useNeedsYouApproval } from "./MochaNeedsYouActions";
import { resolveSimModelHue } from "./simThreadStatus.logic";
import { setThreadMute } from "./threadMute";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

const CARD =
  "relative block w-full min-w-0 rounded-(--control-radius) border border-border border-l-3 border-l-(--mocha-notify-hue) bg-popover px-(--mocha-space-body) py-(--mocha-space-row) text-start text-popover-foreground shadow-lg";

function hueStyle(thread: MochaHomeThread): CSSProperties {
  return { "--mocha-notify-hue": resolveSimModelHue(thread.family) } as CSSProperties;
}

/** The Sim look's Needs-you toasts, bottom right. T3's own toasts stay top right. */
export function MochaInterruptToasts() {
  const { queue } = useMochaInterrupts();
  const sim = useMochaLook() === "sim";
  const inApp = useClientSettings((settings) => settings.inAppNotificationsEnabled);
  return sim && inApp && queue.length > 0 ? <InterruptStack /> : null;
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
  const openKey = openRef === null || isThreadPoppedOut(openRef) ? null : scopedThreadKey(openRef);
  const threads = new Map(useMochaHomeThreads().map((thread) => [thread.key, thread]));
  const live = liveInterrupts(queue, threads, openKey);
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

  return (
    <section
      aria-label={gt`Notifications`}
      aria-live="polite"
      data-mocha-notify=""
      className="fixed right-4 bottom-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-(--mocha-space-row)"
    >
      {mode === "collapsed" ? (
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
      )}
    </section>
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

  const reply = () => {
    leaveMochaInterrupt(item.key);
    if (revealThreadPopout(item.ref)) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: item.ref.environmentId, threadId: item.ref.threadId },
    }).then(() => requestAnimationFrame(dispatchSnapShotComposerFocus));
  };

  const approve = async () => {
    if (await approval.decide("accept")) leaveMochaInterrupt(item.key);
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
          className={cn(MOCHA_ACTION, "-mr-(--mocha-space-row) text-muted-foreground")}
        >
          <XIcon aria-hidden className="size-3" />
        </button>
      </div>
      <p className="truncate text-sm font-medium">{title}</p>
      {action.type === "approve" ? (
        <p className="mt-(--mocha-space-mark) truncate font-mono text-xs text-muted-foreground">
          {preview}
        </p>
      ) : null}
      <div className="mt-(--mocha-space-row) flex items-center justify-end gap-(--mocha-space-mark)">
        <button
          type="button"
          onClick={() => {
            leaveMochaInterrupt(item.key);
            setThreadMute(item.ref, "all");
          }}
          className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}
        >
          {gt({ context: "verb, silence a thread's notifications" })`Mute`}
        </button>
        <button type="button" onClick={reply} className={cn(MOCHA_MONO_LABEL, MOCHA_ACTION)}>
          {gt`Reply`}
        </button>
        {action.type === "approve" ? (
          <button
            type="button"
            disabled={busy || !canOperate}
            onClick={() => void approve()}
            className={cn(
              MOCHA_MONO_LABEL,
              MOCHA_ACTION,
              "hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
            )}
            style={SIM_APPROVE}
          >
            {gt({ context: "verb, response to an approval request" })`Approve`}
          </button>
        ) : null}
      </div>
      {approval.error === null ? null : (
        <p role="alert" className="mt-(--mocha-space-mark) truncate text-xs text-destructive">
          {approval.error}
        </p>
      )}
    </li>
  );
}
