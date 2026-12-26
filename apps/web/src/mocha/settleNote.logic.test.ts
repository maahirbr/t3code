import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { MochaHomeThread } from "./mochaHome.logic";
import {
  describeTurnChange,
  latestSettledThread,
  noteIsCurrent,
  whatIsLeft,
} from "./settleNote.logic";

function thread(id: string, projectKey: string, settledAt: string | null): MochaHomeThread {
  return {
    key: `env:${id}`,
    environmentId: "env" as EnvironmentId,
    threadId: id as ThreadId,
    title: id,
    projectName: projectKey,
    projectKey,
    branch: null,
    worktreePath: null,
    projectRoot: null,
    status: "ready",
    muteLevel: null,
    model: "claude-fable-5-2",
    family: "fable",
    runtimeMode: "approval-required",
    interactionMode: "default",
    waitingSince: "2026-12-17T10:00:00.000Z",
    runStartedAt: null,
    runCompletedAt: null,
    runStopped: false,
    latestMessageAt: null,
    createdAt: "2026-12-17T09:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    settledAt,
    snoozedUntil: null,
    readyForReview: false,
    ask: null,
    planReady: false,
    lastError: null,
    asyncQuestion: false,
    limit: null,
    subagents: 0,
    runningChildren: 0,
    askingChildren: 0,
  };
}

describe("describeTurnChange", () => {
  const file = (path: string) => ({ path, additions: 1, deletions: 0 });

  it("names two files by base name, counts the rest, and ends with the stat", () => {
    expect(
      describeTurnChange({
        files: [file("apps/web/src/App.tsx"), file("server\\api.ts"), file("c.ts")],
        fileCount: 5,
        additions: 42,
        deletions: 7,
      }),
    ).toBe("App.tsx, api.ts +3 · +42 −7");
  });

  it("omits the count when every file is named, and is empty with no diff", () => {
    expect(
      describeTurnChange({ files: [file("a.ts")], fileCount: 1, additions: 3, deletions: 0 }),
    ).toBe("a.ts · +3 −0");
    expect(describeTurnChange(null)).toBe("");
  });
});

describe("whatIsLeft", () => {
  it("takes the first sentence that names a follow-up or TODO", () => {
    expect(
      whatIsLeft(
        "Fixed the race in the queue. Tests pass.\n\nNext step: wire the retry button. Also a TODO in api.ts.",
      ),
    ).toBe("Next step: wire the retry button.");
    expect(whatIsLeft("Done. The docs still need a screenshot.")).toBe(
      "The docs still need a screenshot.",
    );
    expect(whatIsLeft("- [ ] TODO: drop the old flag")).toBe("- [ ] TODO: drop the old flag");
  });

  it("ignores code blocks and words that only contain a keyword", () => {
    expect(whatIsLeft("All done.\n```ts\n// TODO later\n```\nThe todolist view renders.")).toBe("");
  });

  it("takes the first item under a follow-up heading or bold label", () => {
    expect(whatIsLeft("Done.\n\n## Next steps\n\n- Wire the retry button. Then ship.")).toBe(
      "Wire the retry button.",
    );
    expect(whatIsLeft("Done.\n**Next steps:**\n1. Add the docs screenshot")).toBe(
      "Add the docs screenshot",
    );
    expect(whatIsLeft("Done.\n__Follow-ups__:\n* Drop the old flag")).toBe("Drop the old flag");
  });

  it("skips negated follow-ups", () => {
    expect(whatIsLeft("No follow-ups needed. Nothing remaining.")).toBe("");
    expect(whatIsLeft("There is none left to do. The docs still need a screenshot.")).toBe(
      "The docs still need a screenshot.",
    );
    expect(whatIsLeft("Tests pass, but the cache still needs a TTL.")).toBe(
      "Tests pass, but the cache still needs a TTL.",
    );
  });

  it("does not read a direction as work left", () => {
    expect(whatIsLeft("Moved the padding from left to right.")).toBe("");
  });

  it("is empty with no follow-up or no message", () => {
    expect(whatIsLeft("Shipped the fix. Everything passes.")).toBe("");
    expect(whatIsLeft(null)).toBe("");
  });
});

describe("latestSettledThread", () => {
  it("picks the project's newest settle and skips unsettled and other projects", () => {
    const threads = [
      thread("a", "p1", "2026-12-17T08:00:00.000Z"),
      thread("b", "p1", "2026-12-17T11:00:00.000Z"),
      thread("c", "p1", null),
      thread("d", "p2", "2026-12-17T12:00:00.000Z"),
    ];
    expect(latestSettledThread(threads, "p1")).toMatchObject({
      thread: { key: "env:b" },
      settledAt: "2026-12-17T11:00:00.000Z",
    });
    expect(latestSettledThread(threads, "p3")).toBeNull();
  });
});

describe("noteIsCurrent", () => {
  const settled = { settledAt: "2026-12-17T11:00:00.000Z" };
  const note = { threadKey: "env:b", settledAt: settled.settledAt, changed: "", left: "" };

  it("keeps an edited or cleared note for the same settle", () => {
    expect(noteIsCurrent(note, settled)).toBe(true);
  });

  it("keeps the note when another thread settled at the same time", () => {
    expect(noteIsCurrent({ ...note, threadKey: "env:x" }, settled)).toBe(true);
  });

  it("keeps an edit when the newest settle is undone and an older one is latest again", () => {
    expect(noteIsCurrent(note, { settledAt: "2026-12-17T09:00:00.000Z" })).toBe(true);
  });

  it("asks for a new note after a newer settle or none yet", () => {
    expect(noteIsCurrent(note, { settledAt: "2026-12-17T12:00:00.000Z" })).toBe(false);
    expect(noteIsCurrent(undefined, settled)).toBe(false);
  });
});
