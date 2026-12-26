import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  launchLimits,
  launchResetAt,
  launchWarning,
  pickCheaperModel,
} from "./quotaAwareLaunch.logic";

const NOW = Date.parse("2026-12-17T10:00:00.000Z");
const HOUR = 3_600_000;
const FABLE = "claude-fable-5-2";
const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";

/** Session windows are 5 hours long, so a reset in 4 hours means 1 hour has passed. */
function usage(
  id: string,
  usedPercent: number,
  resetsInHours: number | null,
  extra: Partial<ServerProviderUsageWindow> = {},
): ServerProviderUsageWindow {
  return {
    id,
    kind: /^five_hour$|-5h$|^primary$/.test(id) ? "session" : "weekly",
    label: id,
    usedPercent,
    ...(resetsInHours === null
      ? {}
      : { resetsAt: new Date(NOW + resetsInHours * HOUR).toISOString() }),
    ...extra,
  };
}

function limits(driver: string, windows: readonly ServerProviderUsageWindow[], model: string) {
  return launchLimits(
    {
      driver: ProviderDriverKind.make(driver),
      usageLimits: { checkedAt: new Date(NOW).toISOString(), windows },
    },
    model,
    NOW,
  );
}

const claude = (model: string, ...windows: readonly ServerProviderUsageWindow[]) =>
  limits("claudeAgent", windows, model);

describe("launchLimits", () => {
  it.each([
    [FABLE, ["Claude 5h", "Claude 7d", "Fable 7d"]],
    [OPUS, ["Claude 5h", "Claude 7d", "Opus 7d"]],
    [SONNET, ["Claude 5h", "Claude 7d"]],
  ])("meters %s by the shared Claude windows and its own", (model, names) => {
    const found = claude(
      model,
      usage("five_hour", 10, 4),
      usage("seven_day", 10, 90),
      usage("seven_day_fable", 10, 90),
      usage("seven_day_opus", 10, 90),
      usage("monthly_spend", 100, null, { kind: "monthly" }),
    );
    expect(found.map((limit) => limit.name)).toEqual(names);
  });

  it.each([
    ["antigravity", "gemini-4-neon", ["gemini-5h"]],
    ["antigravity", SONNET, ["3p-5h"]],
    ["codex", "gpt-6", ["primary"]],
    ["cursor", "composer-3", ["autoPercentUsed"]],
    ["cursor", "claude-opus", ["apiPercentUsed"]],
    ["opencode", "anthropic/claude", []],
    ["opencode", "opencode-go/glm", ["go_weekly"]],
  ])("picks the %s windows for %s", (driver, model, ids) => {
    const windows = {
      antigravity: [usage("gemini-5h", 10, 4), usage("3p-5h", 10, 4)],
      codex: [usage("primary", 10, 4), usage("individual", 100, 90)],
      cursor: ["totalPercentUsed", "autoPercentUsed", "apiPercentUsed"].map((id) =>
        usage(id, 10, 90),
      ),
      opencode: [usage("go_weekly", 10, 90)],
    }[driver]!;
    expect(limits(driver, windows, model).map((limit) => limit.id)).toEqual(ids);
  });

  it("honours a window's own model list and drops a window whose reset has passed", () => {
    const windows = [
      usage("a", 95, 4, { modelIds: ["other"] }),
      usage("b", 95, -1),
      usage("c", 95, 4, { modelIds: ["mine"] }),
    ];
    expect(limits("muse", windows, "mine").map((limit) => limit.id)).toEqual(["c"]);
  });
});

describe("launchWarning", () => {
  const warned = (...windows: readonly ServerProviderUsageWindow[]) =>
    launchWarning(claude(FABLE, ...windows), NOW)?.id ?? null;

  it.each([
    // Four hours into a five hour window, 89% lasts another 30 minutes; 79% lasts 64.
    ["five_hour", 79, 1, null],
    ["five_hour", 89, 1, "five_hour"],
    // Weekly use this early in its window cannot run out within the hour.
    ["seven_day", 89, 100, null],
    ["seven_day", 90, 100, "seven_day"],
  ])("%s at %i%% with %i hours left warns about %s", (id, percent, hours, expected) => {
    expect(warned(usage(id, percent, hours))).toBe(expected);
  });

  it("shows the fullest limit, unless exhausted ones block for longer", () => {
    const weekly = usage("seven_day", 97, 90);
    expect(warned(usage("five_hour", 92, 1), weekly)).toBe("seven_day");
    expect(warned(usage("five_hour", 100, 1), weekly)).toBe("five_hour");
    expect(warned(usage("five_hour", 100, 1), usage("seven_day_fable", 100, 90))).toBe(
      "seven_day_fable",
    );
  });

  it("ignores pressure on another model's limit", () => {
    expect(warned(usage("seven_day_opus", 100, 90))).toBeNull();
  });
});

describe("launchResetAt", () => {
  it("takes the next reset without a warning, and the warned limit's reset with one", () => {
    const session = usage("five_hour", 20, 4);
    expect(launchResetAt(claude(FABLE, session, usage("seven_day", 30, 90)), NOW)).toBe(
      NOW + 4 * HOUR,
    );
    expect(launchResetAt(claude(FABLE, session, usage("seven_day", 95, 90)), NOW)).toBe(
      NOW + 90 * HOUR,
    );
  });

  it("offers nothing when an exhausted limit has no known reset", () => {
    const windows = [usage("five_hour", 100, 2), usage("seven_day_fable", 100, null)];
    expect(launchResetAt(claude(FABLE, ...windows), NOW)).toBeNull();
    expect(launchResetAt([], NOW)).toBeNull();
  });
});

describe("pickCheaperModel", () => {
  const HAIKU = "claude-haiku-5-5";
  const pick = (
    current: string,
    models: readonly string[],
    windows: readonly ServerProviderUsageWindow[],
    driver = "claudeAgent",
  ) => {
    const option = (model: string, instanceId = "main") => ({
      key: `${instanceId}/${model}`,
      selection: { instanceId, model },
      isLegacy: model.endsWith("-old"),
      limits: limits(driver, windows, model),
    });
    const options = [option(SONNET, "other"), ...models.map((model) => option(model))];
    return pickCheaperModel(option(current), options, NOW)?.candidate.key ?? null;
  };

  it("prefers Sonnet, then Haiku, on the same instance and never a dearer or legacy model", () => {
    const windows = [usage("five_hour", 93, 1)];
    expect(pick(FABLE, [HAIKU, "claude-sonnet-old", SONNET], windows)).toBe(`main/${SONNET}`);
    expect(pick(OPUS, [FABLE, HAIKU], windows)).toBe(`main/${HAIKU}`);
    expect(pick(SONNET, [FABLE, SONNET, HAIKU], windows)).toBe(`main/${HAIKU}`);
    expect(pick(HAIKU, [FABLE, SONNET, HAIKU], windows)).toBeNull();
    expect(pick(FABLE, [FABLE, OPUS], windows)).toBeNull();
    expect(pick("gpt-6", [SONNET], windows)).toBeNull();
  });

  it("skips a model that is out or pressed by a limit of its own", () => {
    const models = [SONNET, HAIKU];
    expect(pick(FABLE, models, [usage("five_hour", 100, 1)])).toBeNull();
    expect(pick(FABLE, models, [usage("seven_day_fable", 100, 90)])).toBe(`main/${SONNET}`);
    expect(
      pick(FABLE, models, [usage("seven_day_fable", 95, 90), usage("seven_day_sonnet", 95, 90)]),
    ).toBe(`main/${HAIKU}`);
  });

  it("moves Neon to the separate Claude pool on Antigravity", () => {
    const windows = [usage("gemini-5h", 100, 1), usage("3p-5h", 40, 4)];
    expect(pick("gemini-4-neon", [SONNET], windows, "antigravity")).toBe(`main/${SONNET}`);
  });
});
