import { createFileRoute } from "@tanstack/react-router";

import { MochaHome } from "../mocha/MochaHome";

export interface MochaHomeSearch {
  readonly capture?: boolean;
}

function validateMochaHomeSearch(search: Record<string, unknown>): MochaHomeSearch {
  return search.capture === true || search.capture === "true" ? { capture: true } : {};
}

function MochaHomeRoute() {
  const { capture } = Route.useSearch();
  return <MochaHome capture={capture === true} />;
}

export const Route = createFileRoute("/_chat/mocha")({
  validateSearch: validateMochaHomeSearch,
  component: MochaHomeRoute,
});
