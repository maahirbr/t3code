import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AppTilesSchema,
  DEFAULT_APP_TILES,
  parseNewAppTile,
  removeAppTile,
  resolveAppIconKind,
  resolveAppTiles,
} from "./mochaAppDeck.logic";

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(AppTilesSchema));

describe("app deck storage", () => {
  it("shows the defaults until the deck is edited, and an emptied deck stays empty", () => {
    expect(resolveAppTiles(null)).toBe(DEFAULT_APP_TILES);
    expect(resolveAppTiles([])).toEqual([]);
  });

  it("rejects stored tiles with an unknown kind", () => {
    expect(decode('[{"id":"x","label":"X","target":"/x.app","kind":"app"}]')._tag).toBe("Some");
    expect(decode('[{"id":"x","label":"X","target":"/x.app","kind":"shell"}]')._tag).toBe("None");
  });
});

describe("parseNewAppTile", () => {
  it("accepts an app bundle path and an https URL", () => {
    expect(parseNewAppTile(" Logic Pro ", "/Applications/Logic Pro.app/", [])).toEqual({
      tile: {
        id: "logic-pro",
        label: "Logic Pro",
        target: "/Applications/Logic Pro.app",
        kind: "app",
      },
    });
    expect(parseNewAppTile("Docs", "https://example.com/docs", [])).toEqual({
      tile: { id: "docs", label: "Docs", target: "https://example.com/docs", kind: "url" },
    });
  });

  it("refuses empty labels, non-launch targets and duplicates", () => {
    expect(parseNewAppTile("  ", "/Applications/A.app", [])).toEqual({ error: "label" });
    for (const target of ["/usr/bin/rm", "Figma.app", "file:///etc", "/Applications/../x.app"]) {
      expect(parseNewAppTile("X", target, [])).toEqual({ error: "target" });
    }
    expect(parseNewAppTile("Figma", "/Applications/Figma.app", DEFAULT_APP_TILES)).toEqual({
      error: "duplicate",
    });
  });

  it("keeps ids unique", () => {
    const result = parseNewAppTile("Figma", "/Applications/Figma Beta.app", DEFAULT_APP_TILES);
    expect(result).toMatchObject({ tile: { id: "figma-2" } });
  });

  it("removes a tile by id", () => {
    expect(removeAppTile(DEFAULT_APP_TILES, "nailr").map((tile) => tile.id)).not.toContain("nailr");
  });
});

describe("resolveAppIconKind", () => {
  it("gives every default tile its own mark", () => {
    expect(DEFAULT_APP_TILES).toHaveLength(11);
    expect(DEFAULT_APP_TILES.map(resolveAppIconKind)).toEqual(
      DEFAULT_APP_TILES.map((tile) => tile.id),
    );
  });

  it("matches by bundle name or host, case-insensitive, then falls back by kind", () => {
    const tile = (id: string, target: string, kind: "app" | "url") =>
      resolveAppIconKind({ id, label: id, target, kind });
    expect(tile("x", "/Applications/Visual Studio Code.app", "app")).toBe("vscode");
    expect(tile("x", "/Applications/Google Chrome.app", "app")).toBe("chrome");
    expect(tile("x", "/Applications/SPOTIFY.app", "app")).toBe("spotify");
    expect(tile("x", "/System/Applications/Music.app", "app")).toBe("music");
    expect(tile("x", "/Applications/Achudio.app", "app")).toBe("achudio");
    expect(tile("x", "https://www.linear.app/team", "url")).toBe("linear");
    expect(tile("Figma-2", "/Applications/Figma Beta.app", "app")).toBe("app");
    expect(tile("x", "/Applications/Logic Pro.app", "app")).toBe("app");
    expect(tile("x", "https://example.com", "url")).toBe("url");
  });
});
