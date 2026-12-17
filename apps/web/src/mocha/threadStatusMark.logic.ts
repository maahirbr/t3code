import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { ThreadMuteLevel } from "./threadMute";

/** Hue = model (Taste rule 3). Unknown models stay neutral so colour never lies. */
export const MODEL_HUES = {
  fable: "#fb58e2",
  neon: "#30c3f8",
  sonnet: "#ffd200",
  opus: "#14e900",
} as const;

export const MODEL_NEUTRAL_HUE = "rgba(242,242,242,.35)";
export const FAILED_HUE = "#f2423c";

export type ModelFamily = keyof typeof MODEL_HUES | "unknown";

/** Matched in order: a slug like `gemini-4-neon` or an Antigravity instance reads as Neon. */
const FAMILY_PATTERNS: ReadonlyArray<readonly [ModelFamily, RegExp]> = [
  ["fable", /fable/],
  ["opus", /opus/],
  ["sonnet", /sonnet/],
  ["neon", /neon|gemini|antigravity/],
];

export function resolveModelFamily(
  ...identifiers: ReadonlyArray<string | null | undefined>
): ModelFamily {
  const haystack = identifiers
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLowerCase();
  for (const [family, pattern] of FAMILY_PATTERNS) {
    if (pattern.test(haystack)) return family;
  }
  return "unknown";
}

export function resolveModelHue(family: ModelFamily): string {
  return family === "unknown" ? MODEL_NEUTRAL_HUE : MODEL_HUES[family];
}

/** Form = state: solid needs you, ticker working, outline done, grey outline muted. */
export type StatusMarkForm = "need" | "working" | "done" | "muted";

export interface StatusMarkInput {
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

/** Every row gets a form: anything not needing you or running reads as a settled outline. */
export function resolveStatusMarkForm(input: StatusMarkInput): StatusMarkForm {
  const base: StatusMarkForm =
    NEEDS_YOU.has(input.status) || input.isWoke
      ? "need"
      : input.status === "preparing" || input.status === "working"
        ? "working"
        : "done";
  if (input.muteLevel === null) return base;
  // Only a full mute greys out a thread that needs you; lighter mutes still surface it.
  if (base === "need" && input.muteLevel !== "all") return base;
  return "muted";
}

export function resolveStatusMarkHue(form: StatusMarkForm, status: ThreadListStatus, hue: string) {
  if (form === "muted") return null;
  return status === "failed" ? FAILED_HUE : hue;
}
