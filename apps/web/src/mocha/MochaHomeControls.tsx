import { ChevronDownIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { APPEARANCE_OPTIONS, notifyThemeSaveFailure } from "../components/CommandPaletteThemeItems";
import { Button } from "../components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../components/ui/menu";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useTheme } from "../hooks/useTheme";
import { JEV_ROUTE_SETTING_STORAGE_KEY } from "./chatJevRoute.logic";
import { setMochaBroadcast, useMochaBroadcast } from "./mochaBroadcast";
import { setMochaFocus, useMochaFocus } from "./mochaFocus";
import { type HomeSections, MochaSectionsSubmenu } from "./MochaHomeSections";
import { formatKeySpec, openMochaKeybinds, useMochaKeybinds } from "./mochaKeybinds";
import {
  type MochaSkin,
  setMochaLook,
  setMochaSkin,
  useMochaLook,
  useMochaSkin,
} from "./mochaLook";
import { openReminders } from "./mochaReminders";
import { openSkillCandidates } from "./skillCandidates.logic";
import { openWorktreeJanitor } from "./worktreeJanitorOpen";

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
        {props.hint ? (
          <MenuShortcut className="pointer-coarse:hidden">{props.hint}</MenuShortcut>
        ) : null}
      </span>
    </MenuCheckboxItem>
  );
}

const JevSetting = Schema.NullOr(Schema.Boolean);

function MoreMenu(props: {
  readonly sections: HomeSections;
  readonly now: number;
  readonly onCapture: (() => void) | null;
}) {
  const gt = useGT();
  const keybinds = useMochaKeybinds();
  const broadcast = useMochaBroadcast();
  const focus = useMochaFocus();
  const [askJev, setAskJev] = useLocalStorage(JEV_ROUTE_SETTING_STORAGE_KEY, null, JevSetting);
  return (
    <Menu>
      <MenuTrigger render={<Button size="xs" variant="outline" />}>
        <T>More</T>
        <ChevronDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="end">
        {props.onCapture === null ? null : (
          <MenuItem className="sm:hidden" onClick={props.onCapture}>
            <T>Add to inbox</T>
          </MenuItem>
        )}
        <MenuItem className="sm:hidden" onClick={() => openReminders()}>
          {gt`Remind me`}
          <MenuShortcut className="pointer-coarse:hidden">
            {formatKeySpec(keybinds.remind)}
          </MenuShortcut>
        </MenuItem>
        <MochaSectionsSubmenu sections={props.sections} now={props.now} />
        <MenuItem onClick={openSkillCandidates}>
          <T>Skills</T>
        </MenuItem>
        <MenuItem onClick={openWorktreeJanitor}>{gt`Clean up worktrees`}</MenuItem>
        <MenuItem onClick={openMochaKeybinds}>
          {gt`Keys`}
          <MenuShortcut className="pointer-coarse:hidden">
            {formatKeySpec(keybinds.openKeybinds)}
          </MenuShortcut>
        </MenuItem>
        <MenuSeparator />
        <LookItems />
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
            label={gt`Ask Jev where an unclear chat belongs`}
            checked={askJev}
            onChange={setAskJev}
          />
        )}
      </MenuPopup>
    </Menu>
  );
}

/** How Home looks: the skin, light or dark, and the way back to stock T3. */
function LookItems() {
  const gt = useGT();
  const m = useMessages();
  const look = useMochaLook();
  const skin = useMochaSkin();
  const { appearanceMode, setAppearanceMode } = useTheme();
  const names: Record<MochaSkin, string> = {
    default: gt`Default`,
    chrome: "Chrome",
    ink: "Ink",
  };
  const appearance = APPEARANCE_OPTIONS.find((option) => option.mode === appearanceMode);
  return (
    <>
      {look === "mocha" ? (
        <MenuSub>
          <MenuSubTrigger>
            <SubTriggerLabel>
              <T>Skin</T>
            </SubTriggerLabel>
            <MenuItemDetail>{names[skin]}</MenuItemDetail>
          </MenuSubTrigger>
          <MenuSubPopup>
            <MenuRadioGroup value={skin} onValueChange={(next) => setMochaSkin(next as MochaSkin)}>
              {(Object.keys(names) as MochaSkin[]).map((value) => (
                <PickItem key={value} value={value}>
                  {names[value]}
                </PickItem>
              ))}
            </MenuRadioGroup>
          </MenuSubPopup>
        </MenuSub>
      ) : null}
      <MenuSub>
        <MenuSubTrigger>
          <SubTriggerLabel>
            <T>Appearance</T>
          </SubTriggerLabel>
          {appearance ? <MenuItemDetail>{m(appearance.label)}</MenuItemDetail> : null}
        </MenuSubTrigger>
        <MenuSubPopup>
          <MenuRadioGroup
            value={appearanceMode}
            onValueChange={(next) => {
              if (!setAppearanceMode(next as typeof appearanceMode)) notifyThemeSaveFailure(m);
            }}
          >
            {APPEARANCE_OPTIONS.map((option) => (
              <PickItem key={option.mode} value={option.mode}>
                {m(option.label)}
              </PickItem>
            ))}
          </MenuRadioGroup>
        </MenuSubPopup>
      </MenuSub>
      <MenuItem onClick={() => setMochaLook(look === "mocha" ? "t3" : "mocha")}>
        {look === "mocha" ? <T>Switch to the T3 look</T> : <T>Switch to the Mocha look</T>}
      </MenuItem>
    </>
  );
}

/** Takes the free width, which the value and the arrow would otherwise split between them. */
function SubTriggerLabel({ children }: { readonly children: ReactNode }) {
  return <span className="flex-1">{children}</span>;
}

function PickItem(props: { readonly value: string; readonly children: ReactNode }) {
  return (
    <MenuRadioItem value={props.value}>
      <span className="flex w-full items-center justify-between gap-(--mocha-space-body)">
        {props.children}
        <MenuRadioItemIndicator />
      </span>
    </MenuRadioItem>
  );
}

/** Home's header actions. Everything that is not used every day sits in More. */
export function MochaHomeControls(props: {
  readonly sections: HomeSections;
  readonly now: number;
  /** Null without a vault to capture into, which hides the button. */
  readonly onCapture: (() => void) | null;
}) {
  const gt = useGT();
  return (
    <div
      role="group"
      aria-label={gt`Mocha controls`}
      data-workspace-titlebar-controls
      className="flex items-center gap-(--mocha-space-row) [-webkit-app-region:no-drag]"
    >
      {props.onCapture === null ? null : (
        <Button size="xs" variant="outline" className="max-sm:hidden" onClick={props.onCapture}>
          <T>Add to inbox</T>
        </Button>
      )}
      <Button size="xs" variant="outline" className="max-sm:hidden" onClick={() => openReminders()}>
        {gt`Remind me`}
      </Button>
      <MoreMenu {...props} />
    </div>
  );
}
