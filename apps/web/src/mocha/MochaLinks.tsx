import { T, useGT } from "gt-react";
import { useState } from "react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { useMochaBroadcast } from "./mochaBroadcast";
import {
  addLink,
  countLinkClick,
  LINKS_STORAGE_KEY,
  MochaLinksSchema,
  orderLinks,
  removeLink,
  togglePinnedLink,
  type MochaLinks as Links,
} from "./mochaLinks.logic";
import {
  MOCHA_LINE_ACTION,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";

const NO_LINKS: Links = [];
// Quiet until the row is in use; a touch screen has no hover, so there they stay. They sit over the
// row end, so a hidden action takes no width from the label.
const ROW_ACTIONS =
  "absolute inset-y-0 right-0 flex items-baseline gap-(--mocha-space-body) bg-linear-to-r from-transparent to-background to-20% pl-8 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100";
const FIELD =
  "h-8 min-w-0 rounded-(--control-radius) bg-card px-(--mocha-space-body) font-mono text-xs text-foreground outline-none placeholder:text-placeholder focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70";

function AddLinkForm(props: { readonly links: Links; readonly onAdded: (links: Links) => void }) {
  const gt = useGT();
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-(--mocha-space-row)"
      onSubmit={(event) => {
        event.preventDefault();
        const result = addLink(props.links, url, label);
        if ("links" in result) props.onAdded(result.links);
        else {
          setError(
            result.error === "url"
              ? gt`Only https links can be added`
              : gt`That link is already here`,
          );
        }
      }}
    >
      <input
        autoFocus
        value={url}
        onChange={(event) => {
          setUrl(event.currentTarget.value);
          setError(null);
        }}
        placeholder="https://"
        aria-label={gt`Link address`}
        aria-invalid={error !== null}
        data-mocha-sensitive={url === "" ? undefined : ""}
        className={FIELD}
      />
      <input
        value={label}
        onChange={(event) => setLabel(event.currentTarget.value)}
        placeholder={gt`Name`}
        aria-label={gt`Link name`}
        data-mocha-sensitive={label === "" ? undefined : ""}
        className={FIELD}
      />
      <button type="submit" className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}>
        <T>Add</T>
      </button>
      {error !== null ? (
        <p role="alert" className="col-span-full text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Pinned links, then the rest by how often they are opened from here. */
export function MochaLinks() {
  const gt = useGT();
  const [links, setLinks] = useLocalStorage(LINKS_STORAGE_KEY, NO_LINKS, MochaLinksSchema);
  const [adding, setAdding] = useState(false);
  const broadcast = useMochaBroadcast();
  return (
    <section aria-labelledby="mocha-links" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-links">
          <T>Links</T>
        </MochaSectionLabel>
        <button
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
          className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
        >
          {adding ? <T>Cancel</T> : <T>Add link</T>}
        </button>
      </div>
      {adding ? (
        <AddLinkForm
          links={links}
          onAdded={(next) => {
            setLinks(next);
            setAdding(false);
          }}
        />
      ) : null}
      {links.length > 0 ? (
        <ul className="grid grid-cols-1 gap-(--mocha-space-row)">
          {orderLinks(links).map((link) => (
            <li key={link.url} className="group relative flex min-w-0 items-baseline">
              <SharedTooltipTrigger
                // The tooltip renders outside the blurred row, so it would show the name again.
                label={broadcast ? gt`Broadcast mode` : link.label}
                render={
                  <a
                    href={link.url}
                    data-mocha-sensitive=""
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setLinks((current) => countLinkClick(current, link.url))}
                    className="min-w-0 flex-1 truncate rounded-sm text-sm text-foreground outline-none transition-colors duration-200 hover:text-foreground/80 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                {link.label}
              </SharedTooltipTrigger>
              <span className={ROW_ACTIONS}>
                <button
                  type="button"
                  aria-pressed={link.pinned}
                  aria-label={
                    link.pinned
                      ? gt`Unpin ${{ name: link.label }}`
                      : gt`Pin ${{ name: link.label }}`
                  }
                  onClick={() => setLinks((current) => togglePinnedLink(current, link.url))}
                  className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
                >
                  {link.pinned ? <T>Pinned</T> : <T>Pin</T>}
                </button>
                <button
                  type="button"
                  aria-label={gt`Remove ${{ name: link.label }}`}
                  onClick={() => setLinks((current) => removeLink(current, link.url))}
                  className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
                >
                  <T>Remove</T>
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
