import type { SteadPlace } from "@keywork-app/protocol";
import type { FeedActed, FeedItems } from "../feed/index.ts";
import type { Rect } from "../layout/index.ts";
import { pageOnDesk } from "../surfaces/outside/across.ts";
import type { SurfacesPort } from "../surfaces/port.ts";

export type ProjectPlace = Extract<SteadPlace, { kind: "project" }>;

export interface LatestThereSeams {
  readonly feed: () => FeedItems | undefined;
  readonly surfaces: SurfacesPort | undefined;
  onPage(place: SteadPlace): Rect | undefined;
}

// A press on a project's building in the console's town, first as the feed has it: the latest
// work there comes out of the building. Nothing to open there leaves the press to the town.
export function latestThere(
  seams: LatestThereSeams,
): (place: ProjectPlace) => Promise<FeedActed | undefined> {
  return async (place) => {
    const acts = seams.feed()?.acts;
    const onPage = seams.onPage(place);
    if (acts === undefined || onPage === undefined) return undefined;
    const desk = await seams.surfaces?.desk().catch(() => undefined);
    if (desk === undefined) return undefined;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const rect = pageOnDesk(desk.console, viewport, onPage);
    return acts.pressLatest(place.creature, { rect, rises: true, on: window }, place.directory);
  };
}
