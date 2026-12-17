import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
} from "@t3tools/shared/keybindings";
import { describe, expect, it } from "vite-plus/test";

import { findT3KeybindClash } from "./mochaKeybindClash.logic";
import { keybindScope, MOCHA_KEYBIND_DEFAULTS, type MochaKeybindId } from "./mochaKeybinds";

const fakeT3 = compileResolvedKeybindingsConfig([
  { key: "mod+alt+h", command: "sidebar.toggle" },
  { key: "ctrl+alt+l", command: "terminal.toggle" },
  { key: "mod+alt+k", command: "terminal.close", when: "terminalFocus" },
  { key: "j", command: "usage.cost", when: "usagePageOpen" },
  { key: "k", command: "chat.find" },
  { key: "shift+/", command: "commandPalette.toggle", when: "!terminalFocus" },
  { key: "mod+alt+x", command: "theme.select", when: "isMac" },
  { key: "mod+alt+shift+f", command: "projectSearch.toggle", when: "!composerFocus" },
]);

describe("findT3KeybindClash", () => {
  it("names the T3 command on the same chord", () => {
    expect(findT3KeybindClash("mod+alt+h", "global", fakeT3, true)).toBe("sidebar.toggle");
    expect(findT3KeybindClash("mod+alt+h", "global", fakeT3, false)).toBe("sidebar.toggle");
  });

  it("maps mod to Cmd on Mac and Ctrl elsewhere", () => {
    expect(findT3KeybindClash("mod+alt+l", "global", fakeT3, true)).toBeNull();
    expect(findT3KeybindClash("mod+alt+l", "global", fakeT3, false)).toBe("terminal.toggle");
    expect(findT3KeybindClash("ctrl+alt+l", "global", fakeT3, true)).toBe("terminal.toggle");
  });

  it("ignores T3 bindings whose when clause cannot hold where the Mocha key fires", () => {
    expect(findT3KeybindClash("mod+alt+k", "global", fakeT3, true)).toBeNull();
    expect(findT3KeybindClash("j", "home", fakeT3, true)).toBeNull();
    expect(findT3KeybindClash("mod+alt+x", "global", fakeT3, false)).toBeNull();
    expect(findT3KeybindClash("mod+alt+x", "global", fakeT3, true)).toBe("theme.select");
  });

  it("counts a when clause that can hold, and global chords inside the composer", () => {
    expect(findT3KeybindClash("k", "home", fakeT3, true)).toBe("chat.find");
    expect(findT3KeybindClash("mod+alt+shift+f", "global", fakeT3, true)).toBe(
      "projectSearch.toggle",
    );
  });

  it("matches a printed symbol to its shifted key", () => {
    expect(findT3KeybindClash("?", "home", fakeT3, true)).toBe("commandPalette.toggle");
  });

  it("leaves a different chord alone", () => {
    expect(findT3KeybindClash("mod+alt+shift+h", "global", fakeT3, true)).toBeNull();
    expect(findT3KeybindClash("alt+h", "global", fakeT3, true)).toBeNull();
  });
});

describe("Mocha defaults", () => {
  it.each([true, false])("are clear of T3's default keybindings (isMac %s)", (isMac) => {
    const clashes = (Object.keys(MOCHA_KEYBIND_DEFAULTS) as Array<MochaKeybindId>).flatMap((id) => {
      const command = findT3KeybindClash(
        MOCHA_KEYBIND_DEFAULTS[id],
        keybindScope(id),
        DEFAULT_RESOLVED_KEYBINDINGS,
        isMac,
      );
      return command === null ? [] : [`${id} -> ${command}`];
    });
    expect(clashes).toEqual([]);
  });
});
