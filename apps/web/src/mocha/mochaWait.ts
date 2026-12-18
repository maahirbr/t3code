import type { ScopedThreadRef } from "@t3tools/contracts";
import type { CSSProperties } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { useQuietThreadShell } from "../state/entities";
import { minutesSince } from "./mochaHome.logic";
import { resolveModelFamily, resolveModelHue } from "./threadStatusMark.logic";

/** The minutes a request has waited, up to an hour, and its model's hue. The Ink skin draws them. */
export function mochaWaitStyle(minutes: number, hue: string): CSSProperties {
  return { "--mocha-wait": Math.min(60, minutes), "--mocha-wait-hue": hue } as CSSProperties;
}

export function useMochaWait(threadRef: ScopedThreadRef | null, since: string): CSSProperties {
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const thread = useQuietThreadShell(threadRef);
  const family = resolveModelFamily(
    thread?.modelSelection.model,
    thread?.runtime?.providerInstanceId ?? thread?.modelSelection.instanceId,
  );
  return mochaWaitStyle(minutesSince(since, now), resolveModelHue(family));
}
