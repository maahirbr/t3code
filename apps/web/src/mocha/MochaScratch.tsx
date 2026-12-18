import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import {
  MOCHA_LINE_ACTION,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";

const SCRATCH_STORAGE_KEY = "mocha:scratch:v1";

/** Loose notes kept in this browser. Sending fills Quick Launch and leaves the note here. */
export function MochaScratch(props: {
  readonly onSendToChat: (text: string) => void;
  readonly onRemind: (text: string) => void;
}) {
  const gt = useGT();
  const [text, setText] = useLocalStorage(SCRATCH_STORAGE_KEY, "", Schema.String);
  return (
    <section aria-labelledby="mocha-scratch" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-scratch">
          <T>Scratch</T>
        </MochaSectionLabel>
        <div className="flex gap-(--mocha-space-body)">
          <button
            type="button"
            onClick={() => props.onRemind(text.trim())}
            className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
          >
            <T>Remind me</T>
          </button>
          <button
            type="button"
            disabled={text.trim() === ""}
            onClick={() => props.onSendToChat(text.trim())}
            className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
          >
            <T>Send to Chat</T>
          </button>
        </div>
      </div>
      <textarea
        data-mocha-sensitive={text === "" ? undefined : ""}
        value={text}
        rows={3}
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.blur();
        }}
        placeholder={gt`Anything, saved as you type…`}
        aria-labelledby="mocha-scratch"
        className="field-sizing-content max-h-56 min-h-20 w-full resize-none rounded-(--control-radius) bg-card px-(--mocha-space-body) py-(--mocha-space-row) font-mono text-xs leading-5 text-foreground outline-none placeholder:text-placeholder focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70"
      />
    </section>
  );
}
