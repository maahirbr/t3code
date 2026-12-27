import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { describeWaitingFor, readableRequestId } from "./waitingFor.logic";

const id = RuntimeRequestId.make("request");
const pending = (requests: object) =>
  ({ approvals: [], userInputs: [], ...requests }) as PendingThreadRequests;
const approval = (fields: object) => pending({ approvals: [{ requestId: id, ...fields }] });

it("does not read a request whose thread never lists its text", () => {
  const request = { id, kind: "user_input" as const, createdAt: DateTime.makeUnsafe(0) };
  expect(readableRequestId(request)).toBe(id);
  expect(readableRequestId({ ...request, userOnly: true })).toBeNull();
  expect(readableRequestId({ ...request, kind: "dynamic_tool_call" })).toBeNull();
});

it("shows a command as written and a file from its folder down", () => {
  expect(
    describeWaitingFor(
      approval({
        requestKind: "command",
        detail: "Run the tests",
        commandInput: "\ncat /repo/a.ts\nls",
      }),
      id,
      "/repo",
    ),
  ).toEqual({ text: "cat /repo/a.ts", isCommand: true });
  expect(
    describeWaitingFor(
      approval({ requestKind: "file-change", detail: "/repo/src/a.ts" }),
      id,
      "/repo",
    ),
  ).toEqual({ text: "src/a.ts", isCommand: false });
});
