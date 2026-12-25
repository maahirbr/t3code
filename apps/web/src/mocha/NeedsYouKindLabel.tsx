import { T, useGT } from "gt-react";

import type { NeedsYouKind } from "./mochaHome.logic";

/** What kind of answer a thread waits for, in one word. */
export function KindLabel({ kind }: { readonly kind: NeedsYouKind }) {
  const gt = useGT();
  switch (kind) {
    case "approval":
      return <T>Approval</T>;
    case "input":
    case "ask":
      return <T>Question</T>;
    case "action":
      return gt({
        context: "thread status: the agent waits until the user does something outside the thread",
      })`Needs you`;
    case "request":
      return <T>Guest</T>;
    case "plan":
      return <T>Plan</T>;
    case "limited":
      return <T>Limit</T>;
    case "failed":
      return <T>Failed</T>;
  }
}
