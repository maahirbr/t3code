import { describe, expect, it } from "vite-plus/test";

import {
  activePrioritiesPreview,
  appendToQuickLog,
  dailyNotePath,
  dailyNotePreview,
  findVaultProject,
  latestQuickLogItems,
  quickLogEntry,
} from "./vaultInbox.logic";

const AT = new Date(2026, 11, 4, 9, 5);
const ENTRY = "- 2026-12-04 09:05 · new thought";

const LOG = [
  "---",
  "type: log",
  "---",
  "# Quick Log",
  "",
  "Phone captures.",
  "",
  "## Unprocessed",
  "",
  "- 2026-12-03 23:50 · first",
  "- 2026-12-03 23:55 · second",
  "",
].join("\n");

describe("findVaultProject", () => {
  it("prefers a vault under Documents, then any folder named Obsidian Vault", () => {
    const exact = { id: 1, workspaceRoot: "/Users/demo/Documents/Obsidian Vault/" };
    const other = { id: 2, workspaceRoot: "/Volumes/Backup/obsidian vault" };
    expect(findVaultProject([other, exact])).toBe(exact);
    expect(findVaultProject([{ id: 3, workspaceRoot: "/code/x" }, other])).toBe(other);
    expect(findVaultProject([{ id: 3, workspaceRoot: "/code/vault" }])).toBeNull();
  });
});

describe("quickLogEntry", () => {
  it("matches the vault's line shape and folds newlines", () => {
    expect(quickLogEntry("  new\nthought ", AT)).toBe(ENTRY);
    expect(quickLogEntry("   ", AT)).toBeNull();
    expect(dailyNotePath(AT)).toBe("01 - Daily Notes/2026-12-04.md");
  });
});

describe("appendToQuickLog", () => {
  it("adds the entry as the last Unprocessed bullet at the end of the file", () => {
    expect(appendToQuickLog(LOG, ENTRY)).toBe(LOG.replace(/\n$/, `\n${ENTRY}\n`));
  });

  it("keeps a section that follows Unprocessed untouched", () => {
    const withNext = `${LOG}\n## Processed\n\n- old\n`;
    expect(appendToQuickLog(withNext, ENTRY)).toBe(
      withNext.replace("· second\n", `· second\n${ENTRY}\n`),
    );
  });

  it("puts a blank line under an empty heading and before the next one", () => {
    expect(appendToQuickLog("# Quick Log\n\n## Unprocessed\n## Done\n", ENTRY)).toBe(
      `# Quick Log\n\n## Unprocessed\n\n${ENTRY}\n\n## Done\n`,
    );
  });

  it("creates the section or the file when missing", () => {
    expect(appendToQuickLog("# Quick Log\n\nIntro.\n\n", ENTRY)).toBe(
      `# Quick Log\n\nIntro.\n\n## Unprocessed\n\n${ENTRY}\n`,
    );
    expect(appendToQuickLog(null, ENTRY)).toBe(`# Quick Log\n\n## Unprocessed\n\n${ENTRY}\n`);
  });

  it("keeps Windows line endings", () => {
    const crlf = LOG.replaceAll("\n", "\r\n");
    expect(appendToQuickLog(crlf, ENTRY)).toBe(crlf.replace(/\r\n$/, `\r\n${ENTRY}\r\n`));
  });
});

describe("latestQuickLogItems", () => {
  it("returns the newest Unprocessed bullets first", () => {
    expect(latestQuickLogItems(LOG)).toEqual([
      "2026-12-03 23:55 · second",
      "2026-12-03 23:50 · first",
    ]);
    expect(latestQuickLogItems(LOG, 1)).toEqual(["2026-12-03 23:55 · second"]);
    expect(latestQuickLogItems("# Quick Log\n")).toEqual([]);
  });
});

describe("dailyNotePreview", () => {
  it("drops frontmatter and the title and plains inline marks", () => {
    const note = [
      "---",
      "status: active",
      "---",
      "",
      "# Monday, December 14, 2026",
      "",
      "## Index",
      "",
      "- **Skill extended**: see [[Life Reset|the reset]] and [docs](https://x.y)",
      "  - nested `code`",
      "Plain line.",
    ].join("\n");
    expect(dailyNotePreview(note)).toEqual([
      { kind: "heading", text: "Index" },
      { kind: "bullet", text: "Skill extended: see the reset and docs", depth: 0 },
      { kind: "bullet", text: "nested code", depth: 1 },
      { kind: "text", text: "Plain line." },
    ]);
  });
});

describe("activePrioritiesPreview", () => {
  it("keeps open items under their headings, cut to the bold title", () => {
    const note = [
      "---",
      "status: active",
      "---",
      "# Active Priorities",
      "",
      "Single source of truth.",
      "",
      "### 🔴 URGENT (do today)",
      "",
      "- [ ] 2026-12-03 — **Revoke three API keys** (ElevenLabs). Steps in [[Keys to Revoke]].",
      "- [ ] **Metronome:** LIVE, logging collapsed",
      "  - nested detail",
      "### Open Tasks",
      "- [x] 2026-10-23 — **Install macOS** done",
      "- [ ] Plain open item with [[Machine Maintenance|notes]]",
      "### Completed Tasks",
      "- [x] **Shipped**",
    ].join("\n");
    expect(activePrioritiesPreview(note)).toEqual([
      { heading: "🔴 URGENT (do today)", items: ["Revoke three API keys", "Metronome"] },
      { heading: "Open Tasks", items: ["Plain open item with notes"] },
    ]);
    expect(activePrioritiesPreview("")).toEqual([]);
  });
});
