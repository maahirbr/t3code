import { describe, expect, it } from "vite-plus/test";

import { routeFromScores, scoreChatCandidates } from "./chatAutoRoute.logic";
import {
  canAskJevFrom,
  isBorderlineChatRoute,
  JEV_MAX_CANDIDATES,
  JEV_NEW,
  JEV_TITLE_LIMIT,
  jevCandidates,
  jevRequestKey,
  jevRouteRequest,
  mergeJevRoute,
  parseJevAnswer,
  resolveChatTarget,
  shouldAskJev,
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
      thread(`t${index}`, `Game night ${index}`, `2026-12-0${index + 1}T00:00:00.000Z`),
    );
    const picked = jevCandidates(scoreChatCandidates("celtics game", [...many, threads[0]!]));
    expect(picked).toHaveLength(JEV_MAX_CANDIDATES);
    expect(picked[0]?.threadId).toBe("t5");
  });

  it("never sends a thread the local matcher gave no score", () => {
    const picked = jevCandidates(scoreChatCandidates("who are the best guards", threads));
    expect(picked.map((candidate) => candidate.threadId)).toEqual(["t-nba"]);
  });
});

describe("shouldAskJev", () => {
  const scored = scoreChatCandidates("who are the best guards", threads);
  const desktop = { protocol: "t3code:", hostname: "app" };
  const base = { enabled: true, broadcast: false, chosen: null, scored, location: desktop };

  it("asks on a borderline route with the setting on", () => {
    expect(shouldAskJev(base)).toBe(true);
  });

  it("never asks with the setting off, in Broadcast, or after the user picked a route", () => {
    expect(shouldAskJev({ ...base, enabled: false })).toBe(false);
    expect(shouldAskJev({ ...base, broadcast: true })).toBe(false);
    expect(shouldAskJev({ ...base, chosen: "t-mix" })).toBe(false);
    expect(shouldAskJev({ ...base, chosen: JEV_NEW })).toBe(false);
  });

  it("never asks from a client that cannot reach the helper", () => {
    expect(
      shouldAskJev({ ...base, location: { protocol: "https:", hostname: "app.t3.codes" } }),
    ).toBe(false);
  });
});

describe("jevRouteRequest", () => {
  it("sends only the clipped draft and titles", () => {
    const request = jevRouteRequest("  celtics?  ", [
      thread("t-nba", "x".repeat(JEV_TITLE_LIMIT + 50)),
      threads[1]!,
    ]);
    expect(request.prompt).toBe("celtics?");
    expect(request.threads[0]?.title).toHaveLength(JEV_TITLE_LIMIT);
    expect(request.threads[1]).toEqual({ id: "t-quantum", title: "Quantum entanglement basics" });
  });
});

describe("jevRequestKey", () => {
  it("changes with the prompt and the thread ids only", () => {
    expect(jevRequestKey(" celtics ", threads)).toBe(jevRequestKey("celtics", threads));
    expect(jevRequestKey("celtics", threads)).not.toBe(jevRequestKey("lakers", threads));
    expect(jevRequestKey("celtics", threads)).not.toBe(jevRequestKey("celtics", threads.slice(1)));
  });

  it("does not depend on the order of the threads", () => {
    expect(jevRequestKey("celtics", threads)).toBe(jevRequestKey("celtics", threads.toReversed()));
  });
});

describe("canAskJevFrom", () => {
  it("allows the desktop app and a loopback web server", () => {
    expect(canAskJevFrom({ protocol: "t3code:", hostname: "app" })).toBe(true);
    expect(canAskJevFrom({ protocol: "t3code-dev:", hostname: "app" })).toBe(true);
    expect(canAskJevFrom({ protocol: "http:", hostname: "localhost" })).toBe(true);
    expect(canAskJevFrom({ protocol: "http:", hostname: "127.0.0.1" })).toBe(true);
  });

  it("refuses hosted, tunnelled and LAN clients", () => {
    expect(canAskJevFrom({ protocol: "https:", hostname: "app.t3.codes" })).toBe(false);
    expect(canAskJevFrom({ protocol: "http:", hostname: "mac.tail1234.ts.net" })).toBe(false);
    expect(canAskJevFrom({ protocol: "http:", hostname: "192.168.1.20" })).toBe(false);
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
    expect(mergeJevRoute(local, { pick: "t-mix", p: 0.8 }, threads)).toEqual({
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
    expect(mergeJevRoute(local, { pick: "t-mix", p: 0.95 }, candidates).byJev).toBe(false);
  });

  it("keeps a local new thread when Jev also says new", () => {
    expect(mergeJevRoute({ mode: "new" }, { pick: JEV_NEW, p: 0.9 }, [])).toEqual({
      thread: null,
      byJev: false,
      declined: null,
    });
  });
});

describe("resolveChatTarget", () => {
  const scored = scoreChatCandidates("who are the best guards", threads);
  const local = routeFromScores(scored);
  const candidates = jevCandidates(scored);
  const jevPicksNew = mergeJevRoute(local, { pick: JEV_NEW, p: 0.9 }, candidates);

  it("follows the plan with no pick", () => {
    expect(resolveChatTarget(jevPicksNew, null, threads)).toEqual({
      target: null,
      offered: threads[0],
      byJev: true,
    });
  });

  it("keeps a thread the user chose, whatever Jev says later", () => {
    const jevPicksMix = mergeJevRoute(local, { pick: "t-mix", p: 0.9 }, threads);
    expect(resolveChatTarget(jevPicksMix, "t-quantum", threads)).toEqual({
      target: threads[1],
      offered: null,
      byJev: false,
    });
    expect(resolveChatTarget(jevPicksNew, "t-quantum", threads).target).toBe(threads[1]);
  });

  it("keeps a new thread the user chose and offers the plan's thread back", () => {
    const plan = mergeJevRoute(local, null, candidates);
    expect(resolveChatTarget(plan, JEV_NEW, threads)).toEqual({
      target: null,
      offered: threads[0],
      byJev: false,
    });
  });

  it("ignores a pick that is no longer an open thread", () => {
    const plan = mergeJevRoute(local, null, candidates);
    expect(resolveChatTarget(plan, "t-gone", threads).target).toBe(threads[0]);
  });
});
