import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";

import { forecastExhaustion, quotaWindowMs } from "./quotaForecast.logic";
import { clampPercent, quotaWindowName } from "./quotaMeter.logic";
import { parseIsoMs } from "./localTime.logic";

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
    const resetsAt = parseIsoMs(window.resetsAt);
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

export const WARN_USED_PERCENT = 90;
export const WARN_FORECAST_MS = 60 * 60_000;

/** At 90% or more, or on course to run out within the hour and before the reset. */
function isPressed(limit: LaunchLimit, now: number): boolean {
  return (
    limit.usedPercent >= WARN_USED_PERCENT ||
    (limit.exhaustsAt !== null && limit.exhaustsAt - now <= WARN_FORECAST_MS)
  );
}

/** An unknown reset sorts last. */
const resetOrder = (limit: LaunchLimit) => limit.resetsAt ?? Infinity;

/**
 * The limit to warn about. Every exhausted limit blocks, so the last of those to reset wins;
 * otherwise the fullest pressed one does, and the sooner reset breaks a tie.
 */
export function launchWarning(limits: ReadonlyArray<LaunchLimit>, now: number): LaunchLimit | null {
  const exhausted = limits.filter((limit) => limit.exhausted);
  if (exhausted.length > 0) {
    return exhausted.reduce((last, limit) => (resetOrder(limit) > resetOrder(last) ? limit : last));
  }
  return (
    limits
      .filter((limit) => isPressed(limit, now))
      .toSorted(
        (left, right) =>
          right.usedPercent - left.usedPercent || resetOrder(left) - resetOrder(right),
      )[0] ?? null
  );
}

/** When fresh quota arrives: the warned limit's reset, or the next reset when none is warned. */
export function launchResetAt(limits: ReadonlyArray<LaunchLimit>, now: number): number | null {
  const warning = launchWarning(limits, now);
  if (warning) return warning.resetsAt;
  const resets = limits.flatMap((limit) => (limit.resetsAt === null ? [] : [limit.resetsAt]));
  return resets.length === 0 ? null : Math.min(...resets);
}

/** Dearest first. Neon leads because Antigravity meters it apart from its Claude models. */
const COST_ORDER = ["neon", "fable", "opus", "sonnet", "haiku"] as const;
type CostTier = (typeof COST_ORDER)[number];
export type CheaperTier = "sonnet" | "haiku";
const CHEAPER_TIERS: ReadonlyArray<CheaperTier> = ["sonnet", "haiku"];

function costTier(slug: string): CostTier | null {
  return COST_ORDER.find((tier) => slug.toLowerCase().includes(tier)) ?? null;
}

export interface LaunchCandidate {
  readonly key: string;
  readonly selection: { readonly instanceId: string; readonly model: string };
  readonly isLegacy: boolean;
  readonly limits: ReadonlyArray<LaunchLimit>;
}

/**
 * Sonnet, else Haiku, on the same provider instance. A limit both models share is fine while it
 * has room, since the cheaper model burns less of it; a model with pressure of its own is not.
 */
export function pickCheaperModel<Candidate extends LaunchCandidate>(
  current: Candidate,
  candidates: ReadonlyArray<Candidate>,
  now: number,
): { readonly tier: CheaperTier; readonly candidate: Candidate } | null {
  const currentTier = costTier(current.selection.model);
  if (currentTier === null) return null;
  const shared = new Set(current.limits.map((limit) => limit.id));
  for (const tier of CHEAPER_TIERS) {
    if (COST_ORDER.indexOf(tier) <= COST_ORDER.indexOf(currentTier)) continue;
    const candidate = candidates.find(
      (option) =>
        option.selection.instanceId === current.selection.instanceId &&
        !option.isLegacy &&
        costTier(option.selection.model) === tier &&
        !option.limits.some(
          (limit) => limit.exhausted || (!shared.has(limit.id) && isPressed(limit, now)),
        ),
    );
    if (candidate) return { tier, candidate };
  }
  return null;
}
