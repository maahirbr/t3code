import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Input } from "../components/ui/input";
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
import { useMochaLook } from "./mochaLook";
import {
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";

const QUIET_BUTTON =
  "cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Right-rail launcher: Mac apps open on this machine's server host, links in the browser. */
export function MochaAppDeck() {
  const gt = useGT();
  const sim = useMochaLook() === "sim";
  const [stored, setStored] = useLocalStorage(APP_DECK_STORAGE_KEY, null, AppTilesSchema);
  const tiles = resolveAppTiles(stored);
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

      {tiles.length > 0 ? (
        <ul className="grid grid-cols-2 gap-(--mocha-space-row)">
          {tiles.map((tile) => (
            <li key={tile.id} className="relative min-w-0">
              <button
                type="button"
                disabled={editing}
                onClick={() => void launch(tile)}
                aria-label={gt`Open ${{ name: tile.label }}`}
                className={cn(
                  MOCHA_MONO_LABEL,
                  "flex h-8 w-full min-w-0 cursor-pointer items-center gap-(--mocha-space-row) rounded border border-border px-(--mocha-space-body) text-left text-foreground outline-none transition-colors duration-200 hover:border-foreground/30 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:border-border",
                  !sim && "bg-card",
                )}
                style={sim ? { backgroundColor: "#1b1b1b" } : undefined}
              >
                <span className="text-muted-foreground">
                  <MochaAppIcon tile={tile} />
                </span>
                <span className="min-w-0 truncate">{tile.label}</span>
              </button>
              {editing ? (
                <button
                  type="button"
                  aria-label={gt`Remove ${{ name: tile.label }}`}
                  onClick={() => setStored(removeAppTile(tiles, tile.id))}
                  className={cn(
                    MOCHA_MONO_LABEL,
                    QUIET_BUTTON,
                    "absolute inset-y-0 right-1.5 my-auto h-5 px-1 hover:text-destructive",
                  )}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          <T>No tiles. Edit to add one, or Reset.</T>
        </p>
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
