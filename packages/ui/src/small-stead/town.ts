import {
  CourtyardCapacityError,
  type HabitatState,
  reconcileCourtyardOrder,
} from "@keywork-app/habitat";
import { firstKit, type Kit, kitNamed } from "@keywork-app/habitat/block";
import type { QuietReason, SteadPlace } from "@keywork-app/protocol";
import { type Accessor, createMemo, createSignal, onCleanup } from "solid-js";
import { ledgerSourceOf } from "../panes/creature/ledger-book.ts";
import type { ShellSeams } from "../panes/registry.ts";
import type { BlockWorldProps } from "../panes/stead/block/block-world.tsx";
import { createPartnerships, handoffSeamsOf } from "../panes/stead/block/handoffs.ts";
import { createSteadStanding, honourSeamsOf } from "../panes/stead/block/honours.ts";
import { followTheMill } from "../panes/stead/block/mills.ts";
import {
  createProjectSites,
  type ProjectSites,
  placeSeamsOf,
} from "../panes/stead/block/places.ts";
import { createTemperaments, temperamentSeamsOf } from "../panes/stead/block/temperaments.ts";
import { createModelWaits, waitSeamsOf } from "../panes/stead/block/waits.ts";
import { createHabitatWorld, houseOffsetMinutes } from "../panes/stead/habitat.ts";
import { lightAt, placesInOrder, type SteadSpec } from "../panes/stead/index.tsx";
import { followProjectQuestions } from "../panes/stead/project-questions.ts";
import { modelsReadingOf } from "../shell/models.ts";
import { failedSessionsAmong, heldChoresAmong, pendingAsksAmong } from "../shell/needs-you.ts";
import { decidedAmong } from "../shell/overturn.ts";

// The town the small stead draws: the stead pane's own town, built again from the same shell, so
// it holds the same creatures, buildings, lots and light. The order of the court and of the lots
// and the kit are read from the stead pane he keeps, and never written from here.
export type PanelTownProps = Pick<
  BlockWorldProps,
  | "world"
  | "kit"
  | "light"
  | "order"
  | "projects"
  | "partnerships"
  | "standing"
  | "temperaments"
  | "waiting"
  | "quiet"
>;

export interface PanelTown {
  readonly props: Accessor<PanelTownProps>;
  readonly world: Accessor<HabitatState>;
  readonly sites: Accessor<ProjectSites>;
  readonly places: Accessor<readonly SteadPlace[]>;
  nameOf(creature: string | null): string;
}

export interface PanelTownSeams {
  readonly shell: ShellSeams;
  readonly spec: Accessor<SteadSpec | undefined>;
  readonly quiet: Accessor<QuietReason | undefined>;
}

export function createPanelTown(seams: PanelTownSeams): PanelTown {
  const { shell } = seams;
  const waitingHere = () =>
    shell.needsYou?.queue.items().filter((item) => item.workspace === shell.workspace) ?? [];
  const houseOffset = houseOffsetMinutes();
  const habitat = createHabitatWorld({
    rows: () => shell.store.state.summaries,
    bots: () => shell.store.surfaces.state.bots,
    currentSession: () => shell.currentSession(),
    asks: () => pendingAsksAmong(waitingHere()),
    chores: () => heldChoresAmong(waitingHere()),
    decided: () => decidedAmong(waitingHere()),
    failed: () => failedSessionsAmong(waitingHere()),
    routines: (creature) => shell.client.routines(creature),
    creatures: () => shell.client.creatures(),
    feed: shell.feed,
    now: Date.now,
    offsetMinutes: houseOffset,
  });
  followProjectQuestions(habitat, ledgerSourceOf(shell));
  const world = habitat.state;
  const sites = createProjectSites(placeSeamsOf(shell), {
    stored: () => seams.spec()?.lotOrder,
    keep: () => undefined,
  });
  const partnerships = createPartnerships(handoffSeamsOf(shell));
  const standing = createSteadStanding(
    { ...honourSeamsOf(shell), covered: () => false },
    (slug) => world().creatures[slug]?.name ?? slug,
  );
  const temperaments = createTemperaments(temperamentSeamsOf(shell));
  const waiting = createModelWaits(waitSeamsOf(shell));
  followTheMill(habitat, modelsReadingOf(shell), waiting);
  const kit = createMemo((): Kit => kitNamed(seams.spec()?.kit ?? "") ?? firstKit);
  const minute = everyMinute();
  const order = createMemo(() => courtOrder(world(), seams.spec()?.courtOrder ?? []));
  const props = createMemo(
    (): PanelTownProps => ({
      world: world(),
      kit: kit(),
      light: lightAt(seams.spec()?.light, minute(), houseOffset),
      order: order(),
      projects: sites(),
      partnerships: partnerships(),
      standing,
      temperaments: temperaments(),
      waiting: waiting(),
      quiet: seams.quiet(),
    }),
  );
  return {
    props,
    world,
    sites,
    places: createMemo(() => placesInOrder(world(), order(), sites())),
    nameOf: (creature) =>
      creature === null ? "the stead" : (world().creatures[creature]?.name ?? creature),
  };
}

function everyMinute(): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  return now;
}

function courtOrder(world: HabitatState, kept: readonly string[]): readonly string[] {
  try {
    return reconcileCourtyardOrder(world, kept);
  } catch (error) {
    if (error instanceof CourtyardCapacityError) return kept;
    throw error;
  }
}
