import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { CSSProperties, ReactNode } from "react";

import {
  resolveSimModelFamily,
  resolveSimModelHue,
  resolveSimStatusForm,
  resolveSimStatusHue,
} from "./simThreadStatus.logic";
import { useThreadMute } from "./threadMute";

/** The Sim row mark: an 8px square in the model's hue whose form tells the state. */
export function SimThreadStatus(props: {
  threadRef: ScopedThreadRef;
  status: ThreadListStatus;
  isUnread: boolean;
  isWoke: boolean;
  modelIds: ReadonlyArray<string | null | undefined>;
  /** Shown when the state has no Sim form (connection states, quiet rows). */
  fallback: ReactNode;
}) {
  const muteLevel = useThreadMute(props.threadRef);
  const form = resolveSimStatusForm({
    status: props.status,
    isUnread: props.isUnread,
    isWoke: props.isWoke,
    muteLevel,
  });
  if (form === null) return props.fallback;
  const hue = resolveSimStatusHue(
    form,
    props.status,
    resolveSimModelHue(resolveSimModelFamily(...props.modelIds)),
  );
  return (
    <span
      aria-hidden
      data-mocha-sim-status={form}
      style={hue === null ? undefined : ({ "--mocha-sim-hue": hue } as CSSProperties)}
    >
      <span data-mocha-sim-dot="" />
      {form === "working" ? (
        <span data-mocha-sim-ticker="">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </span>
  );
}
