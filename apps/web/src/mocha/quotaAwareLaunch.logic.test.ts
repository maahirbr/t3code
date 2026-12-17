import { ProviderDriverKind, type ServerProviderUsageWindow } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { launchLimits, launchResetAt } from "./quotaAwareLaunch.logic";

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

describe("launchResetAt", () => {
  it("takes the next reset while nothing is exhausted", () => {
    expect(
      launchResetAt(claude(FABLE, usage("five_hour", 20, 4), usage("seven_day", 30, 90))),
    ).toBe(NOW + 4 * HOUR);
  });

  it("waits for every exhausted limit, and offers nothing when one has no known reset", () => {
    const session = usage("five_hour", 100, 2);
    expect(launchResetAt(claude(FABLE, session, usage("seven_day_fable", 100, 50)))).toBe(
      NOW + 50 * HOUR,
    );
    expect(launchResetAt(claude(FABLE, session, usage("seven_day_fable", 100, null)))).toBeNull();
    expect(launchResetAt([])).toBeNull();
  });
});
