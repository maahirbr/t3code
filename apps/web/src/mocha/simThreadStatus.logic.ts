import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { ThreadMuteLevel } from "./threadMute";

/** Hue = model (Taste rule 3). Unknown models stay neutral so colour never lies. */
export const SIM_MODEL_HUES = {
  fable: "#fb58e2",
  neon: "#30c3f8",
  sonnet: "#ffd200",
  opus: "#14e900",
} as const;

export const SIM_NEUTRAL_HUE = "rgba(242,242,242,.45)";
export const SIM_FAILED_HUE = "#f2423c";

export type SimModelFamily = keyof typeof SIM_MODEL_HUES | "unknown";

/** Matched in order: a slug like `gemini-4-neon` or an Antigravity instance reads as Neon. */
const FAMILY_PATTERNS: ReadonlyArray<readonly [SimModelFamily, RegExp]> = [
  ["fable", /fable/],
  ["opus", /opus/],
  ["sonnet", /sonnet/],
  ["neon", /neon|gemini|antigravity/],
];

export function resolveSimModelFamily(
  ...identifiers: ReadonlyArray<string | null | undefined>
): SimModelFamily {
  const haystack = identifiers
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLowerCase();
  for (const [family, pattern] of FAMILY_PATTERNS) {
    if (pattern.test(haystack)) return family;
  }
  return "unknown";
}

export function resolveSimModelHue(family: SimModelFamily): string {
  return family === "unknown" ? SIM_NEUTRAL_HUE : SIM_MODEL_HUES[family];
}

/** Form = state: solid needs you, ticker working, outline done, grey outline muted. */
export type SimStatusForm = "need" | "working" | "done" | "muted";

export interface SimStatusInput {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  readonly muteLevel: ThreadMuteLevel | null;
}

const NEEDS_YOU: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "request",
  "limited",
  "failed",
]);

/** Null keeps T3's own indicator: connection states and quiet read rows are not run states. */
export function resolveSimStatusForm(input: SimStatusInput): SimStatusForm | null {
  const base: SimStatusForm | null =
    NEEDS_YOU.has(input.status) || input.isWoke
      ? "need"
      : input.status === "preparing" || input.status === "working"
        ? "working"
        : input.status === "waiting" || (input.status === "ready" && input.isUnread)
          ? "done"
          : null;
  if (base === null || input.muteLevel === null) return base;
  // Only a full mute greys out a thread that needs you; lighter mutes still surface it.
  if (base === "need" && input.muteLevel !== "all") return base;
  return "muted";
}

export function resolveSimStatusHue(form: SimStatusForm, status: ThreadListStatus, hue: string) {
  if (form === "muted") return null;
  return status === "failed" ? SIM_FAILED_HUE : hue;
}
