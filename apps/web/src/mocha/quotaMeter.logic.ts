import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";

import { forecastExhaustion, quotaWindowMs } from "./quotaForecast.logic";

export const MOCHA_MODEL_COLORS = {
  neon: "#30c3f8",
  fable: "#fb58e2",
  opus: "#14e900",
  sonnet: "#ffd200",
  agy3p: "var(--muted-foreground)",
  claude: "var(--muted-foreground)",
  claudeSpend: "var(--muted-foreground)",
} as const;

export type QuotaModelKey = keyof typeof MOCHA_MODEL_COLORS;

const MODEL_NAMES: Record<QuotaModelKey, string> = {
  neon: "Neon",
  fable: "Fable",
  opus: "Opus",
  sonnet: "Sonnet",
  agy3p: "AGY 3P",
  claude: "Claude",
  claudeSpend: "Claude",
};

export type QuotaNoteKind = "fable_out_opus_available" | "fable_out" | "neon_out";

/** `key` names the detail row this lane shows. Auto lanes leave `sublabel` null to stay terse. */
export interface QuotaLane {
  readonly key: string;
  readonly model: QuotaModelKey;
  readonly sublabel: string | null;
  readonly color: string;
  readonly usedPercent: number;
  readonly exhausted: boolean;
  readonly resetsAt: number | null;
  readonly resetLabel: string | null;
}

export interface QuotaDetailRow {
  readonly key: string;
  readonly model: QuotaModelKey;
  readonly sublabel: string | null;
  readonly color: string;
  readonly usedPercent: number;
  readonly exhausted: boolean;
  readonly resetsAt: number | null;
  readonly resetLabel: string | null;
  readonly exhaustsAt: number | null;
  readonly pinned: boolean;
}

export interface QuotaMeterSnapshot {
  readonly lanes: readonly QuotaLane[];
  readonly details: readonly QuotaDetailRow[];
  readonly noteKind: QuotaNoteKind | null;
  readonly hasData: boolean;
  readonly isCustomized: boolean;
}

type QuotaDriver = "antigravity" | "claudeAgent";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const KIND_SUBLABELS: Partial<Record<LimitPoolWindow["kind"], string>> = {
  session: "5h",
  weekly: "weekly",
  monthly: "monthly",
};

// Mirrors claudeUsageLimits.ts: five_hour and seven_day block every model, seven_day_* only its own.
const CLAUDE_PRIMARY_IDS = new Set(["five_hour", "seven_day"]);
const CLAUDE_SCOPED_PREFIX = "seven_day_";

const DETAIL_MODEL_ORDER: readonly QuotaModelKey[] = [
  "neon",
  "agy3p",
  "claude",
  "fable",
  "opus",
  "sonnet",
  "claudeSpend",
];
const DETAIL_KIND_ORDER: readonly LimitPoolWindow["kind"][] = ["session", "weekly", "monthly"];

function orderRank<T>(order: readonly T[], value: T): number {
  const index = order.indexOf(value);
  return index === -1 ? order.length : index;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatQuotaReset(resetsAt: number | null, now: number): string | null {
  if (resetsAt === null || !Number.isFinite(resetsAt) || resetsAt <= now) return null;
  const resetDate = new Date(resetsAt);
  const nowDate = new Date(now);
  const time = `${pad2(resetDate.getHours())}:${pad2(resetDate.getMinutes())}`;
  const sameDay =
    resetDate.getFullYear() === nowDate.getFullYear() &&
    resetDate.getMonth() === nowDate.getMonth() &&
    resetDate.getDate() === nowDate.getDate();
  if (sameDay) return time;
  return `${resetDate.getDate()} ${MONTHS[resetDate.getMonth()]} ${time}`;
}

export function compactWindow(sublabel: string | null): string | null {
  if (sublabel === "weekly") return "7d";
  if (sublabel === "monthly") return "mo";
  return sublabel;
}

export function quotaName(model: QuotaModelKey, sublabel: string | null): string {
  const win = compactWindow(sublabel);
  return win ? `${MODEL_NAMES[model]} ${win}` : MODEL_NAMES[model];
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function parseReset(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function earliestFutureReset(window: LimitPoolWindow, now: number): number | null {
  let earliest: number | null = null;
  for (const member of window.members) {
    const at = parseReset(member.window.resetsAt);
    if (at !== null && at > now && (earliest === null || at < earliest)) earliest = at;
  }
  return earliest;
}

// Same rule as exhaustedUsageWindow: a window whose reset clock has passed is usable again.
function isExhausted(window: LimitPoolWindow, now: number): boolean {
  if (clampPercent(window.usedPercent) < 100) return false;
  return window.members.every((member) => {
    const at = parseReset(member.window.resetsAt);
    return at === null || at > now;
  });
}

function isClaudeScoped(window: Pick<LimitPoolWindow, "id">): boolean {
  return window.id.startsWith(CLAUDE_SCOPED_PREFIX);
}

function claudeScopedModel(
  window: Pick<LimitPoolWindow, "id">,
): "opus" | "sonnet" | "fable" | null {
  const scope = window.id.slice(CLAUDE_SCOPED_PREFIX.length);
  if (scope.includes("opus")) return "opus";
  if (scope.includes("sonnet")) return "sonnet";
  if (scope.includes("fable")) return "fable";
  return null;
}

function isPrimaryCandidate(driver: QuotaDriver, window: LimitPoolWindow): boolean {
  return driver === "antigravity" && window.id.startsWith("gemini-");
}

function isFableScoped(window: LimitPoolWindow): boolean {
  return isClaudeScoped(window) && claudeScopedModel(window) === "fable";
}

// The Fable lane is blocked by the all-model windows and by Fable's own weekly bucket.
function pickFableWindow(windows: readonly LimitPoolWindow[], now: number): LimitPoolWindow | null {
  const fableScoped = windows.find(isFableScoped);
  const weekly = windows.find((window) => window.id === "seven_day");
  const session = windows.find((window) => window.id === "five_hour");
  const blocking = [fableScoped, weekly, session].filter(
    (window): window is LimitPoolWindow => window !== undefined,
  );
  const exhausted = blocking.find((window) => isExhausted(window, now));
  if (exhausted) return exhausted;
  if (fableScoped && weekly) {
    return clampPercent(weekly.usedPercent) > clampPercent(fableScoped.usedPercent)
      ? weekly
      : fableScoped;
  }
  return weekly ?? session ?? fableScoped ?? null;
}

function pickPrimaryWindow(
  driver: QuotaDriver,
  windows: readonly LimitPoolWindow[],
  now: number,
): LimitPoolWindow | null {
  if (driver === "claudeAgent") return pickFableWindow(windows, now);
  const pool = windows.filter((window) => isPrimaryCandidate(driver, window));
  return (
    pool.find((window) => isExhausted(window, now)) ??
    pool.find((window) => window.kind === "weekly") ??
    pool.find((window) => window.kind === "session") ??
    pool[0] ??
    null
  );
}

function detailModel(
  driver: QuotaDriver,
  window: Pick<LimitPoolWindow, "id">,
): QuotaModelKey | null {
  if (driver === "antigravity") {
    if (window.id.startsWith("gemini-")) return "neon";
    if (window.id.startsWith("3p-")) return "agy3p";
    return null;
  }
  if (CLAUDE_PRIMARY_IDS.has(window.id)) return "claude";
  if (window.id === "monthly_spend") return "claudeSpend";
  if (isClaudeScoped(window)) return claudeScopedModel(window);
  return null;
}

/** `Fable 7d` for the windows the meter knows, null for any other provider or window. */
export function quotaWindowName(
  driver: string,
  window: Pick<LimitPoolWindow, "id" | "kind">,
): string | null {
  if (driver !== "antigravity" && driver !== "claudeAgent") return null;
  const model = detailModel(driver, window);
  return model ? quotaName(model, KIND_SUBLABELS[window.kind] ?? null) : null;
}

function detailKey(driver: QuotaDriver, window: LimitPoolWindow): string {
  return `${driver}:${window.kind}:${window.id}`;
}

function buildLane(
  driver: QuotaDriver,
  pool: LimitPool | undefined,
  now: number,
): QuotaLane | null {
  if (!pool) return null;
  const primary = pickPrimaryWindow(driver, pool.windows, now);
  if (!primary) return null;
  const exhausted = isExhausted(primary, now);
  const resetsAt = earliestFutureReset(primary, now);
  const model = driver === "antigravity" ? "neon" : "fable";
  return {
    key: detailKey(driver, primary),
    model,
    sublabel: null,
    color: MOCHA_MODEL_COLORS[model],
    usedPercent: clampPercent(primary.usedPercent),
    exhausted,
    resetsAt,
    resetLabel: formatQuotaReset(resetsAt, now),
  };
}

function buildDetailRows(
  driver: QuotaDriver,
  pool: LimitPool | undefined,
  now: number,
): readonly Omit<QuotaDetailRow, "pinned">[] {
  if (!pool) return [];
  const rows = pool.windows.flatMap((window) => {
    const model = detailModel(driver, window);
    if (!model) return [];
    const resetsAt = earliestFutureReset(window, now);
    const exhausted = isExhausted(window, now);
    return [
      {
        kind: window.kind,
        key: detailKey(driver, window),
        model,
        sublabel: KIND_SUBLABELS[window.kind] ?? null,
        color: MOCHA_MODEL_COLORS[model],
        usedPercent: clampPercent(window.usedPercent),
        exhausted,
        resetsAt,
        resetLabel: formatQuotaReset(resetsAt, now),
        exhaustsAt: exhausted
          ? null
          : forecastExhaustion({
              usedPercent: window.usedPercent,
              resetsAt,
              windowMs: quotaWindowMs(window.kind),
              now,
            }),
      },
    ];
  });
  return rows
    .toSorted(
      (left, right) =>
        orderRank(DETAIL_MODEL_ORDER, left.model) - orderRank(DETAIL_MODEL_ORDER, right.model) ||
        orderRank(DETAIL_KIND_ORDER, left.kind) - orderRank(DETAIL_KIND_ORDER, right.kind),
    )
    .map(({ kind: _kind, ...row }) => row);
}

function claudeNote(pool: LimitPool | undefined, now: number): QuotaNoteKind | null {
  if (!pool) return null;
  const exhausted = pool.windows.filter((window) => isExhausted(window, now));
  if (exhausted.some((window) => CLAUDE_PRIMARY_IDS.has(window.id))) return "fable_out";
  const scoped = exhausted.filter(isClaudeScoped).map(claudeScopedModel);
  if (!scoped.includes("fable")) return null;
  return scoped.includes("opus") ? "fable_out" : "fable_out_opus_available";
}

export function deriveQuotaMeterSnapshot(
  presentations: LimitPresentations,
  referenceNow: number,
  pinnedKeys: readonly string[] | null = null,
): QuotaMeterSnapshot {
  const accounts = collectLimitAccounts(presentations);
  // A fresh probe proves its clock has advanced, so stale mount time cannot mark a reset window out.
  const now = accounts.reduce((latest, account) => {
    const checkedAt = Date.parse(account.limits.checkedAt);
    return Number.isFinite(checkedAt) ? Math.max(latest, checkedAt) : latest;
  }, referenceNow);
  const pools = collectLimitPools(accounts, now);
  const antigravityPool = pools.find((pool) => pool.driver === "antigravity");
  const claudePool = pools.find((pool) => pool.driver === "claudeAgent");

  const neonLane = buildLane("antigravity", antigravityPool, now);
  const fableLane = buildLane("claudeAgent", claudePool, now);
  const autoLanes = [neonLane, fableLane].filter((lane): lane is QuotaLane => lane !== null);

  const rows = [
    ...buildDetailRows("antigravity", antigravityPool, now),
    ...buildDetailRows("claudeAgent", claudePool, now),
  ];
  const shownKeys = new Set(pinnedKeys ?? autoLanes.map((lane) => lane.key));
  const details = rows.map((row) => ({ ...row, pinned: shownKeys.has(row.key) }));
  const lanes =
    pinnedKeys === null
      ? autoLanes
      : details.filter((row) => row.pinned).map(({ pinned: _pinned, ...row }): QuotaLane => row);

  const noteKind = claudeNote(claudePool, now) ?? (neonLane?.exhausted ? "neon_out" : null);

  // Pinning nothing must still leave a way back in, so details alone count as data.
  return {
    lanes,
    details,
    noteKind,
    hasData: autoLanes.length > 0 || (pinnedKeys !== null && details.length > 0),
    isCustomized: pinnedKeys !== null,
  };
}
