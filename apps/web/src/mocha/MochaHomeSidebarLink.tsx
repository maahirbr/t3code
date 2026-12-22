import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { HouseIcon } from "lucide-react";

import { useSidebarMobile } from "../components/ui/sidebar";
import { MochaBroadcastPill } from "./MochaBroadcastUi";
import { countDone, countNeedsYou } from "./mochaHome.logic";
import { useMochaFocus } from "./mochaFocus";
import { MochaKeybindsHost } from "./MochaKeybindsDialog";
import { MochaReminderDot } from "./MochaRemindersHost";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

/** Top sidebar row: Mocha Home, with the live counts of threads that wait on you and that are done. Also hosts Mocha's keybinds. */
export function MochaHomeSidebarLink() {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const threads = useMochaHomeThreads();
  const count = countNeedsYou(threads);
  // Focus leaves out what can wait, and Home does the same.
  const done = useMochaFocus() ? 0 : countDone(threads);
  const home = gt({ context: "the home screen" })`Home`;
  const needsYou = gt`${plural({ count }, { one: part`${{ count }} thread needs you`, other: part`${{ count }} threads need you` })}`;
  const finished = gt({
    context: "count of threads whose agent has finished, beside the Home link",
  })`${plural({ count: done }, { one: part`${{ count: done }} done`, other: part`${{ count: done }} done` })}`;
  return (
    <>
      <MochaKeybindsHost />
      {/* The Broadcast mark takes a line of its own when it would squeeze the label. */}
      <div className="mb-(--mocha-space-mark) flex flex-wrap items-center gap-1">
        <Link
          to="/mocha"
          data-mocha-home-link=""
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
          aria-label={[home, count > 0 && needsYou, done > 0 && finished]
            .filter(Boolean)
            .join(", ")}
          className="flex h-8 min-w-min flex-1 items-center gap-(--mocha-space-row) rounded-md px-(--mocha-space-row) text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70 data-[status=active]:bg-sidebar-row-active data-[status=active]:text-sidebar-foreground"
        >
          <HouseIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          <span className="flex-1 whitespace-nowrap">
            <T context="the home screen">Home</T>
          </span>
          <MochaReminderDot />
          {/* One line high: in a long language the second count wraps out of sight. */}
          <span
            aria-hidden
            className="flex h-4 min-w-0 flex-wrap justify-end gap-x-(--mocha-space-row) overflow-hidden text-xs whitespace-nowrap tabular-nums"
          >
            {count > 0 ? (
              <span className="flex items-center gap-(--mocha-space-mark) text-warning-foreground">
                <i className="size-1.5 rounded-full bg-current" />
                {gt`${plural(
                  { count },
                  { one: part`${{ count }} needs you`, other: part`${{ count }} need you` },
                )}`}
              </span>
            ) : null}
            {done > 0 ? <span className="text-success-foreground">{finished}</span> : null}
          </span>
        </Link>
        <MochaBroadcastPill />
      </div>
    </>
  );
}
