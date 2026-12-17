import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { HouseIcon } from "lucide-react";

import { cn } from "../lib/utils";
import { MochaBroadcastPill } from "./MochaBroadcastUi";
import { countNeedsYou } from "./mochaHome.logic";
import { MochaKeybindsHost } from "./MochaKeybindsDialog";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

/** Top sidebar row: Mocha Home, with the live count of threads waiting on you. Also hosts Mocha's keybinds. */
export function MochaHomeSidebarLink() {
  const gt = useGT();
  const count = countNeedsYou(useMochaHomeThreads());
  return (
    <>
      <MochaKeybindsHost />
      <div className="mb-(--mocha-space-mark) flex items-center gap-1">
        <Link
          to="/mocha"
          data-mocha-home-link=""
          aria-label={count > 0 ? gt`Mocha Home, ${{ count }} need you` : gt`Mocha Home`}
          className="flex h-8 min-w-0 flex-1 items-center gap-(--mocha-space-row) rounded-md px-(--mocha-space-row) text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70 data-[status=active]:bg-sidebar-row-active data-[status=active]:text-sidebar-foreground"
        >
          <HouseIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          <span className="min-w-0 flex-1 truncate">
            <T>Mocha Home</T>
          </span>
          <span
            aria-hidden
            className={cn(
              "font-mono text-2xs tabular-nums",
              count > 0 ? "text-sidebar-foreground" : "text-placeholder",
            )}
          >
            {count}
          </span>
        </Link>
        <MochaBroadcastPill />
      </div>
    </>
  );
}
