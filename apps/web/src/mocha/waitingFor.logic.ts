import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2PendingRuntimeRequestSummary } from "@t3tools/contracts/orchestrationV2";

import { approvalPreview } from "./mochaHome.logic";

export interface WaitingFor {
  readonly text: string;
  readonly isCommand: boolean;
}

/** Null for a request whose thread never lists its text, such as a secret or link card. */
export function readableRequestId(
  request: OrchestrationV2PendingRuntimeRequestSummary | null,
): RuntimeRequestId | null {
  return request === null ||
    request.userOnly === true ||
    request.kind === "dynamic_tool_call" ||
    request.kind === "auth_refresh"
    ? null
    : request.id;
}

/** Null until the thread has loaded the request and its text. */
export function describeWaitingFor(
  pending: PendingThreadRequests | null,
  requestId: RuntimeRequestId,
  cwd: string | null,
): WaitingFor | null {
  const approval = pending?.approvals.find((candidate) => candidate.requestId === requestId);
  if (approval !== undefined) {
    const isCommand = approval.requestKind === "command";
    const source = (isCommand && approval.commandInput) || approval.detail || "";
    // A row has room for some 25 characters, which the thread's own folder would fill. A command
    // stays as it is.
    const text = approvalPreview(
      isCommand || cwd === null ? source : source.replaceAll(`${cwd}/`, ""),
    );
    return text === "" ? null : { text, isCommand };
  }
  const input = pending?.userInputs.find((candidate) => candidate.requestId === requestId);
  const text = approvalPreview(input?.questions[0]?.question ?? "");
  return text === "" ? null : { text, isCommand: false };
}
