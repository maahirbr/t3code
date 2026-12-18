import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { JEV_ROUTE_SETTING_STORAGE_KEY } from "./chatJevRoute.logic";
import { setMochaBroadcast, useMochaBroadcast } from "./mochaBroadcast";
import { setMochaFocus, useMochaFocus } from "./mochaFocus";
import { formatKeySpec, openMochaKeybinds, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { openReminders } from "./mochaReminders";
import { MOCHA_LINE_ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { openWorktreeJanitor } from "./worktreeJanitorOpen";

function Control(props: {
  readonly label: string;
  readonly ariaLabel?: string;
  readonly hint: string | null;
  readonly pressed?: boolean;
  readonly onClick: () => void;
  readonly children?: ReactNode;
}) {
  const isMochaLook = useMochaLook() === "mocha";
  return (
    <button
      type="button"
      aria-label={props.ariaLabel}
      aria-pressed={props.pressed}
      onClick={props.onClick}
      className={cn(
        MOCHA_LINE_ACTION,
        "flex items-center gap-(--mocha-space-mark)",
        props.pressed && "text-foreground",
      )}
    >
      {props.pressed === undefined ? null : (
        <i
          aria-hidden
          className={cn(
            "size-1.5 shrink-0",
            isMochaLook ? "rounded-none" : "rounded-full",
            props.pressed ? "bg-current" : "border border-border",
          )}
        />
      )}
      {props.label}
      {props.hint === null ? null : (
        <span aria-hidden className="hidden opacity-60 2xl:inline">
          {props.hint}
        </span>
      )}
    </button>
  );
}

/** One quiet row under Home's header, so nothing Mocha does is reachable only by a shortcut. */
export function MochaHomeControls() {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const broadcast = useMochaBroadcast();
  const focus = useMochaFocus();
  const [askJev, setAskJev] = useLocalStorage(JEV_ROUTE_SETTING_STORAGE_KEY, false, Schema.Boolean);

  return (
    <div
      role="toolbar"
      aria-label={gt`Mocha controls`}
      className={cn(
        MOCHA_MONO_LABEL,
        "flex h-7 min-w-0 shrink-0 items-center gap-(--mocha-space-plate) overflow-hidden border-b border-border/60 pl-(--workspace-gutter-start) pr-(--workspace-gutter-end) whitespace-nowrap",
      )}
    >
      <Control
        label={gt`Broadcast`}
        ariaLabel={gt`Broadcast mode`}
        hint={formatKeySpec(keybinds.toggleBroadcast)}
        pressed={broadcast}
        onClick={() => setMochaBroadcast(!broadcast)}
      />
      <Control
        label={gt`Focus`}
        ariaLabel={gt`Focus mode`}
        hint={formatKeySpec(keybinds.toggleFocus)}
        pressed={focus}
        onClick={() => setMochaFocus(!focus)}
      />
      <Control
        label={gt`Jev`}
        ariaLabel={gt`Ask Jev on unsure Chat routes`}
        hint={null}
        pressed={askJev}
        onClick={() => setAskJev(!askJev)}
      />
      <span className="min-w-0 flex-1" />
      <Control
        label={gt`Remind me`}
        hint={formatKeySpec(keybinds.remind)}
        onClick={() => openReminders()}
      />
      <Control label={gt`Clean up worktrees`} hint={null} onClick={openWorktreeJanitor} />
      <Control
        label={gt`Keys`}
        hint={formatKeySpec(keybinds.openKeybinds)}
        onClick={openMochaKeybinds}
      />
    </div>
  );
}
