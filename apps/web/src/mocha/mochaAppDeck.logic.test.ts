import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AppTilesSchema,
  type AppTile,
  parseNewAppTile,
  removeAppTile,
  resolveAppIconKind,
} from "./mochaAppDeck.logic";

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(AppTilesSchema));

const TILES: ReadonlyArray<AppTile> = [
  { id: "figma", label: "Figma", target: "/Applications/Figma.app", kind: "app" },
  { id: "docs", label: "Docs", target: "https://example.com", kind: "url" },
];

describe("app deck storage", () => {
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
    expect(parseNewAppTile("Figma", "/Applications/Figma.app", TILES)).toEqual({
      error: "duplicate",
    });
  });

  it("keeps ids unique", () => {
    const result = parseNewAppTile("Figma", "/Applications/Figma Beta.app", TILES);
    expect(result).toMatchObject({ tile: { id: "figma-2" } });
  });

  it("removes a tile by id", () => {
    expect(removeAppTile(TILES, "docs").map((tile) => tile.id)).toEqual(["figma"]);
  });
});

describe("resolveAppIconKind", () => {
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
