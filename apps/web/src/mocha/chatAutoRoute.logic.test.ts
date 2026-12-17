import { describe, expect, it } from "vite-plus/test";

import {
  CHAT_ROUTE_LOG_LIMIT,
  CHAT_ROUTE_LOG_STORAGE_KEY,
  isChatProjectTitle,
  isOpenChatThread,
  readChatRouteLog,
  recordChatRouteDecision,
  routeChatPrompt,
  stemToken,
  tokenizeChatText,
} from "./chatAutoRoute.logic";

const thread = (threadId: string, title: string, updatedAt = "2026-12-01T00:00:00.000Z") => ({
  threadId,
  title,
  updatedAt,
});

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("isChatProjectTitle", () => {
  it("matches Chat case-insensitively and trimmed", () => {
    expect(isChatProjectTitle("Chat")).toBe(true);
    expect(isChatProjectTitle("  chat ")).toBe(true);
    expect(isChatProjectTitle("CHAT")).toBe(true);
  });

  it("rejects other titles", () => {
    expect(isChatProjectTitle("Chats")).toBe(false);
    expect(isChatProjectTitle("chat app")).toBe(false);
    expect(isChatProjectTitle("")).toBe(false);
  });
});

describe("isOpenChatThread", () => {
  it("keeps only threads that are neither archived nor settled", () => {
    expect(isOpenChatThread({ archivedAt: null, settledAt: null })).toBe(true);
    expect(isOpenChatThread({ archivedAt: "2026-12-01", settledAt: null })).toBe(false);
    expect(isOpenChatThread({ archivedAt: null, settledAt: "2026-12-01" })).toBe(false);
  });
});

describe("tokenizeChatText", () => {
  it("lowercases, strips punctuation and stopwords, and stems plurals", () => {
    expect([...tokenizeChatText("What are the best NBA defenders?!")]).toEqual([
      "best",
      "nba",
      "defender",
    ]);
  });

  it("keeps known short acronyms and drops other short tokens and bare numbers", () => {
    const stems = tokenizeChatText("F1 ai ui go to 2026 xy");
    expect(stems.has("f1")).toBe(true);
    expect(stems.has("ai")).toBe(true);
    expect(stems.has("ui")).toBe(true);
    expect(stems.has("go")).toBe(false);
    expect(stems.has("xy")).toBe(false);
    expect(stems.has("2026")).toBe(false);
  });

  it("stems common plural and verb endings to a shared form", () => {
    expect(stemToken("diagrams")).toBe("diagram");
    expect(stemToken("defenders")).toBe("defender");
    expect(stemToken("strategies")).toBe("strategy");
    expect(stemToken("mixing")).toBe(stemToken("mixes"));
    expect(stemToken("class")).toBe("class");
    expect(stemToken("nba")).toBe("nba");
  });
});

describe("routeChatPrompt", () => {
  it("returns new with no candidates or an empty prompt", () => {
    expect(routeChatPrompt("nba defenders", [])).toEqual({ mode: "new" });
    expect(routeChatPrompt("the and of", [thread("a", "NBA defenders")])).toEqual({
      mode: "new",
    });
  });

  it("continues on a shared content stem, matching plurals", () => {
    const best = thread("a", "Best NBA defender of the decade");
    const route = routeChatPrompt("who are the top defenders right now", [
      thread("b", "Sourdough starter"),
      best,
    ]);
    expect(route.mode).toBe("continue");
    if (route.mode !== "continue") return;
    expect(route.thread).toBe(best);
    expect(route.reason).toBe("keyword");
    expect(route.score).toBeGreaterThanOrEqual(4);
  });

  it("continues on a shared topic cluster alone", () => {
    const route = routeChatPrompt("quantum entanglement intuition", [
      thread("a", "Relativity and time dilation"),
      thread("b", "Sleep schedule tweaks"),
    ]);
    expect(route.mode).toBe("continue");
    if (route.mode !== "continue") return;
    expect(route.thread.threadId).toBe("a");
    expect(route.reason).toBe("topic");
    expect(route.score).toBe(2.5);
  });

  it("starts a new thread when nothing is related", () => {
    expect(
      routeChatPrompt("recommend a good novel", [
        thread("a", "Bitwig CLAP plugin routing"),
        thread("b", "Index fund allocation"),
      ]),
    ).toEqual({ mode: "new" });
  });

  it("prefers the higher score over recency", () => {
    const route = routeChatPrompt("bitwig reverb diagrams", [
      thread("recent", "Guitar pedal order", "2026-12-10T00:00:00.000Z"),
      thread("older", "Bitwig reverb diagram", "2026-11-01T00:00:00.000Z"),
    ]);
    expect(route.mode === "continue" && route.thread.threadId).toBe("older");
  });

  it("breaks score ties by most recent update", () => {
    const route = routeChatPrompt("lakers trade rumours", [
      thread("old", "Lakers season", "2026-11-01T00:00:00.000Z"),
      thread("new", "Lakers draft", "2026-12-05T00:00:00.000Z"),
      thread("bad-date", "Lakers playoff", "not a date"),
    ]);
    expect(route.mode === "continue" && route.thread.threadId).toBe("new");
  });

  it("does not match on stopwords or the word chat", () => {
    expect(
      routeChatPrompt("can you help me with this chat", [thread("a", "Help me with this chat")]),
    ).toEqual({ mode: "new" });
  });
});

describe("recordChatRouteDecision", () => {
  it("appends entries with a trimmed prompt and timestamp", () => {
    const storage = memoryStorage();
    const now = new Date("2026-12-14T10:00:00.000Z");
    recordChatRouteDecision(
      { prompt: "x".repeat(300), matchedThreadId: "t1", matchedTitle: "NBA", outcome: "routed" },
      { storage, now },
    );
    recordChatRouteDecision(
      {
        prompt: "hello",
        matchedThreadId: null,
        matchedTitle: null,
        outcome: "new",
        jev: { pick: "t1", p: 0.4 },
      },
      { storage, now },
    );
    const log = readChatRouteLog(storage);
    expect(log).toHaveLength(2);
    expect(log[0]).toEqual({
      ts: "2026-12-14T10:00:00.000Z",
      prompt: "x".repeat(140),
      matchedThreadId: "t1",
      matchedTitle: "NBA",
      outcome: "routed",
    });
    expect(log[1]?.outcome).toBe("new");
    expect(log[1]?.jev).toEqual({ pick: "t1", p: 0.4 });
  });

  it("keeps only the newest entries past the cap", () => {
    const storage = memoryStorage();
    for (let index = 0; index < CHAT_ROUTE_LOG_LIMIT + 5; index += 1) {
      recordChatRouteDecision(
        {
          prompt: `p${index}`,
          matchedThreadId: null,
          matchedTitle: null,
          outcome: "overridden-to-new",
        },
        { storage },
      );
    }
    const log = readChatRouteLog(storage);
    expect(log).toHaveLength(CHAT_ROUTE_LOG_LIMIT);
    expect(log[0]?.prompt).toBe("p5");
    expect(log.at(-1)?.prompt).toBe(`p${CHAT_ROUTE_LOG_LIMIT + 4}`);
  });

  it("recovers from a corrupt log and never throws when storage fails", () => {
    const storage = memoryStorage();
    storage.data.set(CHAT_ROUTE_LOG_STORAGE_KEY, "{not json");
    recordChatRouteDecision(
      { prompt: "a", matchedThreadId: null, matchedTitle: null, outcome: "new" },
      { storage },
    );
    expect(readChatRouteLog(storage)).toHaveLength(1);

    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() =>
      recordChatRouteDecision(
        { prompt: "a", matchedThreadId: null, matchedTitle: null, outcome: "new" },
        { storage: throwing },
      ),
    ).not.toThrow();
    expect(() =>
      recordChatRouteDecision(
        { prompt: "a", matchedThreadId: null, matchedTitle: null, outcome: "new" },
        { storage: null },
      ),
    ).not.toThrow();
  });
});
