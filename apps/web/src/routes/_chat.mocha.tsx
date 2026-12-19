import { createFileRoute } from "@tanstack/react-router";

import { MochaHome } from "../mocha/MochaHome";

export interface MochaHomeSearch {
  readonly capture?: boolean;
  /** The thread key of the Needs you card to select. */
  readonly card?: string;
}

function validateMochaHomeSearch(search: Record<string, unknown>): MochaHomeSearch {
  return {
    ...(search.capture === true || search.capture === "true" ? { capture: true } : {}),
    ...(typeof search.card === "string" ? { card: search.card } : {}),
  };
}

function MochaHomeRoute() {
  const { capture, card } = Route.useSearch();
  return <MochaHome capture={capture === true} card={card ?? null} />;
}

export const Route = createFileRoute("/_chat/mocha")({
  validateSearch: validateMochaHomeSearch,
  component: MochaHomeRoute,
});
