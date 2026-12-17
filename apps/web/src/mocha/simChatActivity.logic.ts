import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { MochaLook } from "./mochaLook";
import { SIM_MODEL_HUES, resolveSimModelFamily } from "./simThreadStatus.logic";

/** The send sweep is a full-strength flash, so an unknown model gets solid white, not 35%. */
export const SIM_SEND_FALLBACK_HUE = "#f2f2f2";

export function resolveSendPulseHue(
  modelId?: string | null,
  providerInstanceId?: string | null,
): string {
  const family = resolveSimModelFamily(modelId, providerInstanceId);
  return family === "unknown" ? SIM_SEND_FALLBACK_HUE : SIM_MODEL_HUES[family];
}

type SendListener = (hue: string) => void;
const sendListeners = new Set<SendListener>();

export function subscribeMochaComposerSend(listener: SendListener): () => void {
  sendListeners.add(listener);
  return () => {
    sendListeners.delete(listener);
  };
}

/** Called once a prompt is dispatched; every mounted composer pulse sweeps in the model's hue. */
export function emitMochaComposerSend(
  selection: { readonly model: string; readonly instanceId?: string } | undefined,
): void {
  if (sendListeners.size === 0) return;
  const hue = resolveSendPulseHue(selection?.model, selection?.instanceId);
  for (const listener of sendListeners) listener(hue);
}

/** Dark cockpit: the header trace shows only while the run is live, never while it waits. */
export function isSimHeaderTraceVisible(look: MochaLook, status: ThreadListStatus | null): boolean {
  return look === "sim" && (status === "working" || status === "preparing");
}

export type SimHeaderTraceEvent = "start" | "finish";

const isRunningStatus = (status: ThreadListStatus | null) =>
  status === "working" || status === "preparing";

/** Detects genuine run-start and run-finish transitions so header sweeps fire only once per boundary. */
export function resolveSimHeaderTraceEvent(
  previous: ThreadListStatus | null,
  next: ThreadListStatus | null,
): SimHeaderTraceEvent | null {
  if (!isRunningStatus(previous) && isRunningStatus(next)) return "start";
  if (isRunningStatus(previous) && !isRunningStatus(next) && next !== null) return "finish";
  return null;
}
