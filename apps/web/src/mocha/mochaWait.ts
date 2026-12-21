import type { CSSProperties } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { minutesSince } from "./mochaHome.logic";
import { ASK_HUE } from "./threadStatusMark.logic";

/** The minutes a request has waited, up to an hour, and its level's hue. The Ink skin draws them. */
export function mochaWaitStyle(minutes: number, hue: string): CSSProperties {
  return { "--mocha-wait": Math.min(60, minutes), "--mocha-wait-hue": hue } as CSSProperties;
}

export function useMochaWait(since: string): CSSProperties {
  const now = Date.parse(`${useNowMinute()}:00Z`);
  return mochaWaitStyle(minutesSince(since, now), ASK_HUE);
}
