import { T, useGT } from "gt-react";

import { cn } from "../lib/utils";
import { deriveGlanceSnapshot, formatGlanceTime, safeExternalUrl } from "./ambientGlance.logic";
import { MOCHA_MONO_LABEL, MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { useWorkspaceFeed } from "./useWorkspaceFeed";

const MAX_MAIL = 4;
const LINK =
  "min-w-0 truncate rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Dark cockpit: priority mail and the next meetings from the workspace feed, or one quiet line. */
export function MochaMailPeek(props: { readonly now: number }) {
  const gt = useGT();
  const feed = useWorkspaceFeed();
  // The glance snapshot already sorts and drops past events; mail keeps the feed's own order.
  const { events } = deriveGlanceSnapshot({
    github: null,
    workspace: feed,
    seenAt: null,
    now: props.now,
  });
  const mail = (feed?.mail ?? []).slice(0, MAX_MAIL);

  if (mail.length === 0 && events.length === 0) {
    return (
      <section aria-labelledby="mocha-mail" className={MOCHA_SECTION}>
        <MochaSectionLabel id="mocha-mail">
          <T>Mail & Next</T>
        </MochaSectionLabel>
        <p className={MOCHA_MONO_LABEL}>
          {feed === null ? gt`No important mail · feed not synced yet` : gt`No important mail`}
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="mocha-mail" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-mail">
        <T>Mail & Next</T>
      </MochaSectionLabel>
      {mail.length > 0 ? (
        <ul className="grid gap-(--mocha-space-row)">
          {mail.map((item) => {
            const mailUrl = safeExternalUrl(item.url);
            return (
              <li key={item.id} className="grid text-xs">
                {mailUrl ? (
                  <a
                    href={mailUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(LINK, "text-foreground")}
                  >
                    {item.subject}
                  </a>
                ) : (
                  <span className="truncate text-foreground">{item.subject}</span>
                )}
                <span
                  className={cn(
                    MOCHA_MONO_LABEL,
                    "flex items-baseline justify-between gap-(--mocha-space-row) normal-case",
                  )}
                >
                  <span className="min-w-0 truncate">{item.from}</span>
                  <span className="shrink-0 tabular-nums">{formatGlanceTime(item.time)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {events.length > 0 ? (
        <ul className="grid gap-(--mocha-space-row)">
          {events.map((event) => {
            const joinUrl = safeExternalUrl(event.joinUrl);
            return (
              <li key={event.id} className="flex items-baseline gap-(--mocha-space-row) text-xs">
                <span className="w-11 shrink-0 font-mono text-2xs tabular-nums text-muted-foreground">
                  {formatGlanceTime(event.startsAt)}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">{event.title}</span>
                {joinUrl ? (
                  <a
                    href={joinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(MOCHA_MONO_LABEL, LINK, "shrink-0")}
                  >
                    <T>Join</T>
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
