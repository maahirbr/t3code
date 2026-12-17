import * as Schema from "effect/Schema";

import { safeExternalUrl } from "./ambientGlance.logic";

export const LINKS_STORAGE_KEY = "mocha:links:v1";

const MochaLink = Schema.Struct({
  url: Schema.String,
  label: Schema.String,
  pinned: Schema.Boolean,
  clicks: Schema.Number,
});
export type MochaLink = typeof MochaLink.Type;
export const MochaLinksSchema = Schema.Array(MochaLink);
export type MochaLinks = typeof MochaLinksSchema.Type;

export type NewLinkResult =
  | { readonly links: MochaLinks }
  | { readonly error: "url" | "duplicate" };

const HAS_SCHEME = /^[a-z][a-z\d+.-]*:/i;

/** Adds a pinned link. `example.com` means https; any other scheme is refused. */
export function addLink(links: MochaLinks, rawUrl: string, rawLabel: string): NewLinkResult {
  const typed = rawUrl.trim();
  const url = safeExternalUrl(typed === "" || HAS_SCHEME.test(typed) ? typed : `https://${typed}`);
  if (url === undefined) return { error: "url" };
  if (links.some((link) => link.url === url)) return { error: "duplicate" };
  const label = rawLabel.trim() || new URL(url).hostname.replace(/^www\./, "");
  return { links: [...links, { url, label, pinned: true, clicks: 0 }] };
}

export function removeLink(links: MochaLinks, url: string): MochaLinks {
  return links.filter((link) => link.url !== url);
}

export function togglePinnedLink(links: MochaLinks, url: string): MochaLinks {
  return links.map((link) => (link.url === url ? { ...link, pinned: !link.pinned } : link));
}

export function countLinkClick(links: MochaLinks, url: string): MochaLinks {
  return links.map((link) => (link.url === url ? { ...link, clicks: link.clicks + 1 } : link));
}

/** Pins in the order they were added, then the rest by clicks. Stored rows are not trusted. */
export function orderLinks(links: MochaLinks): MochaLinks {
  const safe = links.filter((link) => safeExternalUrl(link.url) !== undefined);
  return [
    ...safe.filter((link) => link.pinned),
    ...safe
      .filter((link) => !link.pinned)
      .toSorted((a, b) => b.clicks - a.clicks || a.label.localeCompare(b.label)),
  ];
}
