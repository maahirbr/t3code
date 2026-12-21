import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { HouseIcon } from "lucide-react";

import { useSidebarMobile } from "../components/ui/sidebar";
import { MochaBroadcastPill } from "./MochaBroadcastUi";
import { countNeedsYou } from "./mochaHome.logic";
import { MochaKeybindsHost } from "./MochaKeybindsDialog";
import { MochaReminderDot } from "./MochaRemindersHost";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

/** Top sidebar row: Mocha Home, with the live count of threads waiting on you. Also hosts Mocha's keybinds. */
export function MochaHomeSidebarLink() {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const count = countNeedsYou(useMochaHomeThreads());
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
          aria-label={
            count > 0
              ? gt`Home, ${plural({ count }, { one: part`${{ count }} thread needs you`, other: part`${{ count }} threads need you` })}`
              : gt({ context: "the home screen" })`Home`
          }
          className="flex h-8 min-w-min flex-1 items-center gap-(--mocha-space-row) rounded-md px-(--mocha-space-row) text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70 data-[status=active]:bg-sidebar-row-active data-[status=active]:text-sidebar-foreground"
        >
          <HouseIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          <span className="flex-1 whitespace-nowrap">
            <T context="the home screen">Home</T>
          </span>
          <MochaReminderDot />
          {count > 0 ? (
            <span
              aria-hidden
              className="flex shrink-0 items-center gap-(--mocha-space-mark) text-xs whitespace-nowrap text-warning-foreground tabular-nums"
            >
              <i className="size-1.5 rounded-full bg-current" />
              {gt`${plural(
                { count },
                { one: part`${{ count }} needs you`, other: part`${{ count }} need you` },
              )}`}
            </span>
          ) : null}
        </Link>
        <MochaBroadcastPill />
      </div>
    </>
  );
}
