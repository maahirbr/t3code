import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { HouseIcon } from "lucide-react";
import { useEffect } from "react";

import { useSidebarMobile } from "../components/ui/sidebar";
import { cn } from "../lib/utils";
import { MochaBroadcastPill } from "./MochaBroadcastUi";
import { countNeedsYou } from "./mochaHome.logic";
import { MochaKeybindsHost } from "./MochaKeybindsDialog";
import { MochaReminderDot } from "./MochaRemindersHost";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

function applyFleetChip(label: string | null) {
  const root = document.documentElement;
  if (label === null) {
    delete root.dataset.mochaNeedsYou;
    root.style.removeProperty("--mocha-needs-you");
  } else {
    root.dataset.mochaNeedsYou = "";
    root.style.setProperty("--mocha-needs-you", JSON.stringify(label));
  }
}

/** Top sidebar row: Mocha Home, with the live count of threads waiting on you. Also hosts Mocha's keybinds. */
export function MochaHomeSidebarLink() {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const count = countNeedsYou(useMochaHomeThreads());
  const fleetChip = count > 0 ? gt`Needs you · ${{ count }}` : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fleet is a separate script on this page; mochaFleetLook.css draws its NEEDS YOU chip from these root properties.
  useEffect(() => {
    applyFleetChip(fleetChip);
    return () => applyFleetChip(null);
  }, [fleetChip]);
  return (
    <>
      <MochaKeybindsHost />
      <div className="mb-(--mocha-space-mark) flex items-center gap-1">
        <Link
          to="/mocha"
          data-mocha-home-link=""
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
          aria-label={count > 0 ? gt`Mocha Home, ${{ count }} need you` : gt`Mocha Home`}
          className="flex h-8 min-w-0 flex-1 items-center gap-(--mocha-space-row) rounded-md px-(--mocha-space-row) text-sm font-medium text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/70 data-[status=active]:bg-sidebar-row-active data-[status=active]:text-sidebar-foreground"
        >
          <HouseIcon aria-hidden className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          <span className="min-w-0 flex-1 truncate">
            <T>Mocha Home</T>
          </span>
          <MochaReminderDot />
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
