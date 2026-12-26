import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import { deriveQuotaMeterSnapshot, formatQuotaReset, MOCHA_MODEL_COLORS } from "./quotaMeter.logic";

const ENV_ID = EnvironmentId.make("env-local");
const NOW = Date.parse("2026-12-14T10:00:00.000Z");

function makeProvider(input: {
  readonly driver: string;
  readonly instanceId: string;
  readonly windows: readonly ServerProviderUsageWindow[];
  readonly enabled?: boolean;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.instanceId),
    driver: ProviderDriverKind.make(input.driver),
    enabled: input.enabled ?? true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-14T09:59:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-12-14T09:59:00.000Z",
      windows: input.windows,
    },
  };
}

function makePresentations(providers: readonly ServerProvider[]): LimitPresentations {
  return new Map([
    [
      ENV_ID,
      {
        entry: { target: { label: "Local" } },
        serverConfig: { providers },
      },
    ],
  ]);
}

const GEMINI_5H: ServerProviderUsageWindow = {
  id: "gemini-5h",
  kind: "session",
  label: "Gemini Models · 5-hour",
  usedPercent: 20,
  resetsAt: "2026-12-14T12:00:00.000Z",
  windowDurationMins: 300,
};
const GEMINI_WEEKLY: ServerProviderUsageWindow = {
  id: "gemini-weekly",
  kind: "weekly",
  label: "Gemini Models · Weekly",
  usedPercent: 62,
  resetsAt: "2026-12-14T14:00:00.000Z",
  windowDurationMins: 10080,
};
const THIRD_PARTY_5H: ServerProviderUsageWindow = {
  id: "3p-5h",
  kind: "session",
  label: "Claude and GPT models · 5-hour",
  usedPercent: 0,
  resetsAt: "2026-12-14T13:00:00.000Z",
  windowDurationMins: 300,
};
const FIVE_HOUR: ServerProviderUsageWindow = {
  id: "five_hour",
  kind: "session",
  label: "Session",
  usedPercent: 15,
  resetsAt: "2026-12-14T12:30:00.000Z",
  windowDurationMins: 300,
};
const SEVEN_DAY: ServerProviderUsageWindow = {
  id: "seven_day",
  kind: "weekly",
  label: "Weekly",
  usedPercent: 40,
  resetsAt: "2026-12-17T11:30:00.000Z",
  windowDurationMins: 10080,
};
const MONTHLY_SPEND: ServerProviderUsageWindow = {
  id: "monthly_spend",
  kind: "monthly",
  label: "Monthly spend",
  usedPercent: 100,
};

function scopedWindow(id: string, displayName: string, usedPercent: number) {
  return {
    id,
    kind: "weekly",
    label: `Weekly · ${displayName}`,
    usedPercent,
    resetsAt: "2026-12-17T11:30:00.000Z",
    windowDurationMins: 10080,
  } satisfies ServerProviderUsageWindow;
}
const opusScoped = (usedPercent: number) => scopedWindow("seven_day_opus", "Opus", usedPercent);
const fableScoped = (usedPercent: number) => scopedWindow("seven_day_fable", "Fable", usedPercent);

const antigravity = (windows: readonly ServerProviderUsageWindow[]) =>
  makeProvider({ driver: "antigravity", instanceId: "antigravity-default", windows });
const claude = (windows: readonly ServerProviderUsageWindow[]) =>
  makeProvider({ driver: "claudeAgent", instanceId: "claude-default", windows });

describe("quotaMeter.logic", () => {
  it("collapses cleanly when neither Neon nor Fable exposes usage limits", () => {
    const snapshot = deriveQuotaMeterSnapshot(makePresentations([]), NOW);
    expect(snapshot.hasData).toBe(false);
    expect(snapshot.lanes).toEqual([]);
    expect(snapshot.details).toEqual([]);
    expect(snapshot.noteKind).toBeNull();
  });

  it("ignores disabled providers", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        makeProvider({
          driver: "antigravity",
          instanceId: "antigravity-default",
          enabled: false,
          windows: [GEMINI_WEEKLY],
        }),
      ]),
      NOW,
    );
    expect(snapshot.hasData).toBe(false);
  });

  it("maps Neon and Fable lanes with model hues and short kind sublabels", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([antigravity([GEMINI_5H, GEMINI_WEEKLY]), claude([FIVE_HOUR, SEVEN_DAY])]),
      NOW,
    );
    expect(snapshot.lanes).toEqual([
      expect.objectContaining({
        model: "neon",
        sublabel: null,
        color: MOCHA_MODEL_COLORS.neon,
        usedPercent: 62,
        exhausted: false,
      }),
      expect.objectContaining({
        model: "fable",
        sublabel: null,
        color: MOCHA_MODEL_COLORS.fable,
        usedPercent: 40,
        exhausted: false,
      }),
    ]);
    expect(snapshot.lanes[0]?.resetLabel).not.toBeNull();
    expect(snapshot.details.map((row) => [row.model, row.sublabel])).toEqual([
      ["neon", "5h"],
      ["neon", "weekly"],
      ["claude", "5h"],
      ["claude", "weekly"],
    ]);
    expect(snapshot.details.find((row) => row.model === "claude")?.color).toBe(
      MOCHA_MODEL_COLORS.claude,
    );
    expect(snapshot.noteKind).toBeNull();
  });

  it("forecasts exhaustion only for rows that run out before their reset", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        antigravity([GEMINI_5H, GEMINI_WEEKLY]),
        claude([SEVEN_DAY, fableScoped(80), opusScoped(100)]),
      ]),
      NOW,
    );
    expect(snapshot.details.map((row) => [row.model, row.exhaustsAt])).toEqual([
      ["neon", null],
      ["neon", null],
      ["claude", null],
      ["fable", Date.parse("2026-12-15T09:37:30.000Z")],
      ["opus", null],
    ]);
  });

  it("never attributes Antigravity 3p windows to Neon", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([antigravity([GEMINI_WEEKLY, { ...THIRD_PARTY_5H, usedPercent: 100 }])]),
      NOW,
    );
    expect(snapshot.lanes).toEqual([
      expect.objectContaining({ model: "neon", usedPercent: 62, exhausted: false }),
    ]);
    const thirdParty = snapshot.details.find((row) => row.key.endsWith(":3p-5h"));
    expect(thirdParty).toMatchObject({
      model: "agy3p",
      sublabel: "5h",
      color: MOCHA_MODEL_COLORS.agy3p,
      exhausted: true,
    });
    expect(thirdParty?.color).not.toBe(MOCHA_MODEL_COLORS.neon);
    expect(snapshot.noteKind).toBeNull();
  });

  it("shows no Neon lane when only 3p windows report", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([antigravity([THIRD_PARTY_5H])]),
      NOW,
    );
    expect(snapshot.hasData).toBe(false);
  });

  it("reports Neon out when a Gemini window is exhausted", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([antigravity([{ ...GEMINI_5H, usedPercent: 100 }, GEMINI_WEEKLY])]),
      NOW,
    );
    expect(snapshot.lanes[0]).toMatchObject({ model: "neon", exhausted: true, usedPercent: 100 });
    expect(snapshot.noteKind).toBe("neon_out");
  });

  it.each([
    ["five_hour", { ...FIVE_HOUR, usedPercent: 100 }, SEVEN_DAY],
    ["seven_day", FIVE_HOUR, { ...SEVEN_DAY, usedPercent: 100 }],
  ])("an exhausted %s window blocks Opus too", (_id, session, weekly) => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([claude([session, weekly, opusScoped(24)])]),
      NOW,
    );
    expect(snapshot.lanes[0]).toMatchObject({ model: "fable", exhausted: true });
    expect(snapshot.details.find((row) => row.model === "opus")).toMatchObject({
      color: MOCHA_MODEL_COLORS.opus,
      sublabel: "weekly",
      exhausted: false,
    });
    expect(snapshot.noteKind).toBe("fable_out");
  });

  it("offers Opus only when a Fable-scoped weekly window is exhausted", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([claude([FIVE_HOUR, SEVEN_DAY, fableScoped(100), opusScoped(24)])]),
      NOW,
    );
    expect(snapshot.noteKind).toBe("fable_out_opus_available");
    expect(snapshot.details.find((row) => row.key.endsWith(":seven_day_fable"))).toMatchObject({
      model: "fable",
      exhausted: true,
    });
  });

  it("marks the Fable lane out when only Fable's weekly bucket is exhausted", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        claude([
          { ...FIVE_HOUR, usedPercent: 12 },
          { ...SEVEN_DAY, usedPercent: 79 },
          fableScoped(100),
        ]),
      ]),
      NOW,
    );
    expect(snapshot.lanes[0]).toMatchObject({
      model: "fable",
      exhausted: true,
      usedPercent: 100,
      resetsAt: Date.parse("2026-12-17T11:30:00.000Z"),
    });
    expect(
      snapshot.details.map((row) => [
        `${row.model} ${row.sublabel}`,
        row.usedPercent,
        row.exhausted,
      ]),
    ).toEqual([
      ["claude 5h", 12, false],
      ["claude weekly", 79, false],
      ["fable weekly", 100, true],
    ]);
    expect(snapshot.details.find((row) => row.model === "fable")?.color).toBe(
      MOCHA_MODEL_COLORS.fable,
    );
    expect(snapshot.noteKind).toBe("fable_out_opus_available");
  });

  it.each([
    ["the Fable bucket is fuller", 40, 85, 85],
    ["the all-model weekly is fuller", 90, 50, 90],
  ])("shows the fuller weekly on the Fable lane when %s", (_case, weekly, fable, expected) => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        claude([FIVE_HOUR, { ...SEVEN_DAY, usedPercent: weekly }, fableScoped(fable)]),
      ]),
      NOW,
    );
    expect(snapshot.lanes[0]).toMatchObject({
      model: "fable",
      usedPercent: expected,
      exhausted: false,
    });
  });

  it("falls back to the all-model windows without a Fable bucket", () => {
    const weekly = deriveQuotaMeterSnapshot(
      makePresentations([claude([FIVE_HOUR, SEVEN_DAY])]),
      NOW,
    );
    expect(weekly.lanes[0]).toMatchObject({ model: "fable", usedPercent: 40 });
    const session = deriveQuotaMeterSnapshot(makePresentations([claude([FIVE_HOUR])]), NOW);
    expect(session.lanes[0]).toMatchObject({ model: "fable", usedPercent: 15 });
  });

  it("orders popover rows Neon, AGY 3P, Claude, Fable, Opus, Sonnet, monthly", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        antigravity([GEMINI_WEEKLY, THIRD_PARTY_5H, GEMINI_5H]),
        claude([
          MONTHLY_SPEND,
          scopedWindow("seven_day_sonnet", "Sonnet", 5),
          opusScoped(24),
          fableScoped(30),
          SEVEN_DAY,
          FIVE_HOUR,
        ]),
      ]),
      NOW,
    );
    expect(snapshot.details.map((row) => `${row.model} ${row.sublabel}`)).toEqual([
      "neon 5h",
      "neon weekly",
      "agy3p 5h",
      "claude 5h",
      "claude weekly",
      "fable weekly",
      "opus weekly",
      "sonnet weekly",
      "claudeSpend monthly",
    ]);
  });

  it("does not offer Opus when its own scoped window is exhausted too", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([claude([FIVE_HOUR, SEVEN_DAY, fableScoped(100), opusScoped(100)])]),
      NOW,
    );
    expect(snapshot.noteKind).toBe("fable_out");
  });

  it("keeps monthly spend in the details without marking Fable out", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([claude([MONTHLY_SPEND, FIVE_HOUR, SEVEN_DAY])]),
      NOW,
    );
    expect(snapshot.lanes[0]).toMatchObject({ model: "fable", usedPercent: 40, exhausted: false });
    expect(snapshot.details.find((row) => row.key.endsWith(":monthly_spend"))).toMatchObject({
      model: "claudeSpend",
      sublabel: "monthly",
      exhausted: true,
    });
    expect(snapshot.noteKind).toBeNull();
  });

  it("does not treat a full window whose reset has passed as exhausted", () => {
    const pastReset = "2026-12-14T09:00:00.000Z";
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        antigravity([{ ...GEMINI_5H, usedPercent: 100, resetsAt: pastReset }]),
        claude([{ ...SEVEN_DAY, usedPercent: 100, resetsAt: pastReset }]),
      ]),
      NOW,
    );
    expect(snapshot.lanes.map((lane) => lane.exhausted)).toEqual([false, false]);
    expect(snapshot.lanes.map((lane) => lane.resetLabel)).toEqual([null, null]);
    expect(snapshot.details.some((row) => row.exhausted)).toBe(false);
    expect(snapshot.noteKind).toBeNull();
  });

  it("uses the latest probe time when the reference clock is stale", () => {
    const snapshot = deriveQuotaMeterSnapshot(
      makePresentations([
        claude([{ ...SEVEN_DAY, usedPercent: 100, resetsAt: "2026-12-14T09:30:00.000Z" }]),
      ]),
      Date.parse("2026-12-14T09:00:00.000Z"),
    );
    expect(snapshot.lanes[0]?.exhausted).toBe(false);
  });

  describe("pinned rows", () => {
    const fullPresentations = makePresentations([
      antigravity([GEMINI_5H, GEMINI_WEEKLY]),
      claude([FIVE_HOUR, SEVEN_DAY, fableScoped(30)]),
    ]);
    const NEON_5H = "antigravity:session:gemini-5h";
    const NEON_WEEKLY = "antigravity:weekly:gemini-weekly";
    const CLAUDE_WEEKLY = "claudeAgent:weekly:seven_day";
    const FABLE_WEEKLY = "claudeAgent:weekly:seven_day_fable";

    it("auto mode keys the smart lanes to their detail rows and marks those rows pinned", () => {
      const snapshot = deriveQuotaMeterSnapshot(fullPresentations, NOW);
      expect(snapshot.isCustomized).toBe(false);
      expect(snapshot.lanes.map((lane) => [lane.key, lane.model, lane.sublabel])).toEqual([
        [NEON_WEEKLY, "neon", null],
        [CLAUDE_WEEKLY, "fable", null],
      ]);
      expect(snapshot.details.filter((row) => row.pinned).map((row) => row.key)).toEqual([
        NEON_WEEKLY,
        CLAUDE_WEEKLY,
      ]);
    });

    it("shows pinned rows in popover order with sublabels", () => {
      const snapshot = deriveQuotaMeterSnapshot(fullPresentations, NOW, [
        FABLE_WEEKLY,
        NEON_5H,
        NEON_WEEKLY,
      ]);
      expect(snapshot.isCustomized).toBe(true);
      expect(snapshot.lanes.map((lane) => [lane.model, lane.sublabel, lane.usedPercent])).toEqual([
        ["neon", "5h", 20],
        ["neon", "weekly", 62],
        ["fable", "weekly", 30],
      ]);
      expect(snapshot.details.filter((row) => row.pinned).map((row) => row.key)).toEqual([
        NEON_5H,
        NEON_WEEKLY,
        FABLE_WEEKLY,
      ]);
    });

    it("keeps hasData with no lanes when every row is unpinned", () => {
      const snapshot = deriveQuotaMeterSnapshot(fullPresentations, NOW, []);
      expect(snapshot.hasData).toBe(true);
      expect(snapshot.lanes).toEqual([]);
      expect(snapshot.details.length).toBeGreaterThan(0);
      expect(snapshot.details.some((row) => row.pinned)).toBe(false);
    });

    it("ignores stale pinned keys that no longer match a limit", () => {
      const snapshot = deriveQuotaMeterSnapshot(fullPresentations, NOW, [
        "claudeAgent:weekly:seven_day_opus",
        NEON_5H,
      ]);
      expect(snapshot.lanes.map((lane) => lane.key)).toEqual([NEON_5H]);
      const allStale = deriveQuotaMeterSnapshot(fullPresentations, NOW, ["gone:weekly:x"]);
      expect(allStale).toMatchObject({ hasData: true, lanes: [], isCustomized: true });
    });
  });

  it("formats past or missing reset timestamps as null", () => {
    expect(formatQuotaReset(null, NOW)).toBeNull();
    expect(formatQuotaReset(NOW - 1000, NOW)).toBeNull();
    expect(formatQuotaReset(NOW + 60_000, NOW)).not.toBeNull();
  });
});
