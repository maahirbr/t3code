import type {
  KeybindingCommand,
  KeybindingShortcut,
  KeybindingWhenNode,
  ResolvedKeybindingsConfig,
} from "@t3tools/contracts/keybindings";
import { US_SHIFTED_TO_UNSHIFTED_KEYS } from "@t3tools/shared/keybindings";

import type { MochaKeybindScope } from "./mochaKeybinds";

interface Chord {
  readonly key: string;
  readonly meta: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

const MOCHA_KEY_NAMES: Readonly<Record<string, string>> = { space: " ", plus: "+" };

/** A printed symbol such as `?` is its unshifted key with Shift, as T3 matches it. */
function withBaseKey(chord: Chord): Chord {
  const base = US_SHIFTED_TO_UNSHIFTED_KEYS.get(chord.key);
  return base === undefined ? chord : { ...chord, key: base, shift: true };
}

function mochaChord(spec: string, isMac: boolean): Chord {
  const tokens = spec.split("+");
  const key = tokens.pop() ?? "";
  const has = (token: string) => tokens.includes(token);
  return withBaseKey({
    key: MOCHA_KEY_NAMES[key] ?? key,
    meta: isMac && has("mod"),
    ctrl: isMac ? has("ctrl") : has("mod"),
    alt: has("alt"),
    shift: has("shift"),
  });
}

function t3Chord(shortcut: KeybindingShortcut, isMac: boolean): Chord {
  return withBaseKey({
    key: shortcut.key.toLowerCase(),
    meta: shortcut.metaKey || (isMac && shortcut.modKey),
    ctrl: shortcut.ctrlKey || (!isMac && shortcut.modKey),
    alt: shortcut.altKey,
    shift: shortcut.shiftKey,
  });
}

/**
 * Where a Mocha key can fire. Global chords skip the terminal; Home keys run only on Home, away
 * from text fields, so T3 bindings that need those surfaces can never meet them.
 */
const SCOPE_CONTEXT: Readonly<Record<MochaKeybindScope, Readonly<Record<string, boolean>>>> = {
  global: { terminalFocus: false },
  home: {
    terminalFocus: false,
    previewFocus: false,
    composerFocus: false,
    editableFocus: false,
    modelPickerOpen: false,
    usagePageOpen: false,
    draftThreadRoute: false,
  },
};

/** Whether some value of the unknown identifiers makes `node` true. */
function canHold(
  node: KeybindingWhenNode,
  known: Readonly<Record<string, boolean>>,
  want = true,
): boolean {
  switch (node.type) {
    case "identifier": {
      if (node.name === "true" || node.name === "false") return (node.name === "true") === want;
      return Object.hasOwn(known, node.name) ? known[node.name] === want : true;
    }
    case "not":
      return canHold(node.node, known, !want);
    case "and":
      return want
        ? canHold(node.left, known, true) && canHold(node.right, known, true)
        : canHold(node.left, known, false) || canHold(node.right, known, false);
    case "or":
      return want
        ? canHold(node.left, known, true) || canHold(node.right, known, true)
        : canHold(node.left, known, false) && canHold(node.right, known, false);
  }
}

/** The T3 command a Mocha shortcut would collide with, or null when T3 leaves that key free. */
export function findT3KeybindClash(
  spec: string,
  scope: MochaKeybindScope,
  keybindings: ResolvedKeybindingsConfig,
  isMac: boolean,
): KeybindingCommand | null {
  const mocha = mochaChord(spec, isMac);
  const known = { ...SCOPE_CONTEXT[scope], isMac };
  for (const binding of keybindings) {
    const t3 = t3Chord(binding.shortcut, isMac);
    if (
      t3.key === mocha.key &&
      t3.meta === mocha.meta &&
      t3.ctrl === mocha.ctrl &&
      t3.alt === mocha.alt &&
      t3.shift === mocha.shift &&
      (binding.whenAst === undefined || canHold(binding.whenAst, known))
    ) {
      return binding.command;
    }
  }
  return null;
}
