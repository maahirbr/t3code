import { Navigate, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useState, type ReactNode } from "react";

import { countNeedsYou } from "./mochaHome.logic";
import { useMochaLook } from "./mochaLook";
import { useMochaHomeThreads } from "./useMochaHomeThreads";

/**
 * Puts the Needs you count on <html>. A phone unmounts the sidebar, so only a root property can
 * mark the button that opens it (`mochaLook.css`). Fleet's chip reads the label the same way.
 */
export function MochaNeedsYouHost() {
  const gt = useGT();
  const count = countNeedsYou(useMochaHomeThreads());
  const label = count > 0 ? gt`Needs you · ${{ count }}` : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- CSS and the Fleet script read these from the document, outside React.
  useEffect(() => {
    if (label === null) return;
    const root = document.documentElement;
    root.dataset.mochaNeedsYou = "";
    root.style.setProperty("--mocha-needs-you", JSON.stringify(label));
    root.style.setProperty("--mocha-needs-you-count", JSON.stringify(String(count)));
    return () => {
      delete root.dataset.mochaNeedsYou;
      root.style.removeProperty("--mocha-needs-you");
      root.style.removeProperty("--mocha-needs-you-count");
    };
  }, [label, count]);
  const isLanded = useLocation({ select: ({ pathname }) => !BEFORE_LANDING.has(pathname) });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Any other page ends the first landing for the whole app, also a start that opened on a thread.
  useEffect(() => {
    if (isLanded) landed = true;
  }, [isLanded]);
  return null;
}

let landed = false;
/** The pages a start can pass through before its first landing. */
const BEFORE_LANDING = new Set(["/", "/pair", "/welcome"]);

/**
 * The first landing of a start opens Home when something waits on you. Every later visit to `/`
 * starts a draft, as T3 does.
 */
export function MochaFirstLanding({ children }: { readonly children: ReactNode }) {
  const [isFirst] = useState(() => !landed);
  const isMochaLook = useMochaLook() === "mocha";
  const count = countNeedsYou(useMochaHomeThreads());
  if (isFirst && isMochaLook && count > 0) return <Navigate to="/mocha" replace />;
  return children;
}
