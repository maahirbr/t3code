import {
  resolveThreadListStatus,
  type ThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import { useEffect, useRef } from "react";

import { cn } from "~/lib/utils";
import { readMochaLook, useMochaLook } from "./mochaLook";
import {
  SEND_FALLBACK_HUE,
  isHeaderTraceVisible,
  resolveHeaderTraceEvent,
  subscribeMochaComposerSend,
} from "./chatActivity.logic";
import { FAILED_HUE, resolveModelFamily, resolveModelHue } from "./threadStatusMark.logic";

const prefersReducedMotion = () =>
  typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Tactile comet sweep + perimeter flash on send across both Mocha and T3 looks; zero idle work. */
export function ComposerSendPulse() {
  const look = useMochaLook();
  const barRef = useRef<HTMLSpanElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sends arrive on a module event bus outside React.
  useEffect(() => {
    let runningBar: Animation | null = null;
    let runningRing: Animation | null = null;
    const unsubscribe = subscribeMochaComposerSend((hue) => {
      const bar = barRef.current;
      const ring = ringRef.current;
      if (!bar || !ring || prefersReducedMotion()) return;
      runningBar?.cancel();
      runningRing?.cancel();
      bar.style.background = `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${hue} 32%, transparent) 38%, ${hue} 86%, var(--mocha-sweep-tip, #ffffff) 100%)`;
      runningBar = bar.animate(
        [
          { transform: "translateX(-100%)", opacity: 1 },
          { transform: "translateX(200%)", opacity: 0.9 },
        ],
        { duration: 420, easing: "cubic-bezier(.23,1,.32,1)" },
      );
      ring.style.boxShadow = `inset 0 0 0 1px ${hue}`;
      runningRing = ring.animate(
        [{ opacity: readMochaLook() === "mocha" ? 0.5 : 0.3 }, { opacity: 0 }],
        { duration: 280, easing: "cubic-bezier(.23,1,.32,1)" },
      );
    });
    return () => {
      unsubscribe();
      runningBar?.cancel();
      runningRing?.cancel();
    };
  }, []);

  return (
    <span
      aria-hidden
      data-mocha-send-pulse=""
      className={cn(
        "pointer-events-none absolute inset-0 z-20 overflow-hidden",
        look === "mocha" ? "rounded-sm" : "rounded-2xl",
      )}
    >
      <span ref={barRef} className="absolute top-0 left-0 h-[2px] w-[58%] -translate-x-full" />
      <span ref={ringRef} className="absolute inset-0 rounded-[inherit] opacity-0" />
    </span>
  );
}

type HeaderTraceThread = ThreadListStatusInput & {
  readonly id?: string;
  readonly modelSelection: { readonly model: string; readonly instanceId: string };
};

/**
 * Quiet chat header trace in Mocha mode: one sweep on run start, a 1px resting hairline while
 * running, and a brief fade on completion instead of a continuous animation.
 */
export function ChatHeaderTrace({ thread }: { readonly thread: HeaderTraceThread | null }) {
  const look = useMochaLook();
  const status = thread ? resolveThreadListStatus(thread) : null;
  const threadId = thread?.id ?? thread?.modelSelection.instanceId ?? null;
  const hue = thread
    ? resolveModelHue(
        resolveModelFamily(
          thread.modelSelection.model,
          thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId,
        ),
      )
    : SEND_FALLBACK_HUE;
  const prevRef = useRef<{ id: string | null; status: ThreadListStatus | null }>({
    id: threadId,
    status,
  });
  const sweepRef = useRef<HTMLSpanElement>(null);
  const settleRef = useRef<HTMLSpanElement>(null);
  const sweepAnimRef = useRef<Animation | null>(null);
  const settleAnimRef = useRef<Animation | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- One-shot WAAPI sweep on status transitions outside React state.
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { id: threadId, status };
    if (look !== "mocha" || !threadId || prev.id !== threadId || prefersReducedMotion()) return;
    const event = resolveHeaderTraceEvent(prev.status, status);
    if (event === "start") {
      const sweep = sweepRef.current;
      if (!sweep) return;
      sweepAnimRef.current?.cancel();
      sweep.style.background = `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${hue} 35%, transparent) 40%, ${hue} 90%, var(--mocha-sweep-tip, #ffffff) 100%)`;
      sweepAnimRef.current = sweep.animate(
        [{ transform: "translateX(-100%)" }, { transform: "translateX(200%)" }],
        { duration: 550, easing: "cubic-bezier(.23,1,.32,1)" },
      );
    } else if (event === "finish") {
      const settle = settleRef.current;
      if (!settle) return;
      settleAnimRef.current?.cancel();
      settle.style.backgroundColor = status === "failed" ? FAILED_HUE : hue;
      settleAnimRef.current = settle.animate(
        [{ opacity: 0 }, { opacity: 0.6, offset: 0.22 }, { opacity: 0 }],
        { duration: 650, easing: "ease-out" },
      );
    }
  }, [hue, look, status, threadId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancels in-flight WAAPI header trace animations on unmount.
  useEffect(
    () => () => {
      sweepAnimRef.current?.cancel();
      settleAnimRef.current?.cancel();
    },
    [],
  );

  if (look !== "mocha" || !thread) return null;
  const visible = isHeaderTraceVisible(look, status);
  return (
    <span
      aria-hidden
      data-mocha-header-trace=""
      className="pointer-events-none absolute inset-x-0 -bottom-px z-10 h-[2px] overflow-hidden"
    >
      {visible ? (
        <span
          className="absolute inset-x-0 bottom-0 h-px"
          style={{ backgroundColor: `color-mix(in srgb, ${hue} 20%, transparent)` }}
        />
      ) : null}
      <span ref={sweepRef} className="absolute bottom-0 left-0 h-[2px] w-[55%] -translate-x-full" />
      <span ref={settleRef} className="absolute inset-x-0 bottom-0 h-[1.5px] opacity-0" />
    </span>
  );
}
