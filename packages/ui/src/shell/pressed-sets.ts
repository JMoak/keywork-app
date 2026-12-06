import type { ArrangementRelation, ArrangementShape, Mood, Seat } from "@keywork-app/protocol";
import type { PaneId, Verdict } from "../layout/index.ts";
import type { PaneSpec } from "../panes/index.ts";
import { dealsToTry } from "../surfaces/feel/arrangements.ts";
import type {
  Arranged,
  Instruction,
  Pressed,
  Sending,
} from "../surfaces/outside/panes-outside.tsx";
import {
  seatOnTheLattice,
  shareOnTheStage,
  stageBeside,
  stageHolding,
} from "../surfaces/outside/stage.ts";
import type { ScreenRect } from "../surfaces/port.ts";
import type { OutsidePanes } from "./outside-panes.ts";
import { takesTheKeyboard } from "./place-panes.ts";
import type { Tiler } from "./tiler.ts";

export type { Pressed };

// Several things set out as one act from what the keeper pressed, seated and moved as a
// creature's own set is: the arrangement asked for, the creature's mood and its session, coming
// out of the thing pressed and above every other window. `lead` counts into `things`, and so do
// `seats`, which hold only when every thing going outside has one.
export interface SetPressed<Spec = PaneSpec> {
  readonly things: readonly Spec[];
  readonly from: Pressed;
  readonly mood?: Mood | undefined;
  readonly shape?: ArrangementShape | undefined;
  readonly relation?: ArrangementRelation | undefined;
  readonly lead?: number | undefined;
  readonly seats?: readonly (Seat | undefined)[] | undefined;
  readonly session?: string | undefined;
  readonly creature?: string | undefined;
}

// The same things leaving as one act into what was pressed. Their panes close and nothing is
// settled with the engine: what was a creature's waits beside its conversation again.
export interface SetTakenIn<Spec = PaneSpec> {
  readonly things: readonly Spec[];
  readonly into: Pressed;
  readonly mood?: Mood | undefined;
}

export interface SetOutAs {
  readonly panes: readonly PaneId[];
  readonly inside: readonly PaneId[];
  readonly arranged: Arranged | "desktop-refused" | undefined;
}

// Where each thing stood when it was taken in, on the lattice of the stage that held it, so the
// set can come out again to the same seats. Counts into `things`.
export interface SetTakenAs {
  readonly seats: readonly (Seat | undefined)[];
}

export interface SetBroughtForward<Spec = PaneSpec> {
  readonly things: readonly Spec[];
}

export interface PressedSetsSeams {
  readonly tiler: Tiler;
  readonly outside: OutsidePanes;
  openInside(spec: PaneSpec): void;
  keptInside(spec: PaneSpec): boolean;
  act(verdict: Verdict): void;
  backBeside?(pane: PaneId): boolean;
}

export interface PressedSets {
  setOut(set: SetPressed): Promise<SetOutAs>;
  takeIn(set: SetTakenIn): Promise<SetTakenAs>;
  bringForward(set: SetBroughtForward): boolean;
}

export function createPressedSets(seams: PressedSetsSeams): PressedSets {
  const { tiler, outside } = seams;

  const standingAs = (spec: PaneSpec): PaneId | undefined =>
    tiler.findPane((held) => JSON.stringify(held) === JSON.stringify(spec));

  const sendingFor = (set: SetPressed, spec: PaneSpec): Sending => ({
    origin: "keeper",
    focus: takesTheKeyboard(spec),
    follows: true,
    by: "creature",
    company: set.session,
    creature: set.creature,
    mood: set.mood,
    arranging: true,
    pressed: set.from,
    onTop: true,
  });

  const paneFor = (set: SetPressed, spec: PaneSpec): PaneId | undefined => {
    const standing = standingAs(spec);
    if (standing === undefined) void outside.standOutside(spec, sendingFor(set, spec));
    else if (!tiler.isOutside(standing)) outside.stepOutside(standing, sendingFor(set, spec));
    return standingAs(spec);
  };

  const setOutInside = (set: SetPressed): SetOutAs => {
    for (const spec of set.things) seams.openInside(spec);
    return {
      panes: [],
      inside: set.things.flatMap((spec) => standingAs(spec) ?? []),
      arranged: undefined,
    };
  };

  const instructionFor = (
    set: SetPressed,
    out: readonly { readonly spec: PaneSpec; readonly pane: PaneId }[],
    led: boolean,
  ): Instruction => {
    const seated = out.flatMap(({ spec, pane }) => {
      const seat = set.seats?.[set.things.indexOf(spec)];
      return seat === undefined ? [] : [{ key: pane, share: shareOnTheStage(seat) }];
    });
    if (out.length > 0 && seated.length === out.length) return { kind: "written", seats: seated };
    const { shape, relation } = set;
    return { kind: "dealt", deals: (count) => dealsToTry({ shape, relation, led }, count) };
  };

  const setOut = async (set: SetPressed): Promise<SetOutAs> => {
    if (!outside.reachesOutside) return setOutInside(set);
    const inside = set.things.filter((spec) => seams.keptInside(spec));
    for (const spec of inside) seams.openInside(spec);
    const out = set.things.flatMap((spec) => {
      if (seams.keptInside(spec)) return [];
      const pane = paneFor(set, spec);
      return pane === undefined ? [] : [{ spec, pane }];
    });
    const leadSpec = set.lead === undefined ? undefined : set.things[set.lead];
    const lead = out.find(({ spec }) => spec === leadSpec)?.pane;
    const arranged = await outside.arrange({
      keys: out.map(({ pane }) => pane),
      instruction: instructionFor(set, out, lead !== undefined),
      lead,
      mood: set.mood,
      relation: set.relation,
      shape: set.shape,
      pressed: set.from,
      onTop: true,
    });
    return {
      panes: out.map(({ pane }) => pane),
      inside: inside.flatMap((spec) => standingAs(spec) ?? []),
      arranged,
    };
  };

  const seatsOf = async (panes: readonly (PaneId | undefined)[]): Promise<SetTakenAs> => {
    const standings = outside.standings();
    const bounds = panes.map((pane) =>
      pane === undefined || !tiler.isOutside(pane) ? undefined : standings.get(pane)?.bounds,
    );
    const stood = bounds.filter((rect): rect is ScreenRect => rect !== undefined);
    const desk = stood.length === 0 ? undefined : await outside.desk();
    if (desk === undefined) return { seats: bounds.map(() => undefined) };
    const { room } = stageBeside(desk) ?? stageHolding(desk, stood);
    return {
      seats: bounds.map((rect) => (rect === undefined ? undefined : seatOnTheLattice(room, rect))),
    };
  };

  const takeIn = async (set: SetTakenIn): Promise<SetTakenAs> => {
    const standing = set.things.map((spec) => standingAs(spec));
    const taken = await seatsOf(standing);
    const panes = standing.flatMap((pane) => pane ?? []);
    const out = panes.filter((pane) => tiler.isOutside(pane));
    await outside.takeIn(out, set.into, set.mood);
    for (const pane of panes) {
      if (tiler.spec(pane) === undefined || seams.backBeside?.(pane) === true) continue;
      seams.act(tiler.close(pane));
    }
    return taken;
  };

  const bringForward = (set: SetBroughtForward): boolean => {
    const out = set.things
      .flatMap((spec) => standingAs(spec) ?? [])
      .filter((pane) => tiler.isOutside(pane));
    if (out.length > 0) outside.lift(out);
    return out.length > 0;
  };

  return { setOut, takeIn, bringForward };
}
