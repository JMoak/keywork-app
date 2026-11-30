import type { ServerFeed } from "@keywork-app/client";
import { type Accessor, createSignal, onCleanup } from "solid-js";
import { raiseLine, sharingRefusedLine } from "./copy.ts";
import { type RaiseStage, workshopChangeOf, workshopRaiseOf } from "./port.ts";
import { refusalWords } from "./sealing.ts";

export interface RaiseShown {
  readonly text: string;
  readonly tone: "live" | "error";
}

interface Held {
  readonly creature: string;
  readonly shown: RaiseShown;
}

// The one plain line for where a creature's workshop raise stands, from the node's events, for any
// place the keeper may be looking: it clears when the workshop is made or shared in, and a sharing
// that was refused stays said until the next raise.
export function followRaiseLine(
  feed: Pick<ServerFeed, "subscribe">,
  creature: () => string | undefined,
): Accessor<RaiseShown | undefined> {
  const [held, setHeld] = createSignal<Held>();
  onCleanup(
    feed.subscribe((batch) => {
      for (const envelope of batch) {
        const raised = workshopRaiseOf(envelope);
        if (raised !== undefined && raised.creature === creature()) {
          setHeld(heldOf(raised));
          continue;
        }
        const change = workshopChangeOf(envelope);
        const done = change?.change === "created" || change?.change === "shared";
        if (done && change?.workshop.creature === creature() && held()?.shown.tone === "live") {
          setHeld(undefined);
        }
      }
    }),
  );
  return () => {
    const now = held();
    return now !== undefined && now.creature === creature() ? now.shown : undefined;
  };
}

function heldOf(raised: NonNullable<ReturnType<typeof workshopRaiseOf>>): Held | undefined {
  if (raised.stage !== "refused") {
    const stage: Exclude<RaiseStage, "refused"> = raised.stage;
    return {
      creature: raised.creature,
      shown: { text: raiseLine({ stage, folder: raised.folder }), tone: "live" },
    };
  }
  if (raised.folder === undefined) return undefined;
  const why = refusalWords({ ...raised, error: raised.error ?? "" });
  return {
    creature: raised.creature,
    shown: { text: sharingRefusedLine(raised.folder, why), tone: "error" },
  };
}
