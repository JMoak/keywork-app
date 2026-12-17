import type { FeedItem } from "@keywork-app/protocol";
import {
  type Appearance,
  type BlockWorld,
  blockScene,
  drawList,
  eighthTurn,
  type FacedStand,
  type Kit,
  kits,
  type Land,
  landsOf,
  mapScene,
  noLands,
  raisedEye,
  restCamera,
  type Stance,
  type Standing,
  tickMs,
  townExtent,
  viewOf,
} from "../../habitat/src/block/index.ts";
import {
  type CreatureReading,
  coldStart,
  createCreature,
  quietContext,
  type Semantic,
  step,
} from "../../habitat/src/index.ts";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { newestFirst } from "../../ui/src/feed/order.ts";
import { censusSchema } from "../../ui/src/panes/parcels/wire.ts";
import { createTroupe } from "../../ui/src/panes/stead/block/troupe.ts";
import { framedIn } from "../../ui/src/panes/stead/framing.ts";
import { packPicture } from "./picture.ts";
import type { Snapshot } from "./source.ts";
import type { Contact } from "./town.ts";

export function townStage(people: readonly Contact[], snapshot: Snapshot) {
  const frame = townFrames(people, snapshot);
  return async (request: readonly number[]) => paintTown(await frame(request));
}

export type TownFrame = Awaited<ReturnType<ReturnType<typeof townFrames>>>;

export function paintTown(frame: TownFrame) {
  const { town, camera, rest, kit, appearance, tick, mode, stage, standing } = frame;
  const { width, height, room, skyWidth, skyHeight } = stage;
  const side = Math.round(rest.angle / (Math.PI / 4));
  const lens = { corners: side % 2 !== 0, tight: Math.floor(side / 2) };
  const extent = townExtent(town, rest.eye, lens);
  const nativeGrid = mode === 0 && extent.width <= width && extent.height <= room;
  const fit = framedIn({ x: 0, y: 0, width, height: room })({
    width: skyWidth,
    height: skyHeight,
    dpr: 1,
    extent,
  });
  const view = nativeGrid
    ? viewOf(town, skyWidth, skyHeight, rest.eye, { ...lens, scale: fit.scale, offset: fit.offset })
    : viewOf(town, width, height, camera.eye, { corners: true, scale: 1 });
  const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, { standing });
  return packPicture(list, kit, appearance, tick, mode, stage, nativeGrid);
}

export function townFrames(people: readonly Contact[], snapshot: Snapshot, now = Date.now()) {
  const sample = people.some((p) => p.example);
  const creatures = people.map((person, i) => ({
    slug: `r${i}`,
    name: person.name,
    skin: creatureIds[person.skin] ?? "cairn",
    seed: person.seed ?? i,
  }));
  const state = coldStart({ at: new Date(now).toISOString(), sessions: [], creatures });
  const items = newestFirst(snapshot.items.slice(0, 500));
  const readings: Record<string, CreatureReading> = {};
  const delivered: Record<string, number> = {};
  for (const [i, p] of people.entries()) {
    const key = `r${i}`;
    const work = items.filter((item) => item.creature === (sample ? p.name : p.slug));
    const count = work.filter((item) => item.state === "delivered").length;
    delivered[key] = sample ? ([3, 3, 1][i] ?? count) : count;
    const pose = activity(work[0]?.state);
    readings[key] = {
      state: pose,
      carrier: undefined,
      lamps: pose === "working" ? 1 : 0,
      lanterns: sample && i < 2 ? 1 : 0,
      crates: Math.min(3, count),
      notes: 0,
      asks: pose === "porch" ? 1 : 0,
    };
  }
  const mills = sample
    ? {
        mill: {
          id: "mill",
          parcel: "house",
          name: "Town mill",
          loaded: ["sample"],
          busy: true,
          builtAt: new Date(now).toISOString(),
        },
      }
    : state.mills;
  const landmarks = sample
    ? (["tree", "weathervane", "well"] as const).map((kind) => ({
        kind,
        creature: undefined,
        at: state.creatures.r0?.workshop.raisedAt ?? new Date(now).toISOString(),
        evidence: "Offline sample",
      }))
    : state.landmarks;
  const world = { ...state, landmarks, mills, storehouse: { ...state.storehouse, delivered } };
  const order = creatures.map((c) => c.slug);
  const troupe = createTroupe();
  const residents = order.map((slug) =>
    createCreature(slug, now, { place: "bench", offsetMinutes: world.house.offsetMinutes }),
  );
  const stances: Record<string, Stance> = {};
  let lastStep: number | undefined;
  let origin: number | undefined;
  function liveAt(elapsed: number) {
    origin ??= elapsed;
    const at = now + Math.max(0, elapsed - origin);
    if (lastStep === undefined || at >= lastStep + tickMs) {
      for (const [index, before] of residents.entries()) {
        if (readings[before.slug]?.state !== "idle") continue;
        const next = step(before, world, at, quietContext);
        residents[index] = next;
        const clip = next.body.clip.name;
        const stance = clip === "sit" || clip === "nap" ? clip : "idle";
        if ((stances[next.slug] ?? "idle") !== stance) {
          stances[next.slug] = stance;
          current = undefined;
        }
      }
      lastStep = at;
    }
    return at;
  }
  let current:
    | { kit: Kit; appearance: Appearance; town: BlockWorld; opening?: BlockWorld; map?: BlockWorld }
    | undefined;
  let lands = sample ? sampleLands() : landsOf(undefined, noLands);
  let census: Promise<void> | undefined;
  function readLands() {
    if (!snapshot.census || census) return;
    census = snapshot
      .census()
      .then((answer) => {
        const parsed = censusSchema.safeParse(answer);
        if (!parsed.success) return;
        lands = landsOf({ ...parsed.data, peers: parsed.data.peers.slice(0, 32) }, noLands);
        if (current) delete current.map;
      })
      .catch(() => {});
  }
  function scene(kit: Kit, appearance: Appearance, map: boolean, opening: boolean) {
    if (!current || current.kit !== kit || current.appearance !== appearance) {
      const built = blockScene(world, {
        kit,
        appearance,
        now: lastStep ?? now,
        order,
        stances,
        readings,
        ...(sample
          ? {
              temperaments: { r0: "calm", r1: "eager", r2: "playful" },
              partnerships: [
                { between: ["r0", "r1"], grade: 3 },
                { between: ["r1", "r2"], grade: 2 },
              ],
              decorations: {
                r0: { banner: 2, garland: true, star: true },
                r1: { banner: 1, garland: true, star: false },
              },
              tools: { r0: 3, r1: 2, r2: 1 },
              projects: {
                r0: [{ id: "garden", floors: 2, lit: true, conversations: 6 }],
                r1: [{ id: "brief", floors: 1, lit: true, spot: 1, conversations: 4 }],
                r2: [{ id: "tickets", floors: 1, lit: true, spot: 1 }],
              },
            }
          : {}),
      });
      const town = built.world;
      current = sample
        ? { kit, appearance, town: sampleStaging(town, false), opening: sampleStaging(town, true) }
        : { kit, appearance, town };
    }
    if (!map) return opening && current.opening ? current.opening : current.town;
    current.map ??= mapScene({ kit, appearance, town: current.town, lands }).world;
    return current.map;
  }
  return async (request: readonly number[]) => {
    const [width = 0, height = 0, turn = 0, lift = 0, mode = 0, style = 0, light = 0, elapsed = 0] =
      request;
    const [
      room = height,
      skyWidth = width,
      skyHeight = height,
      facing = turn,
      eye = lift,
      motion = 1,
      greeted = 0,
      steps = 0,
    ] = request.slice(8);
    const kit = kits[style];
    if (
      !kit ||
      (request.length !== 8 && request.length !== 16) ||
      greeted > people.length ||
      steps > 4 ||
      room < 1 ||
      room > height ||
      skyWidth < width ||
      skyWidth > 8192 ||
      skyHeight < height ||
      skyHeight > 8192 ||
      facing > 4000 ||
      eye > 1000 ||
      motion > 1 ||
      !request.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      width < 1 ||
      height < 1 ||
      width > 4096 ||
      height > 4096 ||
      width * height > 3000000 ||
      turn > 4000 ||
      lift > 1000 ||
      mode > 2 ||
      light > 1 ||
      elapsed > 4294967295
    )
      throw new Error("Invalid town camera");
    const appearance: Appearance = light === 1 ? "day" : "night";
    if (mode === 1) {
      readLands();
      await census;
    }
    const animate = motion === 1 && mode === 0;
    const at = animate ? liveAt(elapsed) : now;
    const model = scene(kit, appearance, mode !== 0, facing === 500 && eye === 1000);
    const camera = restCamera(turn / 1000, (raisedEye * lift) / 1000);
    const rest = restCamera(facing / 1000, (raisedEye * eye) / 1000);
    const town = mode === 0 ? troupe.town(model, at, !animate) : model;
    const tick = Math.floor(elapsed / tickMs);
    const standing = mode === 0 ? troupe.standing(town, rest, at, !animate) : undefined;
    const resident = order[greeted - 1];
    const glance =
      animate &&
      resident &&
      steps &&
      readings[resident]?.state === "idle" &&
      stances[resident] !== "nap" &&
      turn === facing &&
      lift === eye &&
      standing
        ? lookUp(standing, resident, rest.angle, steps)
        : standing;
    return {
      town,
      camera,
      rest,
      kit,
      appearance,
      tick,
      mode,
      stage: { width, height, room, skyWidth, skyHeight },
      standing: glance,
    };
  };
}

function activity(state: FeedItem["state"] | undefined): Semantic {
  switch (state) {
    case "working":
      return "working";
    case "needs-you":
      return "porch";
    case "stopped":
      return "blocked";
    default:
      return "idle";
  }
}

function lookUp(
  standing: ReadonlyMap<string, FacedStand>,
  resident: string,
  angle: number,
  steps: number,
): Standing {
  const spot = standing.get(resident);
  if (!spot || spot.stride !== undefined || spot.heading === undefined) return standing;
  const delta = Math.atan2(Math.sin(angle - spot.heading), Math.cos(angle - spot.heading));
  const heading = spot.heading + Math.sign(delta) * Math.min(Math.abs(delta), steps * eighthTurn);
  return new Map(standing).set(resident, { ...spot, heading });
}

function sampleStaging(town: BlockWorld, opening: boolean): BlockWorld {
  // On the opening diagonal the council eave hides Pip's ear, and the
  // streetlight crosses the porch. Let Pip greet us from the end of the path.
  // Moss stands a little closer to the door to leave room for the tail.
  const cast = town.cast.map((member) => {
    if (member.stands !== member.home) return member;
    const porch = member.stands;
    if (member.slug === "r0") {
      // At street level the well crosses this spot. The troupe walks Pip
      // back to the workshop when the target camera changes.
      if (!opening) return { ...member, stands: { ...porch, beside: 34 } };
      const ground = { ...porch.ground, z1: porch.ground.z1 + 7 };
      return { ...member, stands: { ...porch, ground, beside: 54 } };
    }
    if (member.slug === "r1") return { ...member, stands: { ...porch, beside: 11 } };
    return member;
  });
  return { ...town, cast };
}

function sampleLands(): Land[] {
  const peer = (id: string, machine: string, online: boolean) => ({
    stableId: id,
    machine,
    online,
    path: { kind: online ? "direct" : "offline" },
    node: online ? { version: "sample" } : null,
  });
  return landsOf(
    { peers: [peer("a", "Studio", true), peer("b", "Loft", false), peer("c", "Library", true)] },
    noLands,
  );
}
