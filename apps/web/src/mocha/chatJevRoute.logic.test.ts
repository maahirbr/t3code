import { describe, expect, it } from "vite-plus/test";

import { routeFromScores, scoreChatCandidates } from "./chatAutoRoute.logic";
import {
  isBorderlineChatRoute,
  JEV_LAST_MESSAGE_LIMIT,
  JEV_MAX_CANDIDATES,
  JEV_NEW,
  jevCandidates,
  jevRequestKey,
  jevRouteRequest,
  mergeJevRoute,
  parseJevAnswer,
} from "./chatJevRoute.logic";

const thread = (threadId: string, title: string, updatedAt = "2026-12-01T00:00:00.000Z") => ({
  threadId,
  title,
  updatedAt,
});

const threads = [
  thread("t-nba", "Best NBA defenders"),
  thread("t-quantum", "Quantum entanglement basics"),
  thread("t-mix", "Mixing vocals and reverb"),
];

describe("isBorderlineChatRoute", () => {
  it("asks on a single keyword hit", () => {
    expect(isBorderlineChatRoute(scoreChatCandidates("who are the best guards", threads))).toBe(
      true,
    );
  });

  it("asks on a topic-only hit", () => {
    expect(isBorderlineChatRoute(scoreChatCandidates("celtics playoff odds", threads))).toBe(true);
  });

  it("does not ask on a clear hit", () => {
    expect(isBorderlineChatRoute(scoreChatCandidates("best nba defenders ever", threads))).toBe(
      false,
    );
  });

  it("asks when two clear hits tie", () => {
    const tied = [thread("a", "NBA defenders"), thread("b", "NBA defenders again")];
    expect(isBorderlineChatRoute(scoreChatCandidates("nba defenders ranking", tied))).toBe(true);
  });

  it("does not ask on a miss or with no candidates", () => {
    expect(isBorderlineChatRoute(scoreChatCandidates("sourdough starter", threads))).toBe(false);
    expect(isBorderlineChatRoute(scoreChatCandidates("best guards", []))).toBe(false);
  });
});

describe("jevCandidates", () => {
  it("keeps the best scores first and caps the list", () => {
    const many = Array.from({ length: 6 }, (_, index) =>
      thread(`t${index}`, `Topic ${index}`, `2026-12-0${index + 1}T00:00:00.000Z`),
    );
    const picked = jevCandidates(scoreChatCandidates("celtics game", [...many, threads[0]!]));
    expect(picked).toHaveLength(JEV_MAX_CANDIDATES);
    expect(picked[0]?.threadId).toBe("t-nba");
    expect(picked[1]?.threadId).toBe("t5");
  });
});

describe("jevRouteRequest", () => {
  it("clips text and fills a missing last message with an empty string", () => {
    const request = jevRouteRequest(
      "  celtics?  ",
      threads.slice(0, 2),
      new Map([["t-nba", "x".repeat(JEV_LAST_MESSAGE_LIMIT + 50)]]),
    );
    expect(request.prompt).toBe("celtics?");
    expect(request.threads[0]?.last).toHaveLength(JEV_LAST_MESSAGE_LIMIT);
    expect(request.threads[1]).toEqual({
      id: "t-quantum",
      title: "Quantum entanglement basics",
      last: "",
    });
  });

  it("keys on the prompt and thread ids, not on message text", () => {
    const a = jevRouteRequest("celtics", threads, new Map());
    const b = jevRouteRequest("celtics", threads, new Map([["t-nba", "later text"]]));
    const c = jevRouteRequest("lakers", threads, new Map());
    expect(jevRequestKey(a)).toBe(jevRequestKey(b));
    expect(jevRequestKey(a)).not.toBe(jevRequestKey(c));
  });
});

describe("parseJevAnswer", () => {
  const ids = ["t-nba", "t-quantum"];

  it("accepts a candidate id or a new thread", () => {
    expect(parseJevAnswer({ pick: "t-nba", p: 0.9 }, ids)).toEqual({ pick: "t-nba", p: 0.9 });
    expect(parseJevAnswer({ pick: JEV_NEW, p: 0.8, model: "jev-1.16.0" }, ids)).toEqual({
      pick: JEV_NEW,
      p: 0.8,
    });
  });

  it("rejects an id outside the candidates, a bad probability or a bad shape", () => {
    expect(parseJevAnswer({ pick: "t-mix", p: 0.9 }, ids)).toBeNull();
    expect(parseJevAnswer({ pick: "t-nba", p: 1.5 }, ids)).toBeNull();
    expect(parseJevAnswer({ pick: "t-nba", p: Number.NaN }, ids)).toBeNull();
    expect(parseJevAnswer({ pick: "t-nba" }, ids)).toBeNull();
    expect(parseJevAnswer("t-nba", ids)).toBeNull();
    expect(parseJevAnswer(null, ids)).toBeNull();
  });
});

describe("mergeJevRoute", () => {
  const scored = scoreChatCandidates("who are the best guards", threads);
  const local = routeFromScores(scored);
  const candidates = jevCandidates(scored);

  it("keeps the local pick with no answer or an unsure one", () => {
    expect(mergeJevRoute(local, null, candidates)).toEqual({
      thread: threads[0],
      byJev: false,
      declined: null,
    });
    expect(mergeJevRoute(local, { pick: "t-mix", p: 0.5 }, candidates).byJev).toBe(false);
  });

  it("takes a sure pick of another candidate", () => {
    expect(mergeJevRoute(local, { pick: "t-mix", p: 0.8 }, candidates)).toEqual({
      thread: threads[2],
      byJev: true,
      declined: null,
    });
  });

  it("starts a new thread and offers the local pick back", () => {
    expect(mergeJevRoute(local, { pick: JEV_NEW, p: 0.9 }, candidates)).toEqual({
      thread: null,
      byJev: true,
      declined: threads[0],
    });
  });

  it("ignores a pick outside the candidates", () => {
    expect(mergeJevRoute(local, { pick: "t-gone", p: 0.95 }, candidates).byJev).toBe(false);
  });

  it("keeps a local new thread when Jev also says new", () => {
    expect(mergeJevRoute({ mode: "new" }, { pick: JEV_NEW, p: 0.9 }, [])).toEqual({
      thread: null,
      byJev: false,
      declined: null,
    });
  });
});
