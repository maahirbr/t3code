import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { CSSProperties } from "react";

import {
  resolveModelFamily,
  resolveModelHue,
  resolveStatusMarkForm,
  resolveStatusMarkHue,
} from "./threadStatusMark.logic";
import { useThreadMute } from "./threadMute";

/**
 * The row status mark: an 8px square in the model's hue whose form tells the state. A finished run
 * not yet opened adds the unread dot, since the Mocha look never toasts it; a sound mute keeps the dot.
 */
export function ThreadStatusMark(props: {
  threadRef: ScopedThreadRef;
  status: ThreadListStatus;
  isUnread: boolean;
  isWoke: boolean;
  modelIds: ReadonlyArray<string | null | undefined>;
}) {
  const muteLevel = useThreadMute(props.threadRef);
  const form = resolveStatusMarkForm({
    status: props.status,
    isUnread: props.isUnread,
    isWoke: props.isWoke,
    muteLevel,
  });
  const hue = resolveStatusMarkHue(
    form,
    props.status,
    resolveModelHue(resolveModelFamily(...props.modelIds)),
  );
  return (
    <span
      aria-hidden
      data-mocha-mark={form}
      style={hue === null ? undefined : ({ "--mocha-mark-hue": hue } as CSSProperties)}
    >
      <span data-mocha-mark-dot="" />
      {props.isUnread && (form === "done" || muteLevel === "sound") ? (
        <span data-mocha-mark-unread="" />
      ) : null}
      {form === "working" ? (
        <span data-mocha-mark-ticker="">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </span>
  );
}
