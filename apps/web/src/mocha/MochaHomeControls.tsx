import { ChevronDownIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { APPEARANCE_OPTIONS, notifyThemeSaveFailure } from "../components/CommandPaletteThemeItems";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useTheme } from "../hooks/useTheme";
import { cn } from "../lib/utils";
import { JEV_ROUTE_SETTING_STORAGE_KEY } from "./chatJevRoute.logic";
import { setMochaBroadcast, useMochaBroadcast } from "./mochaBroadcast";
import { setMochaFocus, useMochaFocus } from "./mochaFocus";
import { MochaSectionsSubmenu, type useHomeSections } from "./MochaHomeSections";
import { formatKeySpec, openMochaKeybinds, useMochaKeybinds } from "./mochaKeybinds";
import {
  type MochaSkin,
  setMochaLook,
  setMochaSkin,
  useMochaLook,
  useMochaSkin,
} from "./mochaLook";
import { openReminders } from "./mochaReminders";
import { MOCHA_ACTION as ACTION, MOCHA_MONO_LABEL } from "./MochaSectionLabel";
import { openSkillCandidates } from "./skillCandidates.logic";
import { openWorktreeJanitor } from "./worktreeJanitorOpen";

const MENU_TRIGGER = cn(ACTION, "flex items-center gap-(--mocha-space-mark)");

function MoreToggle(props: {
  readonly label: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <MenuCheckboxItem variant="switch" checked={props.checked} onCheckedChange={props.onChange}>
      <span className="flex items-center gap-4">
        {props.label}
        {props.hint ? <MenuShortcut>{props.hint}</MenuShortcut> : null}
      </span>
    </MenuCheckboxItem>
  );
}

const JevSetting = Schema.NullOr(Schema.Boolean);

function MoreMenu(props: {
  readonly sections: ReturnType<typeof useHomeSections>;
  readonly now: number;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const broadcast = useMochaBroadcast();
  const focus = useMochaFocus();
  const [askJev, setAskJev] = useLocalStorage(JEV_ROUTE_SETTING_STORAGE_KEY, null, JevSetting);
  return (
    <Menu>
      <MenuTrigger render={<button type="button" className={MENU_TRIGGER} />}>
        <T>More</T>
        <ChevronDownIcon aria-hidden className="size-3" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem className="lg:hidden" onClick={() => openReminders()}>
          {gt`Remind me`}
          <MenuShortcut>{formatKeySpec(keybinds.remind)}</MenuShortcut>
        </MenuItem>
        <MochaSectionsSubmenu sections={props.sections} now={props.now} />
        <MenuItem onClick={openSkillCandidates}>
          <T>Skills</T>
        </MenuItem>
        <MenuItem onClick={openWorktreeJanitor}>{gt`Clean up worktrees`}</MenuItem>
        <MenuItem onClick={openMochaKeybinds}>
          {gt`Keys`}
          <MenuShortcut>{formatKeySpec(keybinds.openKeybinds)}</MenuShortcut>
        </MenuItem>
        <MenuSeparator />
        <MoreToggle
          label={gt`Broadcast mode`}
          hint={formatKeySpec(keybinds.toggleBroadcast)}
          checked={broadcast}
          onChange={setMochaBroadcast}
        />
        <MoreToggle
          label={gt`Focus mode`}
          hint={formatKeySpec(keybinds.toggleFocus)}
          checked={focus}
          onChange={setMochaFocus}
        />
        {/* First turned on in Settings, which says what it sends and the helper it needs. */}
        {askJev === null ? null : (
          <MoreToggle
            label={gt`Ask Jev on unsure Chat routes`}
            checked={askJev}
            onChange={setAskJev}
          />
        )}
      </MenuPopup>
    </Menu>
  );
}

function SkinMenu() {
  const gt = useGT();
  const skin = useMochaSkin();
  const names: Record<MochaSkin, string> = {
    default: gt`Default`,
    chrome: "Chrome",
    ink: "Ink",
  };
  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={`${gt`Skin`}: ${names[skin]}`}
            className={cn(MENU_TRIGGER, "text-foreground max-sm:hidden")}
          />
        }
      >
        {names[skin]}
        <ChevronDownIcon aria-hidden className="size-3" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuRadioGroup value={skin} onValueChange={(next) => setMochaSkin(next as MochaSkin)}>
          {(Object.keys(names) as MochaSkin[]).map((value) => (
            <MenuRadioItem key={value} value={value} closeOnClick>
              <span className="flex w-full items-center justify-between">
                {names[value]}
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

const LOOKS = [
  { value: "mocha", name: "Mocha" },
  { value: "t3", name: "T3" },
] as const;

/** Steps System, Light, Dark: the same order and setting as T3's "Cycle appearance" shortcut. */
function AppearanceButton() {
  const gt = useGT();
  const m = useMessages();
  const { appearanceMode, setAppearanceMode } = useTheme();
  const index = APPEARANCE_OPTIONS.findIndex((option) => option.mode === appearanceMode);
  const { icon: Icon, label } = APPEARANCE_OPTIONS[index]!;
  const name = `${gt`Change appearance`}: ${m(label)}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={name}
            className={cn(ACTION, "text-foreground")}
            onClick={() => {
              const next = APPEARANCE_OPTIONS[(index + 1) % APPEARANCE_OPTIONS.length]!;
              if (!setAppearanceMode(next.mode)) notifyThemeSaveFailure(m);
            }}
          />
        }
      >
        <Icon aria-hidden className="size-3.75" />
      </TooltipTrigger>
      <TooltipPopup>{name}</TooltipPopup>
    </Tooltip>
  );
}

function Group(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={props.label}
      className="flex items-center gap-(--mocha-space-mark)"
    >
      {props.children}
    </div>
  );
}

/** Home's header actions in one row: what you do, how it looks, and the way back to stock T3. */
export function MochaHomeControls(props: {
  readonly sections: ReturnType<typeof useHomeSections>;
  readonly now: number;
  /** Null without a vault to capture into, which hides the button. */
  readonly onCapture: (() => void) | null;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const look = useMochaLook();
  return (
    <div
      data-workspace-titlebar-controls
      className={cn(
        MOCHA_MONO_LABEL,
        "flex items-center gap-(--mocha-space-mark) sm:gap-(--mocha-space-plate) [-webkit-app-region:no-drag]",
      )}
    >
      <Group label={gt`Mocha controls`}>
        {props.onCapture === null ? null : (
          <button type="button" className={ACTION} onClick={props.onCapture}>
            <T>+ Inbox</T>
          </button>
        )}
        <button
          type="button"
          className={cn(ACTION, "max-lg:hidden")}
          onClick={() => openReminders()}
        >
          {gt`Remind me`}
          <span aria-hidden className="ml-(--mocha-space-mark) hidden opacity-60 2xl:inline">
            {formatKeySpec(keybinds.remind)}
          </span>
        </button>
        <MoreMenu sections={props.sections} now={props.now} />
      </Group>
      <Group label={gt`Skin`}>
        {look === "mocha" ? <SkinMenu /> : null}
        <AppearanceButton />
      </Group>
      <Group label={gt`Look`}>
        {LOOKS.map(({ value, name }) => (
          <button
            key={value}
            type="button"
            aria-pressed={look === value}
            onClick={() => setMochaLook(value)}
            className={cn(ACTION, look === value && "text-foreground")}
          >
            {name}
          </button>
        ))}
      </Group>
    </div>
  );
}
