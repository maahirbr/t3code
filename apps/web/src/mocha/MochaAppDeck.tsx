import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { Input } from "../components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { readLocalApi } from "../localApi";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentScope } from "../state/session";
import { shellEnvironment } from "../state/shell";
import { useAtomCommand } from "../state/use-atom-command";
import {
  APP_DECK_STORAGE_KEY,
  AppTilesSchema,
  parseNewAppTile,
  removeAppTile,
  resolveAppTiles,
  type AppTile,
} from "./mochaAppDeck.logic";
import { MochaAppIcon } from "./MochaAppIcon";
import {
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";

const QUIET_BUTTON =
  "cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Tiles that keep their own button; the rest sit in the menu. Deck order decides which. */
const PINNED_TILES = 4;

const TILE = "rounded border border-border bg-card text-muted-foreground";
const TILE_BUTTON =
  "flex h-8 cursor-pointer items-center outline-none transition-colors duration-200 hover:border-foreground/30 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Right-rail launcher: Mac apps open on this machine's server host, links in the browser. */
export function MochaAppDeck() {
  const gt = useGT();
  const [stored, setStored] = useLocalStorage(APP_DECK_STORAGE_KEY, null, AppTilesSchema);
  const tiles = resolveAppTiles(stored);
  const more = tiles.slice(PINNED_TILES);
  const environmentId = usePrimaryEnvironmentId();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);

  const launch = async (tile: AppTile) => {
    setError(null);
    if (tile.kind === "url") {
      const api = readLocalApi();
      if (!api) {
        window.open(tile.target, "_blank", "noopener,noreferrer");
        return;
      }
      await api.shell
        .openExternal(tile.target)
        .catch(() => setError(gt`Could not open ${{ name: tile.label }}.`));
      return;
    }
    if (environmentId === null || !canOperate) {
      setError(gt`Apps open only on this Mac's own server.`);
      return;
    }
    const result = await openInEditor({
      environmentId,
      input: { cwd: tile.target, editor: "file-manager", position: {} },
    });
    if (result._tag === "Failure") setError(gt`Could not open ${{ name: tile.label }}.`);
  };

  const add = () => {
    const result = parseNewAppTile(label, target, tiles);
    if ("error" in result) {
      setError(
        result.error === "label"
          ? gt`Name the tile.`
          : result.error === "duplicate"
            ? gt`That target is already on the deck.`
            : gt`Use a /Applications/….app path or an https:// link.`,
      );
      return;
    }
    setStored([...tiles, result.tile]);
    setLabel("");
    setTarget("");
    setError(null);
  };

  return (
    <section aria-labelledby="mocha-launch" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-launch">
          <T>Launch</T>
        </MochaSectionLabel>
        <div className="flex gap-(--mocha-space-plate)">
          {editing ? (
            <button
              type="button"
              className={cn(MOCHA_MONO_LABEL, QUIET_BUTTON)}
              onClick={() => {
                setStored(null);
                setError(null);
              }}
            >
              <T>Reset</T>
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={editing}
            className={cn(MOCHA_MONO_LABEL, QUIET_BUTTON, editing && "text-foreground")}
            onClick={() => {
              setEditing(!editing);
              setError(null);
            }}
          >
            {editing ? <T>Done</T> : <T>Edit</T>}
          </button>
        </div>
      </div>

      {tiles.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          <T>No tiles. Edit to add one, or Reset.</T>
        </p>
      ) : editing ? (
        <ul className="grid grid-cols-2 gap-(--mocha-space-row)">
          {tiles.map((tile) => (
            <li
              key={tile.id}
              className={cn(
                MOCHA_MONO_LABEL,
                TILE,
                "flex h-8 min-w-0 items-center gap-(--mocha-space-row) pr-(--mocha-space-row) pl-(--mocha-space-body)",
              )}
            >
              <MochaAppIcon tile={tile} />
              <span className="min-w-0 flex-1 truncate text-foreground">{tile.label}</span>
              <button
                type="button"
                aria-label={gt`Remove ${{ name: tile.label }}`}
                onClick={() => setStored(removeAppTile(tiles, tile.id))}
                className={cn(QUIET_BUTTON, "h-5 px-1 hover:text-destructive")}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex gap-(--mocha-space-row)">
          {tiles.slice(0, PINNED_TILES).map((tile) => (
            <Tooltip key={tile.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => void launch(tile)}
                    aria-label={gt`Open ${{ name: tile.label }}`}
                    className={cn(TILE, TILE_BUTTON, "w-10 shrink-0 justify-center")}
                  />
                }
              >
                <MochaAppIcon tile={tile} />
              </TooltipTrigger>
              <TooltipPopup>{tile.label}</TooltipPopup>
            </Tooltip>
          ))}
          {more.length > 0 ? (
            <Menu>
              <MenuTrigger
                render={
                  <button
                    type="button"
                    className={cn(
                      MOCHA_MONO_LABEL,
                      TILE,
                      TILE_BUTTON,
                      "min-w-0 flex-1 justify-between gap-(--mocha-space-row) px-(--mocha-space-body)",
                    )}
                  />
                }
              >
                <span className="truncate">{gt`${{ count: more.length }} more`}</span>
                <ChevronDownIcon aria-hidden className="size-3.5 shrink-0" />
              </MenuTrigger>
              <MenuPopup align="end">
                {more.map((tile) => (
                  <MenuItem key={tile.id} onClick={() => void launch(tile)}>
                    <MochaAppIcon tile={tile} />
                    {tile.label}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      )}

      {editing ? (
        <form
          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] items-center gap-(--mocha-space-row)"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Input
            size="compact"
            font="mono"
            value={label}
            onChange={(event) => setLabel(event.currentTarget.value)}
            placeholder={gt`Name`}
            aria-label={gt`Tile name`}
          />
          <Input
            size="compact"
            font="mono"
            value={target}
            onChange={(event) => setTarget(event.currentTarget.value)}
            placeholder="/Applications/….app"
            aria-label={gt`App path or link`}
          />
          <button type="submit" className={cn(MOCHA_MONO_LABEL, QUIET_BUTTON, "px-1")}>
            <T>Add</T>
          </button>
        </form>
      ) : null}

      {error !== null ? (
        <p role="alert" className="truncate text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
