import { useGT } from "gt-react";
import { useState } from "react";

import { newMessageId } from "../lib/utils";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import type { MochaHomeThread } from "./mochaHome.logic";
import { failureMessage } from "./needsYouShared";

/** Sends one message to a thread from Home, in the modes the thread already runs in. */
export function useThreadMessage(thread: MochaHomeThread) {
  const gt = useGT();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** True once the message is sent. */
  const send = async (text: string, dispatchMode: "auto" | "steer"): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode,
        createdAt: new Date().toISOString(),
      },
    });
    setError(failureMessage(result, gt`Reply not sent.`));
    setBusy(false);
    return result._tag === "Success";
  };
  return { busy, error, send };
}
