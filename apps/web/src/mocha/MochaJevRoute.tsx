import { useEffect, useEffectEvent } from "react";

import type { ChatRouteCandidate } from "./chatAutoRoute.logic";
import {
  JEV_DEBOUNCE_MS,
  JEV_HELPER_URL,
  JEV_RETRY_AFTER_MS,
  JEV_TIMEOUT_MS,
  jevRequestKey,
  jevRouteRequest,
  parseJevAnswer,
  type JevAnswer,
} from "./chatJevRoute.logic";

let helperQuietUntil = 0;

/**
 * Mounted only while the Jev setting is on and a Chat prompt's local route is borderline. Once the
 * prompt rests it sends the draft and candidate titles to the local Jev helper
 * (scripts/mocha-jev-route.mjs) and reports the answer for this prompt's key, or null on any
 * failure; a failure then leaves the helper alone for a minute. It loads no thread details.
 */
export function MochaJevRouteProbe(props: {
  readonly prompt: string;
  readonly candidates: ReadonlyArray<ChatRouteCandidate>;
  readonly onAnswer: (key: string, answer: JevAnswer | null) => void;
}) {
  const key = jevRequestKey(props.prompt, props.candidates);

  const ask = useEffectEvent(async (requestKey: string, signal: AbortSignal) => {
    const request = jevRouteRequest(props.prompt, props.candidates);
    try {
      const response = await fetch(JEV_HELPER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        credentials: "omit",
        cache: "no-store",
        signal,
      });
      const answer = response.ok
        ? parseJevAnswer(
            await response.json(),
            request.threads.map((thread) => thread.id),
          )
        : null;
      if (answer === null) helperQuietUntil = Date.now() + JEV_RETRY_AFTER_MS;
      if (!signal.aborted) props.onAnswer(requestKey, answer);
    } catch {
      if (signal.reason === "superseded") return;
      helperQuietUntil = Date.now() + JEV_RETRY_AFTER_MS;
      props.onAnswer(requestKey, null);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Calls the local Jev helper over the network once the prompt has rested; a newer prompt aborts the call.
  useEffect(() => {
    if (Date.now() < helperQuietUntil) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const start = setTimeout(() => {
      timeout = setTimeout(() => controller.abort("timeout"), JEV_TIMEOUT_MS);
      void ask(key, controller.signal).finally(() => clearTimeout(timeout));
    }, JEV_DEBOUNCE_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(timeout);
      controller.abort("superseded");
    };
  }, [key]);

  return null;
}
