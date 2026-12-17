import { initMochaBroadcast } from "./mochaBroadcast";
import { initMochaBroadcastPeek } from "./mochaBroadcastPeek";
import { initMochaFocus } from "./mochaFocus";
import { initMochaLook } from "./mochaLook";

/** Starts every app-wide Mocha listener; the returned function stops them all. */
export function initMocha(): () => void {
  const stops = [initMochaLook(), initMochaBroadcast(), initMochaBroadcastPeek(), initMochaFocus()];
  return () => {
    for (const stop of stops) stop();
  };
}
