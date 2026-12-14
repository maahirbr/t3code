// Fork-only: Maahir's Obsidian vault, read and appended through the projects file RPCs.
export const VAULT_WORKSPACE_ROOT = "/Users/maahirbr/Documents/Obsidian Vault";
export const QUICK_LOG_PATH = "00 - Inbox/Quick Log.md";
export const UNPROCESSED_HEADING = "## Unprocessed";
export const ACTIVE_PRIORITIES_PATH = "Active Priorities.md";

interface VaultProjectCandidate {
  readonly workspaceRoot: string;
}

const trimSlash = (path: string) => path.replace(/[\\/]+$/, "");

/** Exact root first, then any project whose folder is named "Obsidian Vault". */
export function findVaultProject<P extends VaultProjectCandidate>(
  projects: ReadonlyArray<P>,
): P | null {
  const exact = VAULT_WORKSPACE_ROOT.toLowerCase();
  return (
    projects.find((project) => trimSlash(project.workspaceRoot).toLowerCase() === exact) ??
    projects.find((project) =>
      trimSlash(project.workspaceRoot).toLowerCase().endsWith("/obsidian vault"),
    ) ??
    null
  );
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function localDate(now: Date): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function dailyNotePath(now: Date): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- A vault path, not copy.
  return `01 - Daily Notes/${localDate(now)}.md`;
}

/** The vault's entry shape: `- YYYY-MM-DD HH:MM · text`, on one line. */
export function quickLogEntry(text: string, now: Date): string | null {
  const line = text.replace(/\s+/g, " ").trim();
  if (line === "") return null;
  return `- ${localDate(now)} ${pad2(now.getHours())}:${pad2(now.getMinutes())} · ${line}`;
}

/**
 * Appends the entry as the last bullet of `## Unprocessed`, before the next heading.
 * A missing file or section gets created; every other line stays byte for byte.
 */
export function appendToQuickLog(contents: string | null, entry: string): string {
  const newline = contents?.includes("\r\n") ? "\r\n" : "\n";
  if (contents === null || contents.trim() === "") {
    return `# Quick Log${newline}${newline}${UNPROCESSED_HEADING}${newline}${newline}${entry}${newline}`;
  }
  const lines = contents.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === UNPROCESSED_HEADING);
  if (start === -1) {
    const body = contents.replace(/\s+$/, "");
    return `${body}${newline}${newline}${UNPROCESSED_HEADING}${newline}${newline}${entry}${newline}`;
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^#{1,2}\s/.test(lines[index]!)) {
      end = index;
      break;
    }
  }
  let insertAt = end;
  while (insertAt > start + 1 && lines[insertAt - 1]!.trim() === "") insertAt -= 1;
  const before = lines.slice(0, insertAt);
  // A heading straight above the first entry gets the blank line Markdown expects.
  if (insertAt === start + 1) before.push("");
  // At the end of the file the trailing blank lines collapse into one final newline.
  if (end === lines.length) return [...before, entry, ""].join(newline);
  const after = lines.slice(insertAt);
  return [...before, entry, ...(insertAt === end ? ["", ...after] : after)].join(newline);
}

/** The newest Unprocessed bullets, newest first, without their bullet marker. */
export function latestQuickLogItems(contents: string, limit = 5): ReadonlyArray<string> {
  const lines = contents.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === UNPROCESSED_HEADING);
  if (start === -1) return [];
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    if (line.startsWith("- ")) items.push(line.slice(2).trim());
  }
  return items.slice(-limit).toReversed();
}

export type DailyLine =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "bullet"; readonly text: string; readonly depth: number }
  | { readonly kind: "text"; readonly text: string };

/** Strips Markdown marks that read as noise in a small preview: bold, wiki links, link URLs. */
export function plainInline(text: string): string {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1");
}

function stripFrontmatter(contents: string): string {
  if (!contents.startsWith("---")) return contents;
  const close = contents.indexOf("\n---", 3);
  if (close === -1) return contents;
  return contents.slice(contents.indexOf("\n", close + 1) + 1);
}

export interface PrioritySection {
  readonly heading: string | null;
  readonly items: ReadonlyArray<string>;
}

/**
 * Open top-level checkboxes under their headings, each cut to its bold title when it has one.
 * Done items, nested bullets and prose drop out, so a section of only done work disappears.
 */
export function activePrioritiesPreview(contents: string): ReadonlyArray<PrioritySection> {
  const sections: { heading: string | null; items: string[] }[] = [];
  let current: { heading: string | null; items: string[] } = { heading: null, items: [] };
  for (const raw of stripFrontmatter(contents).split(/\r?\n/)) {
    const heading = /^#{2,6}\s+(.*)$/.exec(raw);
    if (heading) {
      if (current.items.length > 0) sections.push(current);
      current = { heading: plainInline(heading[1]!).trim(), items: [] };
      continue;
    }
    const item = /^[-*]\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(raw);
    if (!item || item[1] === "x" || item[1] === "X") continue;
    const body = item[2]!.replace(/^\d{4}-\d{2}-\d{2}\s+[—–-]+\s+/, "");
    const bold = /^(\*\*|__)(.+?)\1/.exec(body);
    const title = plainInline(bold ? bold[2]! : body)
      .replace(/[\s:—–-]+$/, "")
      .trim();
    if (title !== "") current.items.push(title);
  }
  if (current.items.length > 0) sections.push(current);
  return sections;
}

/** A compact reading of a daily note: frontmatter, the `# date` title and blank lines go. */
export function dailyNotePreview(contents: string): ReadonlyArray<DailyLine> {
  const body = stripFrontmatter(contents);
  const out: DailyLine[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line.trim() === "" || /^#\s/.test(line) || /^-{3,}$/.test(line.trim())) continue;
    const heading = /^#{2,6}\s+(.*)$/.exec(line);
    if (heading) {
      out.push({ kind: "heading", text: plainInline(heading[1]!) });
      continue;
    }
    const bullet = /^(\s*)[-*]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    if (bullet) {
      out.push({
        kind: "bullet",
        text: plainInline(bullet[2]!),
        depth: Math.min(2, Math.floor(bullet[1]!.length / 2)),
      });
      continue;
    }
    out.push({ kind: "text", text: plainInline(line.trim().replace(/^>\s?/, "")) });
  }
  return out;
}
