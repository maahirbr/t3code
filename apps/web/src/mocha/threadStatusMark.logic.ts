import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { ThreadMuteLevel } from "./threadMute";

/**
 * Hue = model (Taste rule 3). Unknown models stay neutral so colour never lies. CSS colours, not
 * hex: a skin with a light ground sets the variables to darker shades of the same hues.
 */
export const MODEL_HUES = {
  fable: "var(--mocha-hue-fable, #fb58e2)",
  neon: "var(--mocha-hue-neon, #30c3f8)",
  sonnet: "var(--mocha-hue-sonnet, #ffd200)",
  opus: "var(--mocha-hue-opus, #14e900)",
} as const;

export const MODEL_NEUTRAL_HUE = "var(--mocha-hue-neutral, rgba(242,242,242,.45))";
/** An agent waits on you: T3's own amber, so Home and the sidebar agree. */
export const ASK_HUE = "var(--warning-foreground)";
export const FAILED_HUE = "var(--mocha-hue-failed, var(--destructive-foreground))";
/** Text on a solid fill of any hue above. */
export const HUE_INK = "var(--mocha-hue-ink, #0a0a0a)";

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
  "action",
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
