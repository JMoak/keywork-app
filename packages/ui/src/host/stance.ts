import { type Accessor, createSignal, onCleanup } from "solid-js";
import type { Stance, StancePort } from "./port.ts";

export const inFrontAndShown: Stance = { stands: "in-front", consoleShown: true };

// Where the stead stands, followed for as long as the reactive owner lives. A page with no host
// to ask is the window the keeper is looking at.
export function followStance(port: StancePort | undefined): Accessor<Stance> {
  const [held, setHeld] = createSignal(inFrontAndShown);
  if (port === undefined) return held;
  let heard = false;
  onCleanup(
    port.onChange((next) => {
      heard = true;
      setHeld(next);
    }),
  );
  void port.read().then(
    (read) => {
      if (!heard) setHeld(read);
    },
    () => undefined,
  );
  return held;
}
