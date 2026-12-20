import {
  honourChangeOf,
  honourKey,
  honourRoutes,
  honoursAfter,
  type ServerFeed,
} from "@keywork-app/client";
import type { BlockWorld as Town, TownChange } from "@keywork-app/habitat/block";
import {
  type Honour,
  type HonourChange,
  isServedRefusal,
  type SteadPlace,
} from "@keywork-app/protocol";
import { batch, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { hostFetch } from "../../../host/transport.ts";
import { createFleetingNotice } from "../../overview/rows.tsx";
import type { ShellSeams } from "../../registry.ts";
import { earnedLines, honourTitle, type NameOf } from "./honour-words.ts";
import { whereItHappened } from "./scene-motion.ts";
import { type WorldStanding, worldStandingOf } from "./standing.ts";
import { freshMs } from "./transition.ts";

export { whereItHappened } from "./scene-motion.ts";
export {
  decoratedFrom,
  decorationOf,
  highestTier,
  provenFrom,
  type Standing,
  standingOf,
  type Tier,
  type WorldStanding,
  worldStandingOf,
} from "./standing.ts";

export interface HonourSeams {
  readHonours(): Promise<readonly Honour[] | undefined>;
  readonly feed: Pick<ServerFeed, "subscribe">;
  readonly covered?: (() => boolean) | undefined;
}

export interface Earned {
  readonly honour: Honour;
  readonly heardAt: number;
}

export interface Honours {
  rows(): readonly Honour[];
  earned(): readonly Earned[];
}

export interface SteadStanding {
  world(): WorldStanding;
  ofTheStead(): readonly Honour[];
  places(): readonly SteadPlace[];
  arriving(town: Town, now: number, busy: boolean): TownChange | undefined;
  said(): string | undefined;
  titleOf(honour: Honour): string;
}

export const greenPlace: SteadPlace = { kind: "green" };

export function steadsOwn(honours: readonly Honour[]): Honour[] {
  return honours
    .filter((honour) => honour.holder === null)
    .sort((a, b) => Date.parse(a.earnedAt) - Date.parse(b.earnedAt));
}

export function honourSeamsOf(shell: Pick<ShellSeams, "host" | "workspace" | "feed">): HonourSeams {
  const fetch = hostFetch(shell.host, shell.workspace);
  const { creatureHonours } = honourRoutes((method, path) => fetch(path, { method }));
  return {
    readHonours: async () => {
      const listed = await creatureHonours();
      return isServedRefusal(listed) ? undefined : listed;
    },
    feed: shell.feed,
  };
}

export function createHonours(seams: HonourSeams, now: () => number = Date.now): Honours {
  const [rows, setRows] = createSignal<readonly Honour[]>([]);
  const [earned, setEarned] = createSignal<readonly Earned[]>([]);
  let beforeTheListing: HonourChange[] | undefined = [];
  let disposed = false;

  const covered = (): boolean => seams.covered?.() === true;
  let earnedOutOfSight: readonly Honour[] = [];

  const hear = ({ change, honour }: HonourChange): void => {
    const others = earned().filter(
      (each) => honourKey(each.honour) !== honourKey(honour) && now() - each.heardAt < freshMs,
    );
    earnedOutOfSight = earnedOutOfSight.filter((each) => honourKey(each) !== honourKey(honour));
    if (change === "earned" && untrack(covered)) earnedOutOfSight = [...earnedOutOfSight, honour];
    else setEarned(change === "earned" ? [...others, { honour, heardAt: now() }] : others);
  };
  createEffect(() => {
    if (covered() || earnedOutOfSight.length === 0) return;
    const shown = earnedOutOfSight.map((honour) => ({ honour, heardAt: now() }));
    earnedOutOfSight = [];
    setEarned((held) => [...held, ...shown]);
  });
  const follow = (change: HonourChange, live: boolean): void => {
    if (live) hear(change);
    if (beforeTheListing === undefined) setRows((held) => honoursAfter(held, change));
    else beforeTheListing.push(change);
  };
  const seat = (listed: readonly Honour[] | undefined): void => {
    const early = beforeTheListing ?? [];
    beforeTheListing = undefined;
    if (!disposed) setRows(early.reduce(honoursAfter, [...(listed ?? [])]));
  };

  onCleanup(
    seams.feed.subscribe((envelopes) => {
      batch(() => {
        for (const envelope of envelopes) {
          const change = honourChangeOf(envelope);
          if (change !== undefined) follow(change, envelope.payload.replay !== true);
        }
      });
    }),
  );
  void Promise.resolve()
    .then(() => seams.readHonours())
    .then(seat, () => seat(undefined));
  onCleanup(() => {
    disposed = true;
  });
  return { rows, earned };
}

export function createSteadStanding(
  seams: HonourSeams,
  nameOf: NameOf,
  now: () => number = Date.now,
): SteadStanding {
  const honours = createHonours(seams, now);
  const world = createMemo(() => worldStandingOf(honours.rows()));
  const ofTheStead = createMemo(() => steadsOwn(honours.rows()));
  const notice = createFleetingNotice();
  const rung = new Set<string>();
  const told = new Set<string>();

  createEffect(() => {
    const untold = honours.earned().filter((each) => !told.has(keyOf(each)));
    for (const each of untold) told.add(keyOf(each));
    if (untold.length === 0) return;
    const earned = untold.map((each) => each.honour);
    notice.say(earnedLines(earned, nameOf));
  });

  return {
    world,
    ofTheStead,
    places: () => (world().monument > 0 ? [greenPlace] : []),
    said: notice.text,
    titleOf: (honour) => honourTitle(honour, nameOf),
    arriving: (town, at, busy) => {
      if (busy) return undefined;
      for (const each of honours.earned()) {
        if (rung.has(keyOf(each)) || at - each.heardAt >= freshMs) continue;
        const where = whereItHappened(town, each.honour.holder);
        if (where === undefined) continue;
        rung.add(keyOf(each));
        return { kind: "honour", holder: each.honour.holder ?? undefined, at: where };
      }
      return undefined;
    },
  };
}

function keyOf(earned: Earned): string {
  return `${honourKey(earned.honour)}@${earned.heardAt}`;
}
