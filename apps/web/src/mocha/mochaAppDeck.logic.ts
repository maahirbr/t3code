import * as Schema from "effect/Schema";

export const APP_DECK_STORAGE_KEY = "mocha:apps:v1";

const AppTileSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  target: Schema.String,
  kind: Schema.Literals(["app", "url"]),
});
export type AppTile = typeof AppTileSchema.Type;

/** Null means "never edited": the defaults show, and Reset returns to that state. */
export const AppTilesSchema = Schema.NullOr(Schema.Array(AppTileSchema));

/* oxlint-disable t3code/no-untranslated-copy -- app names are proper nouns, stored as user data */
export const DEFAULT_APP_TILES: ReadonlyArray<AppTile> = [
  { id: "bitwig", label: "Bitwig", target: "/Applications/Bitwig Studio.app", kind: "app" },
  { id: "scansion", label: "Scansion", target: "/Applications/Scansion.app", kind: "app" },
  { id: "obsidian", label: "Obsidian", target: "/Applications/Obsidian.app", kind: "app" },
  { id: "figma", label: "Figma", target: "/Applications/Figma.app", kind: "app" },
  { id: "tailscale", label: "Tailscale", target: "/Applications/Tailscale.app", kind: "app" },
  { id: "nailr", label: "Nailr", target: "https://nailr.dev", kind: "url" },
];
/* oxlint-enable t3code/no-untranslated-copy */

export function resolveAppTiles(stored: ReadonlyArray<AppTile> | null): ReadonlyArray<AppTile> {
  return stored ?? DEFAULT_APP_TILES;
}

export type NewAppTileResult =
  | { readonly tile: AppTile }
  | { readonly error: "label" | "target" | "duplicate" };

function slugify(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "app"
  );
}

/** Only absolute `.app` bundles and http(s) URLs: anything else is not a launch target. */
function resolveTarget(raw: string): Pick<AppTile, "target" | "kind"> | null {
  const target = raw.trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(target)) {
    try {
      const url = new URL(target);
      return url.hostname === "" ? null : { target: url.href, kind: "url" };
    } catch {
      return null;
    }
  }
  if (target.startsWith("/") && /\.app$/i.test(target) && !target.split("/").includes("..")) {
    return { target, kind: "app" };
  }
  return null;
}

export function parseNewAppTile(
  label: string,
  target: string,
  tiles: ReadonlyArray<AppTile>,
): NewAppTileResult {
  const name = label.trim();
  if (name === "") return { error: "label" };
  const resolved = resolveTarget(target);
  if (resolved === null) return { error: "target" };
  if (tiles.some((tile) => tile.target === resolved.target)) return { error: "duplicate" };
  const base = slugify(name);
  const ids = new Set(tiles.map((tile) => tile.id));
  let id = base;
  for (let suffix = 2; ids.has(id); suffix += 1) id = `${base}-${suffix}`;
  return { tile: { id, label: name, ...resolved } };
}

export function removeAppTile(tiles: ReadonlyArray<AppTile>, id: string): ReadonlyArray<AppTile> {
  return tiles.filter((tile) => tile.id !== id);
}
