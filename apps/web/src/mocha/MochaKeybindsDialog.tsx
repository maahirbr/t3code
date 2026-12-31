import { useAtomValue } from "@effect/atom-react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { commandLabel } from "../components/settings/KeybindingsSettings.logic";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Kbd } from "../components/ui/kbd";
import { isTerminalFocused } from "../lib/terminalFocus";
import { primaryServerKeybindingsAtom } from "../state/server";
import { resolveThreadRouteTarget } from "../threadRoutes";
import {
  closeMochaKeybinds,
  eventToKeySpec,
  findKeybindConflict,
  isReservedHomeSpec,
  formatKeySpec,
  isCustomKeybind,
  isMochaKeybindsOpen,
  keybindScope,
  matchesKeySpec,
  MOCHA_GLOBAL_KEYBINDS,
  defaultIsMac,
  MOCHA_HOME_KEYBINDS,
  openMochaKeybinds,
  resetAllMochaKeybinds,
  resetMochaKeybind,
  setMochaKeybind,
  useMochaKeybinds,
  useMochaKeybindsOpen,
  type MochaKeybindId,
} from "./mochaKeybinds";
import { mochaBroadcastText, toggleMochaBroadcast } from "./mochaBroadcast";
import { findT3KeybindClash } from "./mochaKeybindClash.logic";
import { noteMochaFocusThread, toggleMochaFocus } from "./mochaFocus";
import { toggleMochaLook } from "./mochaLook";
import { MochaSectionLabel } from "./MochaSectionLabel";
import { openFocusedThreadBeside } from "./openBeside";

const ACTION_LABELS = {
  openHome: msg("Open Mocha Home"),
  nextThread: msg("Open the next thread, from its bar in a chat"),
  quickCapture: msg("Quick capture to Obsidian Inbox"),
  openBeside: msg("Open the focused sidebar thread beside this one, or pick one"),
  toggleLook: msg("Switch Mocha / T3 look"),
  toggleBroadcast: msg("Toggle Broadcast mode"),
  toggleFocus: msg("Toggle Focus mode"),
  openKeybinds: msg("Open Mocha keybinds"),
  launch: msg("Focus Quick Launch"),
  capture: msg("Focus Obsidian Capture"),
  next: msg("Next card or Done thread"),
  prev: msg("Previous card or Done thread"),
  open: msg("Open selected card or thread"),
  approve: msg("Approve selected card"),
  batchApprove: msg("Approve the same command in every thread"),
  decline: msg("Decline selected card"),
  editPlan: msg("Edit the plan in the composer"),
  reply: msg("Reply on selected card"),
  settle: msg("Settle selected card or thread"),
  mute: msg("Mute or unmute selected card"),
  undo: msg("Undo the last decision"),
  remind: msg("Set a reminder"),
  help: msg("Show Mocha keybinds"),
} as const satisfies Record<MochaKeybindId, string>;

const GESTURES = [
  [msg("New thread"), msg("Click Paw logo")],
  [msg("Brand and wordmark picker"), msg("Right-click or Alt-click Paw")],
  [msg("Thread mute menu"), msg("Right-click thread")],
  [msg("Inline subagent branch"), msg("Click subagent count")],
] as const;

const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-(--mocha-space-body) whitespace-nowrap";

function KeybindsContent() {
  const gt = useGT();
  const resolve = useMessages();
  const navigate = useNavigate();
  const bindings = useMochaKeybinds();
  const t3Keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const isMac = defaultIsMac();
  const t3Clash = (id: MochaKeybindId, spec: string) => {
    const command = findT3KeybindClash(spec, keybindScope(id), t3Keybindings, isMac);
    return command === null
      ? null
      : mochaBroadcastText(gt`Clashes with T3: ${{ action: commandLabel(command, resolve) }}`);
  };
  const [recording, setRecording] = useState<MochaKeybindId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const anyCustom = [...MOCHA_GLOBAL_KEYBINDS, ...MOCHA_HOME_KEYBINDS].some((id) =>
    isCustomKeybind(bindings, id),
  );

  const onRecordKey = useEffectEvent((event: KeyboardEvent) => {
    if (recording === null) return;
    if (["Meta", "Control", "Alt", "Shift", "AltGraph"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(null);
      setError(null);
      return;
    }
    const scope = keybindScope(recording);
    const spec = eventToKeySpec(event, scope, isMac);
    if (spec === null) {
      setError(
        scope === "global"
          ? gt`Global shortcuts need Cmd, Ctrl, or Alt`
          : gt`That key is not usable`,
      );
      return;
    }
    if (scope === "home" && isReservedHomeSpec(spec)) {
      setError(gt`1 to 9 pick options on a card`);
      return;
    }
    const conflict = findKeybindConflict(bindings, recording, spec);
    if (conflict !== null) {
      setError(gt`Already used by ${{ action: resolve(ACTION_LABELS[conflict]) }}`);
      return;
    }
    const clash = t3Clash(recording, spec);
    if (clash !== null) {
      setError(clash);
      return;
    }
    setMochaKeybind(recording, spec);
    setRecording(null);
    setError(null);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Recording takes the next window keydown before the dialog or app shortcuts see it.
  useEffect(() => {
    if (recording === null) return;
    window.addEventListener("keydown", onRecordKey, true);
    return () => window.removeEventListener("keydown", onRecordKey, true);
  }, [recording]);

  const row = (id: MochaKeybindId) => {
    const custom = isCustomKeybind(bindings, id);
    const label = resolve(ACTION_LABELS[id]);
    const active = recording === id;
    const clash = t3Clash(id, bindings[id]);
    return (
      <li key={id} className={ROW}>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm whitespace-normal">{label}</span>
          {clash === null ? null : (
            <span className="text-xs whitespace-normal text-destructive">{clash}</span>
          )}
        </span>
        <Button
          variant="ghost"
          size="xs"
          aria-label={gt`Change shortcut for ${{ label }}`}
          aria-pressed={active}
          onClick={() => {
            setError(null);
            setRecording(active ? null : id);
          }}
        >
          <Kbd variant="outline">
            {active ? gt`Press keys...` : formatKeySpec(bindings[id], isMac)}
          </Kbd>
        </Button>
        <Button
          variant="ghost-muted"
          size="xs"
          disabled={!custom}
          aria-label={gt`Reset ${{ label }}`}
          onClick={() => resetMochaKeybind(id)}
        >
          <T>Reset</T>
        </Button>
      </li>
    );
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Mocha keybinds</T>
        </DialogTitle>
        <DialogDescription>
          <T>Click a key to record a new shortcut. Escape cancels.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-(--mocha-space-plate)">
          {error === null ? null : (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <section className="flex flex-col gap-(--mocha-space-row)">
            <MochaSectionLabel>
              <T>Global</T>
            </MochaSectionLabel>
            <ul className="flex flex-col gap-(--mocha-space-row)">
              {MOCHA_GLOBAL_KEYBINDS.map(row)}
            </ul>
          </section>
          <section className="flex flex-col gap-(--mocha-space-row)">
            <MochaSectionLabel>{gt`Home`}</MochaSectionLabel>
            <ul className="flex flex-col gap-(--mocha-space-row)">
              {MOCHA_HOME_KEYBINDS.map(row)}
            </ul>
          </section>
          <section className="flex flex-col gap-(--mocha-space-row)">
            <MochaSectionLabel>
              <T>Gestures and T3</T>
            </MochaSectionLabel>
            <ul className="flex flex-col gap-(--mocha-space-row)">
              {GESTURES.map(([action, gesture]) => (
                <li key={action} className={ROW}>
                  <span className="min-w-0 truncate text-sm">{resolve(action)}</span>
                  <span className="text-xs text-muted-foreground">{resolve(gesture)}</span>
                  <span />
                </li>
              ))}
              <li className={ROW}>
                <span className="min-w-0 truncate text-sm">
                  <T>Command palette</T>
                </span>
                <Kbd variant="outline">{isMac ? "⌘K" : "Ctrl+K"}</Kbd>
                <span />
              </li>
            </ul>
          </section>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            closeMochaKeybinds();
            void navigate({ to: "/settings/keybindings" });
          }}
        >
          <T>T3 keybindings</T>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!anyCustom}
          onClick={() => {
            setRecording(null);
            setError(null);
            resetAllMochaKeybinds();
          }}
        >
          <T>Reset all</T>
        </Button>
      </DialogFooter>
    </>
  );
}

function MochaKeybindsDialog() {
  const open = useMochaKeybindsOpen();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeMochaKeybinds();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <KeybindsContent />
      </DialogPopup>
    </Dialog>
  );
}

/** The keybinds dialog plus Mocha's global chords, mounted once beside the sidebar's Home link. */
export function MochaKeybindsHost() {
  const navigate = useNavigate();
  const bindings = useMochaKeybinds();
  const route = resolveThreadRouteTarget(useParams({ strict: false }));
  const openThread = route?.kind === "server" ? route.threadRef : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focus is toggled outside React (keys, palette) and reads the last opened thread from its store.
  useEffect(() => {
    noteMochaFocusThread(openThread);
  }, [openThread]);

  const onGlobalKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
    if (isMochaKeybindsOpen() || isCommandPaletteOpen()) return;
    if (isTerminalFocused()) return;
    if (!event.metaKey && !event.ctrlKey && !event.altKey) return;
    if (matchesKeySpec(event, bindings.openHome)) {
      event.preventDefault();
      void navigate({ to: "/mocha" });
    } else if (matchesKeySpec(event, bindings.quickCapture)) {
      event.preventDefault();
      void navigate({ to: "/mocha", search: { capture: true } });
    } else if (matchesKeySpec(event, bindings.openBeside)) {
      event.preventDefault();
      openFocusedThreadBeside(openThread);
    } else if (matchesKeySpec(event, bindings.toggleLook)) {
      event.preventDefault();
      toggleMochaLook();
    } else if (matchesKeySpec(event, bindings.toggleBroadcast)) {
      event.preventDefault();
      toggleMochaBroadcast();
    } else if (matchesKeySpec(event, bindings.toggleFocus)) {
      event.preventDefault();
      toggleMochaFocus();
    } else if (matchesKeySpec(event, bindings.openKeybinds)) {
      event.preventDefault();
      openMochaKeybinds();
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mocha's global chords are a window listener for the app's lifetime.
  useEffect(() => {
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  return <MochaKeybindsDialog />;
}
