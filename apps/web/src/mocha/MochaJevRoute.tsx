import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useContext, useEffect, useEffectEvent } from "react";

import { environmentThreadDetails } from "../state/threads";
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
import { lastAgentMessage } from "./mochaProjects.logic";

let helperQuietUntil = 0;

const holdOnly = () => null;

/** Keeps one candidate's thread detail loaded, so its last reply is ready when Jev is asked. */
function HoldThreadDetail(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  useAtomValue(
    environmentThreadDetails.threadAtom({
      environmentId: props.environmentId,
      threadId: props.threadId,
    }),
    holdOnly,
  );
  return null;
}

/**
 * Mounted only while a Chat prompt's local route is borderline. Once the prompt rests it asks the
 * local Jev helper (scripts/mocha-jev-route.mjs) and reports the answer for this prompt's key, or
 * null on any failure; a failure then leaves the helper alone for a minute.
 */
export function MochaJevRouteProbe(props: {
  readonly environmentId: EnvironmentId;
  readonly prompt: string;
  readonly candidates: ReadonlyArray<ChatRouteCandidate & { readonly threadId: ThreadId }>;
  readonly onAnswer: (key: string, answer: JevAnswer | null) => void;
}) {
  const registry = useContext(RegistryContext);
  const key = jevRequestKey(props.prompt, props.candidates);

  const ask = useEffectEvent(async (requestKey: string, signal: AbortSignal) => {
    const lastMessages = new Map(
      props.candidates.map((candidate) => [
        candidate.threadId,
        lastAgentMessage(
          registry.get(
            environmentThreadDetails.threadAtom({
              environmentId: props.environmentId,
              threadId: candidate.threadId,
            }),
          ),
        ),
      ]),
    );
    const request = jevRouteRequest(props.prompt, props.candidates, lastMessages);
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

  return props.candidates.map((candidate) => (
    <HoldThreadDetail
      key={candidate.threadId}
      environmentId={props.environmentId}
      threadId={candidate.threadId}
    />
  ));
}
