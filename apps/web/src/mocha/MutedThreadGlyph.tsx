import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { BellOffIcon } from "lucide-react";
import { useMessages } from "gt-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useThreadMute } from "./threadMute";
import { threadMuteStatusLabel } from "./threadMuteMenu";

/** A quiet bell-off mark for a muted sidebar row; the tooltip names the level. */
export function MutedThreadGlyph(props: { threadRef: ScopedThreadRef }) {
  const level = useThreadMute(props.threadRef);
  const resolve = useMessages();
  if (level === null) return null;
  const label = threadMuteStatusLabel(level, resolve);
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={label}
          data-testid="mocha-muted-thread-glyph"
          data-mute-level={level}
          className="inline-flex shrink-0 items-center"
        />
      }
      side="top"
      label={label}
    >
      <BellOffIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/60" />
    </SharedTooltipTrigger>
  );
}
