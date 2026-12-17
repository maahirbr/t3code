import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";

import { forecastExhaustion, quotaWindowMs } from "./quotaForecast.logic";
import { clampPercent, quotaWindowName } from "./quotaMeter.logic";

/** One usage window that meters the selected model. */
export interface LaunchLimit {
  readonly id: string;
  readonly name: string;
  readonly usedPercent: number;
  readonly exhausted: boolean;
  readonly resetsAt: number | null;
  readonly exhaustsAt: number | null;
}

const CLAUDE_SCOPED_PREFIX = "seven_day_";

/** Which windows meter a model, by the same provider rules as `exhaustedUsageWindow`. */
function windowMetersModel(
  driver: string,
  window: ServerProviderUsageWindow,
  windows: ReadonlyArray<ServerProviderUsageWindow>,
  model: string,
): boolean {
  if (window.modelIds && !window.modelIds.includes(model)) return false;
  if (window.providerIds && !window.providerIds.includes(model.split("/")[0] ?? "")) return false;
  switch (driver) {
    case "claudeAgent": {
      // The extra-usage budget pays for runs past the plan windows; it never blocks a launch.
      if (window.id === "monthly_spend") return false;
      if (!window.id.startsWith(CLAUDE_SCOPED_PREFIX)) return true;
      const token = model.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      return token.includes(window.id.slice(CLAUDE_SCOPED_PREFIX.length));
    }
    case "antigravity": {
      const pool = window.id.match(/^(gemini|3p)-/)?.[1];
      const family = model.match(/^(gemini|claude|gpt)-/)?.[1];
      if (pool === undefined || family === undefined) return true;
      return (pool === "gemini") === (family === "gemini");
    }
    case "cursor":
      return /^(auto|default|grok|composer)/.test(model)
        ? window.id === "autoPercentUsed"
        : window.id === "apiPercentUsed";
    case "codex":
      return (
        window.id !== "individual" ||
        !windows.some((other) => other.id === "primary" || other.id === "secondary")
      );
    case "opencode":
      return !window.id.startsWith("go_") || model.startsWith("opencode-go/");
    default:
      return true;
  }
}

/** The limits on one model. A window whose reset has passed is stale, so it is left out. */
export function launchLimits(
  provider: Pick<ServerProvider, "driver" | "usageLimits">,
  model: string,
  now: number,
): ReadonlyArray<LaunchLimit> {
  const windows = provider.usageLimits?.windows ?? [];
  return windows.flatMap((window) => {
    if (!windowMetersModel(provider.driver, window, windows, model)) return [];
    const parsedReset = window.resetsAt ? Date.parse(window.resetsAt) : NaN;
    const resetsAt = Number.isFinite(parsedReset) ? parsedReset : null;
    if (resetsAt !== null && resetsAt <= now) return [];
    const usedPercent = clampPercent(window.usedPercent);
    return [
      {
        id: window.id,
        name: quotaWindowName(provider.driver, window) ?? window.label,
        usedPercent,
        exhausted: usedPercent >= 100,
        resetsAt,
        exhaustsAt: forecastExhaustion({
          usedPercent: window.usedPercent,
          resetsAt,
          windowMs: quotaWindowMs(window.kind),
          now,
        }),
      },
    ];
  });
}

/** Every exhausted limit blocks, so the last one to reset decides. An unknown reset sorts last. */
function lastExhaustedLimit(limits: ReadonlyArray<LaunchLimit>): LaunchLimit | null {
  return (
    limits
      .filter((limit) => limit.exhausted)
      .toSorted((left, right) => (right.resetsAt ?? Infinity) - (left.resetsAt ?? Infinity))[0] ??
    null
  );
}

/** When fresh quota arrives: past every exhausted limit, or the next reset when none is. */
export function launchResetAt(limits: ReadonlyArray<LaunchLimit>): number | null {
  const blocking = lastExhaustedLimit(limits);
  if (blocking) return blocking.resetsAt;
  const resets = limits.flatMap((limit) => (limit.resetsAt === null ? [] : [limit.resetsAt]));
  return resets.length === 0 ? null : Math.min(...resets);
}
