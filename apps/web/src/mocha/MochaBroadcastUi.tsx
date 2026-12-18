import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { memo, type ComponentType } from "react";

import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Kbd } from "../components/ui/kbd";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Switch } from "../components/ui/switch";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { JEV_ROUTE_SETTING_STORAGE_KEY } from "./chatJevRoute.logic";
import { setMochaBroadcast, useMochaBroadcast, useMochaBroadcastText } from "./mochaBroadcast";
import { formatKeySpec, useMochaKeybinds } from "./mochaKeybinds";
import { useMochaLook } from "./mochaLook";
import { openWorktreeJanitor } from "./worktreeJanitorOpen";

/** Wraps a markdown component so Broadcast mode masks secrets per text without touching it when off. */
export function withMochaBroadcastText<P extends { readonly text: string }>(
  Component: ComponentType<P>,
) {
  function MochaBroadcastText(props: P) {
    const text = useMochaBroadcastText(props.text);
    return <Component {...props} text={text} />;
  }
  return memo(MochaBroadcastText);
}

/** A text node that Broadcast mode masks; renders the raw string untouched while off. */
export function MochaBroadcastText(props: { readonly text: string }) {
  return useMochaBroadcastText(props.text);
}

/** Persistent header pill while Broadcast is on so screen-share masking is never left on by surprise. */
export function MochaBroadcastPill() {
  const gt = useGT();
  const broadcast = useMochaBroadcast();
  const isMochaLook = useMochaLook() === "mocha";
  if (!broadcast) return null;

  return (
    <SharedTooltipTrigger
      label={gt`Broadcast mode is on. Click to turn off.`}
      side="bottom"
      render={
        <button
          type="button"
          data-mocha-broadcast-pill=""
          onClick={() => setMochaBroadcast(false)}
          aria-label={gt`Broadcast mode is on. Click to turn off.`}
          className={cn(
            "inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-mono text-2xs leading-3.75 font-medium tracking-wider uppercase whitespace-nowrap outline-none transition-opacity duration-150 hover:opacity-85 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring [-webkit-app-region:no-drag]",
            isMochaLook
              ? "rounded-xs bg-destructive px-1.5 py-0.5 text-primary-foreground"
              : "rounded-full bg-destructive px-2 py-0.5 text-white",
          )}
        />
      }
    >
      <i
        aria-hidden
        className={cn("size-1.5 bg-current", isMochaLook ? "rounded-none" : "rounded-full")}
      />
      <T>BROADCAST</T>
    </SharedTooltipTrigger>
  );
}

/** Settings section for toggling Broadcast mode with its keybind hint and coverage note. */
export function MochaBroadcastSettings() {
  const gt = useGT();
  const broadcast = useMochaBroadcast();
  const bindings = useMochaKeybinds();
  const [askJev, setAskJev] = useLocalStorage(JEV_ROUTE_SETTING_STORAGE_KEY, false, Schema.Boolean);

  return (
    <SettingsSection id="mocha-broadcast" title={gt`Mocha`}>
      <SettingsRow
        title={gt`Broadcast mode`}
        description={gt`Masks emails, IP addresses, API keys, and home paths in chat messages, and blurs mail, machine names, and quota or billing numbers. The terminal and diff panels are blurred (hold to peek). Command output in chat, pull request diffs and files are not covered.`}
        control={
          <div className="flex items-center gap-2.5">
            <Kbd variant="outline">{formatKeySpec(bindings.toggleBroadcast)}</Kbd>
            <Switch
              checked={broadcast}
              onCheckedChange={(checked) => setMochaBroadcast(Boolean(checked))}
              aria-label={gt`Broadcast mode`}
            />
          </div>
        }
      />
      <SettingsRow
        title={gt`Ask Jev on unsure Chat routes`}
        description={gt`While on, the typed draft and matching thread titles are sent to TypeSafe after you pause typing. It needs your own TypeSafe key and the Jev helper running on this computer.`}
        control={
          <Switch
            checked={askJev}
            onCheckedChange={(checked) => setAskJev(Boolean(checked))}
            aria-label={gt`Ask Jev on unsure Chat routes`}
          />
        }
      />
      <SettingsRow
        title={gt`Worktree cleanup`}
        description={gt`Lists worktrees idle for a week or more, so you can remove the ones without uncommitted changes or unpushed commits.`}
        control={
          <Button variant="outline" size="sm" onClick={openWorktreeJanitor}>
            <T>Clean up worktrees</T>
          </Button>
        }
      />
    </SettingsSection>
  );
}
