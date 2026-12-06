import type { ConsoleClient, ServerFeed } from "@keywork-app/client";
import type { Stance, StancePort, SteadStands } from "../host/port.ts";
import { onReconnected } from "../shell/surfaces-store.ts";

// The engine keeps whether the stead is in front in memory only, so it is told on attach, on
// every change, and again whenever the stream comes back, which is also how a restart shows.
export function tellTheEngineWhereTheSteadStands(
  stance: StancePort | undefined,
  client: Pick<ConsoleClient, "reportFront">,
  feed: Pick<ServerFeed, "onNotice">,
): () => void {
  if (stance === undefined) return () => undefined;
  let stands: SteadStands | undefined;
  let heard = false;
  const tell = (): void => {
    if (stands === undefined) return;
    const front = stands === "in-front";
    void Promise.resolve()
      .then(() => client.reportFront(front))
      .catch(() => undefined);
  };
  const take = (next: Stance): void => {
    const moved = next.stands !== stands;
    stands = next.stands;
    if (moved) tell();
  };
  const stops = [
    stance.onChange((next) => {
      heard = true;
      take(next);
    }),
    onReconnected(feed, tell),
  ];
  void stance.read().then(
    (read) => {
      if (!heard) take(read);
    },
    () => undefined,
  );
  return () => {
    for (const stop of stops) stop();
  };
}
