import { T, useGT } from "gt-react";

import { cn } from "../lib/utils";
import { formatGlanceTime, safeExternalUrl } from "./ambientGlance.logic";
import { MOCHA_LABEL, MOCHA_SECTION, MochaSectionLabel } from "./MochaSectionLabel";
import { useWorkspaceFeed } from "./useWorkspaceFeed";

const MAX_MAIL = 4;
const LINK =
  "min-w-0 truncate rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

/** Dark cockpit: priority mail from the workspace feed, or one quiet line. Nothing without a feed. */
export function MochaMailPeek() {
  const gt = useGT();
  const feed = useWorkspaceFeed();
  if (feed === null) return null;
  const mail = feed.mail.slice(0, MAX_MAIL);

  if (mail.length === 0) {
    return (
      <section aria-labelledby="mocha-mail" className={MOCHA_SECTION}>
        <MochaSectionLabel id="mocha-mail">
          <T>Mail</T>
        </MochaSectionLabel>
        <p className={MOCHA_LABEL}>{gt`No important mail`}</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="mocha-mail" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-mail">
        <T>Mail</T>
      </MochaSectionLabel>
      <ul className="grid gap-(--mocha-space-row)">
        {mail.map((item) => {
          const mailUrl = safeExternalUrl(item.url);
          return (
            <li key={item.id} className="grid text-sm">
              {mailUrl ? (
                <a
                  data-mocha-sensitive=""
                  href={mailUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(LINK, "text-foreground")}
                >
                  {item.subject}
                </a>
              ) : (
                <span data-mocha-sensitive="" className="truncate text-foreground">
                  {item.subject}
                </span>
              )}
              <span
                className={cn(
                  MOCHA_LABEL,
                  "flex items-baseline justify-between gap-(--mocha-space-row)",
                )}
              >
                <span data-mocha-sensitive="" className="min-w-0 truncate">
                  {item.from}
                </span>
                <span className="shrink-0 tabular-nums">{formatGlanceTime(item.time)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
