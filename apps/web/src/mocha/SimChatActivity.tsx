import {
  resolveThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import { useEffect, useRef, type CSSProperties } from "react";

import { readMochaLook, useMochaLook } from "./mochaLook";
import { isSimHeaderTraceVisible, subscribeMochaComposerSend } from "./simChatActivity.logic";
import { resolveSimModelFamily, resolveSimModelHue } from "./simThreadStatus.logic";

const prefersReducedMotion = () =>
  typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One 350ms sweep along the composer's top edge per send; idle, it is an empty clipped strip. */
export function SimComposerSendPulse() {
  const look = useMochaLook();
  const barRef = useRef<HTMLSpanElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sends arrive on a module event bus outside React.
  useEffect(() => {
    if (look !== "sim") return;
    let running: Animation | null = null;
    const unsubscribe = subscribeMochaComposerSend((hue) => {
      const bar = barRef.current;
      if (!bar || readMochaLook() !== "sim" || prefersReducedMotion()) return;
      running?.cancel();
      bar.style.backgroundColor = hue;
      running = bar.animate(
        [{ transform: "translateX(-100%)" }, { transform: "translateX(100%)" }],
        { duration: 350, easing: "cubic-bezier(.23,1,.32,1)" },
      );
    });
    return () => {
      unsubscribe();
      running?.cancel();
    };
  }, [look]);

  if (look !== "sim") return null;
  return (
    <span
      aria-hidden
      data-mocha-sim-send-pulse=""
      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] overflow-hidden"
    >
      <span ref={barRef} className="absolute inset-0 -translate-x-full" />
    </span>
  );
}

type HeaderTraceThread = ThreadListStatusInput & {
  readonly modelSelection: { readonly model: string; readonly instanceId: string };
};

/** A 2px hairline on the chat header's bottom edge while the open thread runs. */
export function SimChatHeaderTrace({ thread }: { readonly thread: HeaderTraceThread | null }) {
  const look = useMochaLook();
  const status = thread ? resolveThreadListStatus(thread) : null;
  if (!thread || !isSimHeaderTraceVisible(look, status)) return null;
  const hue = resolveSimModelHue(
    resolveSimModelFamily(
      thread.modelSelection.model,
      thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId,
    ),
  );
  return (
    <span
      aria-hidden
      data-mocha-sim-header-trace=""
      className="pointer-events-none absolute inset-x-0 -bottom-px z-10 h-[2px] overflow-hidden"
      style={{ "--mocha-sim-hue": hue } as CSSProperties}
    />
  );
}
