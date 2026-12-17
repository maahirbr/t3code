export const CHAT_ROUTE_LOG_STORAGE_KEY = "mocha:chat-route-log:v1";
export const CHAT_ROUTE_LOG_LIMIT = 200;
export const CHAT_ROUTE_THRESHOLD = 2.5;
const KEYWORD_WEIGHT = 4;
const TOPIC_WEIGHT = 2.5;

export function isChatProjectTitle(title: string): boolean {
  return title.trim().toLowerCase() === "chat";
}

export interface ChatRouteCandidate {
  readonly threadId: string;
  readonly title: string;
  readonly updatedAt: string;
}

export type ChatRoute<T extends ChatRouteCandidate> =
  | { readonly mode: "new" }
  | {
      readonly mode: "continue";
      readonly thread: T;
      readonly score: number;
      readonly reason: "keyword" | "topic";
    };

/** Open threads only: an archived or settled thread is done and should not swallow a new prompt. */
export function isOpenChatThread(shell: {
  readonly archivedAt: string | null;
  readonly settledAt: string | null;
}): boolean {
  return !shell.archivedAt && !shell.settledAt;
}

const STOPWORDS = new Set(
  (
    "a about above after again against all am an and any are as at be because been before being " +
    "below between both but by can could did do does doing down during each few for from further " +
    "had has have having he her here hers him his how i if in into is it its itself just me more " +
    "most my no nor not now of off on once only or other our ours out over own same she should so " +
    "some such than that the their them then there these they this those through to too under " +
    "until up very was we were what when where which while who whom why will with would you your " +
    "yours also get got make made want need like know think tell give show explain help please " +
    "really thing things way lot new one two use using vs versus question idea thought today " +
    "chat thread let lets let's okay ok hey hi"
  ).split(" "),
);

/** Short tokens that carry meaning on their own and would otherwise fall under the length floor. */
const ACRONYMS = new Set([
  "nba",
  "nfl",
  "f1",
  "ai",
  "ml",
  "dsp",
  "ui",
  "ux",
  "llm",
  "etf",
  "ipo",
  "tax",
  "eq",
]);

export function stemToken(token: string): string {
  if (ACRONYMS.has(token)) return token;
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 5 && token.endsWith("ing")) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith("ed")) return token.slice(0, -2);
  if (token.length > 4 && /(?:ch|sh|x|z)es$/.test(token)) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/** Lowercase, strip punctuation, drop stopwords and short noise, stem. */
export function tokenizeChatText(text: string): ReadonlySet<string> {
  const stems = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw === "" || STOPWORDS.has(raw)) continue;
    if (raw.length < 3 && !ACRONYMS.has(raw)) continue;
    if (/^\d+$/.test(raw)) continue;
    stems.add(stemToken(raw));
  }
  return stems;
}

const TOPIC_SOURCES: Record<string, string> = {
  sports:
    "sport nba nfl f1 formula cricket tennis basketball football soccer baseball hockey golf " +
    "playoff championship league team player coach season game match draft trade defender " +
    "striker goal touchdown quarterback lakers celtics warriors ferrari verstappen hamilton " +
    "grand prix wimbledon ipl test odi wicket batting bowler federer nadal djokovic",
  physics:
    "physics math mathematics quantum relativity einstein particle gravity energy entropy " +
    "thermodynamics equation calculus algebra geometry topology proof theorem lemma matrix " +
    "vector integral derivative probability statistic wave photon electron spacetime " +
    "cosmology universe blackhole",
  music:
    "music audio dsp bitwig clap synth synthesizer guitar bass drum mix mixing master mastering " +
    "plugin vst reverb delay compressor eq filter oscillator chord melody harmony scale tempo " +
    "beat sample daw ableton midi pedal amp sound track song album",
  finance:
    "finance invest investing investment market stock bond portfolio tax etf ipo dividend " +
    "budget money saving retirement crypto bitcoin index fund interest inflation economy " +
    "trading earning revenue valuation mortgage loan",
  health:
    "health sleep whoop fitness workout exercise gym run running strength cardio diet " +
    "nutrition protein calorie weight recovery hrv heart rest injury stretch yoga meditation " +
    "doctor symptom",
  culture:
    "film movie cinema director book novel author writing essay poem poetry review critic " +
    "criticism album record artist literature story screenplay character plot series show " +
    "episode documentary",
  travel:
    "travel trip flight hotel visa itinerary city country vacation holiday food restaurant " +
    "recipe cook cooking meal dish cuisine coffee wine bake baking",
  coding:
    "code coding program programming software dev developer ai ml llm model agent prompt api " +
    "bug debug typescript javascript python rust react server database deploy git ui ux " +
    "frontend backend refactor test compiler",
};

const TOPIC_CLUSTERS: ReadonlyArray<{ readonly id: string; readonly stems: ReadonlySet<string> }> =
  Object.entries(TOPIC_SOURCES).map(([id, words]) => ({
    id,
    stems: new Set(words.split(" ").map((word) => stemToken(word))),
  }));

export function topicsForStems(stems: ReadonlySet<string>): ReadonlySet<string> {
  const topics = new Set<string>();
  for (const cluster of TOPIC_CLUSTERS) {
    for (const stem of stems) {
      if (cluster.stems.has(stem)) {
        topics.add(cluster.id);
        break;
      }
    }
  }
  return topics;
}

const updatedAtMs = (candidate: ChatRouteCandidate) => {
  const at = Date.parse(candidate.updatedAt);
  return Number.isFinite(at) ? at : 0;
};

export interface ScoredChatCandidate<T extends ChatRouteCandidate> {
  readonly thread: T;
  readonly score: number;
  readonly keywordHits: number;
}

/** Every candidate's local score, best first; ties go to the most recently updated thread. */
export function scoreChatCandidates<T extends ChatRouteCandidate>(
  prompt: string,
  candidates: ReadonlyArray<T>,
): ReadonlyArray<ScoredChatCandidate<T>> {
  const promptStems = tokenizeChatText(prompt);
  if (promptStems.size === 0) return [];
  const promptTopics = topicsForStems(promptStems);
  return candidates
    .map((thread) => {
      const titleStems = tokenizeChatText(thread.title);
      let keywordHits = 0;
      for (const stem of titleStems) if (promptStems.has(stem)) keywordHits += 1;
      let topicHits = 0;
      for (const topic of topicsForStems(titleStems)) if (promptTopics.has(topic)) topicHits += 1;
      return {
        thread,
        score: keywordHits * KEYWORD_WEIGHT + topicHits * TOPIC_WEIGHT,
        keywordHits,
      };
    })
    .toSorted((a, b) => b.score - a.score || updatedAtMs(b.thread) - updatedAtMs(a.thread));
}

/** The local pick from `scoreChatCandidates`: its best thread, or a new one below the threshold. */
export function routeFromScores<T extends ChatRouteCandidate>(
  scored: ReadonlyArray<ScoredChatCandidate<T>>,
): ChatRoute<T> {
  const best = scored[0];
  if (best === undefined || best.score < CHAT_ROUTE_THRESHOLD) return { mode: "new" };
  return {
    mode: "continue",
    thread: best.thread,
    score: best.score,
    reason: best.keywordHits > 0 ? "keyword" : "topic",
  };
}

/** Pick the open Chat thread a prompt most likely continues, or ask for a new one. */
export function routeChatPrompt<T extends ChatRouteCandidate>(
  prompt: string,
  candidates: ReadonlyArray<T>,
): ChatRoute<T> {
  return routeFromScores(scoreChatCandidates(prompt, candidates));
}

export type ChatRouteOutcome = "routed" | "overridden-to-new" | "new";

export interface ChatRouteLogEntry {
  readonly ts: string;
  readonly prompt: string;
  readonly matchedThreadId: string | null;
  readonly matchedTitle: string | null;
  readonly outcome: ChatRouteOutcome;
  /** Set when Jev made the pick the launch started from. */
  readonly byJev?: true;
  /** Jev's answer for this prompt, kept even when it was unsure or the user went another way. */
  readonly jev?: { readonly pick: string; readonly p: number };
}

type RouteLogStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): RouteLogStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readChatRouteLog(
  storage: RouteLogStorage | null = defaultStorage(),
): ReadonlyArray<ChatRouteLogEntry> {
  if (storage === null) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(CHAT_ROUTE_LOG_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as ChatRouteLogEntry[]) : [];
  } catch {
    return [];
  }
}

/** Append one routing decision to the local eval log. Never throws: logging must not block a launch. */
export function recordChatRouteDecision(
  entry: {
    readonly prompt: string;
    readonly matchedThreadId: string | null;
    readonly matchedTitle: string | null;
    readonly outcome: ChatRouteOutcome;
    readonly byJev?: boolean;
    readonly jev?: { readonly pick: string; readonly p: number } | null;
  },
  options: { readonly storage?: RouteLogStorage | null; readonly now?: Date } = {},
): void {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (storage === null) return;
  try {
    const next: ChatRouteLogEntry[] = [
      ...readChatRouteLog(storage),
      {
        ts: (options.now ?? new Date()).toISOString(),
        prompt: entry.prompt.slice(0, 140),
        matchedThreadId: entry.matchedThreadId,
        matchedTitle: entry.matchedTitle,
        outcome: entry.outcome,
        ...(entry.byJev ? { byJev: true as const } : {}),
        ...(entry.jev ? { jev: { pick: entry.jev.pick, p: entry.jev.p } } : {}),
      },
    ];
    storage.setItem(
      CHAT_ROUTE_LOG_STORAGE_KEY,
      JSON.stringify(next.slice(Math.max(0, next.length - CHAT_ROUTE_LOG_LIMIT))),
    );
  } catch {
    // Storage full or blocked: drop the entry.
  }
}
