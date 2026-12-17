import * as Schema from "effect/Schema";

import {
  CHAT_ROUTE_THRESHOLD,
  type ChatRoute,
  type ChatRouteCandidate,
  type ScoredChatCandidate,
} from "./chatAutoRoute.logic";

/** scripts/mocha-jev-route.mjs listens here, on this machine only; remote clients reach nothing. */
export const JEV_HELPER_URL = "http://127.0.0.1:4387/route";
/** Off unless the owner turns on "Ask Jev on unsure Chat routes" in Settings > Mocha. */
export const JEV_ROUTE_SETTING_STORAGE_KEY = "mocha:jev-chat-route:v1";
/** Two keywords, or a keyword and a topic: the local matcher is sure enough on its own. */
export const JEV_CLEAR_SCORE = 6.5;
export const JEV_MAX_CANDIDATES = 4;
/** docs.typesafe.ai/confidence: under this the chosen option is wrong about 1 time in 3. */
export const JEV_SURE = 0.67;
export const JEV_TIMEOUT_MS = 2000;
export const JEV_DEBOUNCE_MS = 700;
/** After a failed call the helper is left alone this long, so a stopped helper costs nothing. */
export const JEV_RETRY_AFTER_MS = 60_000;
export const JEV_PROMPT_LIMIT = 1000;
export const JEV_TITLE_LIMIT = 200;
export const JEV_NEW = "new";
/** An Enter this soon after Jev changes the route still goes where the row pointed before. */
export const JEV_STEADY_MS = 300;

/**
 * A local pick that is right often but not surely: a single keyword or topic hit, or a tie at the
 * top between two clear hits. A miss below the threshold stays a new thread without asking.
 */
export function isBorderlineChatRoute(
  scored: ReadonlyArray<ScoredChatCandidate<ChatRouteCandidate>>,
): boolean {
  const best = scored[0];
  if (best === undefined || best.score < CHAT_ROUTE_THRESHOLD) return false;
  if (best.score < JEV_CLEAR_SCORE) return true;
  return scored[1]?.score === best.score;
}

/**
 * The threads Jev chooses between: the best local scores, then the most recent. A thread with no
 * local match is never sent, so its title stays on this machine.
 */
export function jevCandidates<T extends ChatRouteCandidate>(
  scored: ReadonlyArray<ScoredChatCandidate<T>>,
): ReadonlyArray<T> {
  return scored
    .filter((entry) => entry.score > 0)
    .slice(0, JEV_MAX_CANDIDATES)
    .map((entry) => entry.thread);
}

/**
 * Jev is asked only with the owner's setting on, for an unsure local route the user has not
 * already overridden, outside Broadcast, and from a client that can reach the local helper.
 */
export function shouldAskJev(input: {
  readonly enabled: boolean;
  readonly broadcast: boolean;
  readonly chosen: string | null;
  readonly scored: ReadonlyArray<ScoredChatCandidate<ChatRouteCandidate>>;
  readonly location: { readonly protocol: string; readonly hostname: string };
}): boolean {
  if (!input.enabled || input.broadcast || input.chosen !== null) return false;
  return isBorderlineChatRoute(input.scored) && canAskJevFrom(input.location);
}

/** The draft and thread titles: all the helper receives. */
export interface JevRouteRequest {
  readonly prompt: string;
  readonly threads: ReadonlyArray<{ readonly id: string; readonly title: string }>;
}

const clip = (text: string, limit: number) => text.trim().slice(0, limit);

/** The body sent to the helper, clipped to the sizes it accepts. */
export function jevRouteRequest(
  prompt: string,
  threads: ReadonlyArray<ChatRouteCandidate>,
): JevRouteRequest {
  return {
    prompt: clip(prompt, JEV_PROMPT_LIMIT),
    threads: threads.map((thread) => ({
      id: thread.threadId,
      title: clip(thread.title, JEV_TITLE_LIMIT),
    })),
  };
}

/** One key per prompt and candidate set: an answer counts only for the request it was asked for. */
export function jevRequestKey(prompt: string, threads: ReadonlyArray<ChatRouteCandidate>): string {
  return JSON.stringify([
    clip(prompt, JEV_PROMPT_LIMIT),
    threads.map((thread) => thread.threadId).toSorted(),
  ]);
}

/**
 * The helper answers on this machine's loopback only, for the desktop app and the local web
 * server. Elsewhere (app.t3.codes, tunnels, phones) the call would fail or raise a local-network
 * prompt, so the local matcher decides alone.
 */
export function canAskJevFrom(location: { readonly protocol: string; readonly hostname: string }) {
  if (location.protocol === "t3code:" || location.protocol === "t3code-dev:") return true;
  if (location.protocol !== "http:") return false;
  return ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

const decodeJevAnswer = Schema.decodeUnknownOption(
  Schema.Struct({ pick: Schema.String, p: Schema.Number }),
);

export interface JevAnswer {
  readonly pick: string;
  readonly p: number;
}

/** The helper's answer, only when it names one of `candidateIds` or a new thread. */
export function parseJevAnswer(
  raw: unknown,
  candidateIds: ReadonlyArray<string>,
): JevAnswer | null {
  const decoded = decodeJevAnswer(raw);
  if (decoded._tag === "None") return null;
  const { pick, p } = decoded.value;
  if (!Number.isFinite(p) || p < 0 || p > 1) return null;
  if (pick !== JEV_NEW && !candidateIds.includes(pick)) return null;
  return { pick, p };
}

export interface ChatRoutePlan<T extends ChatRouteCandidate> {
  /** The thread a launch continues; null starts a new one. */
  readonly thread: T | null;
  readonly byJev: boolean;
  /** The local pick Jev turned down for a new thread, offered as the other way. */
  readonly declined: T | null;
}

/** Jev's answer wins when it is sure; anything else keeps the local pick. */
export function mergeJevRoute<T extends ChatRouteCandidate>(
  local: ChatRoute<T>,
  answer: JevAnswer | null,
  candidates: ReadonlyArray<T>,
): ChatRoutePlan<T> {
  const localThread = local.mode === "continue" ? local.thread : null;
  const keepLocal = { thread: localThread, byJev: false, declined: null };
  if (answer === null || answer.p < JEV_SURE) return keepLocal;
  if (answer.pick === JEV_NEW) {
    return localThread === null ? keepLocal : { thread: null, byJev: true, declined: localThread };
  }
  const picked = candidates.find((candidate) => candidate.threadId === answer.pick);
  return picked === undefined ? keepLocal : { thread: picked, byJev: true, declined: null };
}

export interface ChatRouteTarget<T extends ChatRouteCandidate> {
  /** The thread Enter continues; null starts a new one. */
  readonly target: T | null;
  /** The other way the route row offers; null offers a new thread. */
  readonly offered: T | null;
  readonly byJev: boolean;
}

/**
 * Applies the user's pick from the route row. A thread they chose wins over the local matcher and
 * Jev while it is still an open candidate; "new" always wins. A stale pick is ignored.
 */
export function resolveChatTarget<T extends ChatRouteCandidate>(
  plan: ChatRoutePlan<T>,
  chosen: string | null,
  candidates: ReadonlyArray<T>,
): ChatRouteTarget<T> {
  if (chosen === JEV_NEW) {
    return { target: null, offered: plan.thread ?? plan.declined, byJev: false };
  }
  const picked = chosen === null ? undefined : candidates.find((c) => c.threadId === chosen);
  if (picked !== undefined) return { target: picked, offered: null, byJev: false };
  return {
    target: plan.thread,
    offered: plan.thread === null ? plan.declined : null,
    byJev: plan.byJev,
  };
}
