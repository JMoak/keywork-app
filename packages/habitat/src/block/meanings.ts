import { minute } from "../clock/clock.ts";
import type { CreatureReading } from "../creature/semantic.ts";
import type { Creature, HabitatState, Mill, Slug } from "../world/types.ts";
import type { DrawList, Quad } from "./draw-list.ts";
import type { Doing } from "./figures.ts";
import {
  type BellState,
  jarsPerStall,
  type StallName,
  type StallSpec,
  type StallStanding,
  stallNames,
} from "./kit.ts";
import { reserved } from "./layout.ts";
import type { Land } from "./map/lands.ts";
import { type Cell, cellKey, type Item } from "./model.ts";
import type { BlockSceneInput, Resident } from "./scene.ts";
import type { Mark } from "./texture.ts";

export type Detail =
  | "window"
  | "lamp"
  | "flag"
  | "gate"
  | "ivy"
  | "smoke"
  | "star"
  | "garland"
  | "banner"
  | "ribbon"
  | "porch"
  | "road"
  | "roots"
  | "pool"
  | "streetLamp"
  | "queued"
  | "loft"
  | "vane"
  | "sign"
  | "litSign"
  | StallName;

export interface Caption {
  readonly line: string;
  readonly areas?: readonly (Omit<Mark, "detail"> & { line: string })[];
}

type Words = { line: string } & Partial<
  Record<Detail | "bell" | "note" | "door" | "bench" | "shelf" | "board", string>
>;

interface ResidentWords {
  readonly figure: string;
  readonly workshop: Words;
  readonly crates: string;
  readonly sign: string;
  readonly litSign: string;
  readonly projects: ReadonlyMap<string, Words>;
}

export interface TownWords {
  readonly residents: ReadonlyMap<Slug, ResidentWords>;
  readonly plots: ReadonlyMap<string, ResidentWords>;
  readonly house: Words;
  readonly storehouse: string;
  readonly mill: string;
  readonly market: Words;
  readonly lamp: string;
}

export function townWords(
  state: HabitatState,
  input: BlockSceneInput,
  residents: readonly Resident[],
  readings: Readonly<Record<Slug, CreatureReading>>,
  doing: (creature: Creature) => Doing,
  bell: BellState,
  shelves: number,
  mill: Mill | undefined,
  night: boolean,
): TownWords {
  const people = new Map<Slug, ResidentWords>();
  const plots = new Map<string, ResidentWords>();
  for (const { slug, cell } of residents) {
    const creature = state.creatures[slug];
    if (!creature) continue;
    const words = residentWords(state, input, creature, readings[slug], doing(creature));
    people.set(slug, words);
    plots.set(cellKey(cell), words);
  }
  const ringing =
    bell === "ringing"
      ? "someone needs you"
      : bell === "wrapped"
        ? "quiet hours"
        : "no one needs you right now";
  return {
    residents: people,
    plots,
    house: {
      line: "the house · the porch is where creatures ask for you",
      vane: "roof ornament · the first chore that ran while you were away",
      loft: "lit window · someone is working now",
      bell: `porch bell · ${ringing}`,
      note: "porch note · what waited while you were away",
      porch: night
        ? "porch light · lights the way to the house at night"
        : "porch light · comes on at night",
      window: "lit window · someone is working now",
    },
    storehouse: `storehouse · ${count(shelves, "delivery", "deliveries")} kept`,
    mill: `mill · ${mill?.busy ? "running a model" : mill?.loaded.length ? "a model is loaded" : "no model loaded"}`,
    market: marketWords(input.market?.stalls ?? []),
    lamp: night ? "street lamp · lights a junction at night" : "street lamp · marks a junction",
  };
}

export function captionQuads(
  quads: Quad[],
  town: TownWords | undefined,
  cell: Cell,
  item?: Item,
): void {
  if (!town) return;
  const words = wordsAt(town, cell, item);
  if (!words) return;
  for (const quad of quads) {
    const face = quad.hit?.meaning;
    const line =
      (quad.detail && words[quad.detail]) ??
      (face === "door" ||
      face === "bench" ||
      face === "shelf" ||
      face === "board" ||
      face === "bell" ||
      face === "note"
        ? words[face]
        : undefined) ??
      words.line;
    const marks = "texture" in quad.paint ? quad.paint.texture.marks : undefined;
    const areas = marks?.flatMap(({ detail, ...rect }) => {
      const part = words[detail];
      return part ? [{ ...rect, line: part }] : [];
    });
    quad.caption = areas?.length ? { line, areas } : { line };
  }
}

export function workMarkLine(state: string, edge?: string, person?: string): string | undefined {
  const parts = workMarkMeaning(state);
  if (!parts) return;
  const [glyph, action] = parts;
  const meaning = `${person ?? glyph} · ${action}`;
  if (edge === "left" || edge === "right") return `${meaning} · off the ${edge} edge`;
  if (edge === "top") return `${meaning} · above the picture`;
  return meaning;
}

function workMarkMeaning(state: string): [string, string] | undefined {
  switch (state) {
    case "needs-you":
      return ["exclamation mark", "needs you"];
    case "delivered":
      return ["check mark", "finished work is waiting for you"];
    case "working":
      return ["three dots", "working now"];
    case "replied":
      return ["speech bubble", "a reply is waiting for you"];
    case "stopped":
      return ["dash", "work stopped"];
    case "earned":
      return ["star", "an honour earned"];
    default:
      return undefined;
  }
}

export function townLines(list: DrawList): string[] {
  const lines = new Set<string>();
  for (const { caption } of list.quads) {
    if (!caption) continue;
    lines.add(caption.line);
    for (const area of caption.areas ?? []) lines.add(area.line);
  }
  return [...lines];
}

export function islandLine(land: Land, bridge: boolean): string {
  const name = plain(land.name) || (land.kind === "home" ? "this machine" : "another machine");
  if (bridge) {
    const link = land.lane.kind;
    const route =
      !land.online || link === "offline"
        ? "offline"
        : link === "direct"
          ? "direct connection"
          : link === "relayed"
            ? "relayed connection"
            : "route unknown";
    return `bridge to ${name} · ${route}`;
  }
  const status =
    land.kind === "home"
      ? "home"
      : !land.online
        ? "offline"
        : land.answers
          ? "online · Stead answers"
          : "online";
  return `${name} · ${status}${land.lends ? " · the mill lends models" : ""}`;
}

export function lightLine(plan: string, to: string): string {
  return `the market · light from ${plain(plan)} for ${plain(to)}`;
}

function marketWords(stalls: readonly StallSpec[]): Words {
  const words: Words = { line: "the market · the plans your creatures work on" };
  stalls.slice(0, stallNames.length).forEach((stall, index) => {
    const name = stallNames[index];
    if (name !== undefined) words[name] = plain(stall.line, maxLineLetters) || stallLine(stall);
  });
  return words;
}

function stallLine({ name, jars, standing }: StallSpec): string {
  const left: Record<StallStanding, string> = {
    open: `about ${Math.round((jars / jarsPerStall) * 100)}% left`,
    out: "nothing left until it starts again",
    closed: "no reading",
  };
  return `${plain(name) || "a plan"} · ${left[standing]}`;
}

export function carrierLine(from: string, to: string): string {
  return `carrier · ${plain(from)} handed work to ${plain(to)}`;
}

function wordsAt(town: TownWords, cell: Cell, item?: Item): Words | undefined {
  const green = "the green · keeps what the stead has earned";
  const target = item?.target;
  if (target) {
    switch (target.kind) {
      case "house":
        return town.house;
      case "storehouse":
        return { line: town.storehouse };
      case "mill":
        return { line: town.mill };
      case "market":
        return town.market;
      case "monument":
        return { line: "monument · an honour the stead earned on the green" };
      case "council":
        return {
          line: `council · creatures are working together on ${folderName(target.directory)}`,
        };
      case "workshop":
        return town.residents.get(target.creature)?.workshop;
      case "creature":
        return { line: town.residents.get(target.creature)?.figure ?? "a creature" };
      case "shed": {
        const words = town.residents.get(target.creature)?.projects.get(target.project);
        return item.what === "project lantern" && words?.window ? { line: words.window } : words;
      }
    }
  }
  const plot = town.plots.get(cellKey(cell));
  switch (item?.what) {
    case undefined:
      return {
        line: cellKey(cell) === cellKey(reserved.green) ? green : "the island · home to your stead",
        road: "road · wider roads mean more work handed between creatures",
        roots: "roots · grow as the stead gets older",
        streetLamp: town.lamp,
        pool: "light on the road · cast by a nearby lamp or window",
      };
    case "crate":
      return plot && { line: plot.crates };
    case "blade":
      return plot && { line: plot.sign, litSign: plot.litSign };
    case "banner":
      return plot && { line: plot.workshop.banner ?? plot.workshop.line };
    case "awning":
      return plot?.workshop;
    case "road-lamp":
      return { line: town.lamp };
    case "council":
      return { line: "council · where creatures meet about a project" };
    case "well":
      return { line: "water on the green · the first night worked through" };
    case "tree":
      return { line: "tree · planted for the first delivery" };
    default:
      return undefined;
  }
}

function residentWords(
  state: HabitatState,
  input: BlockSceneInput,
  creature: Creature,
  reading: CreatureReading | undefined,
  doing: Doing,
): ResidentWords {
  const { slug } = creature;
  const name = plain(creature.name) || slug;
  const thread = reading?.carrier;
  const title = plain((thread && state.threads[thread.thread]?.title) ?? input.titles?.[slug]);
  const work = title ? `working on “${title}”` : "working";
  const action: Record<Doing, string> = {
    work: reading?.state === "working" ? work : "working",
    nap: input.porch?.quiet ? "asleep · quiet hours" : "asleep · resting",
    sit: reading?.state === "paused" ? "paused" : "resting",
    idle: "idle",
    walk: "back with finished work",
    wait: "back",
    porch: "at the porch · needs you",
    blocked: "blocked",
  };
  const since =
    doing === "work"
      ? thread?.state === "working"
        ? thread.since
        : input.workingSince?.[slug]
      : doing === "nap" || (doing === "sit" && reading?.state !== "paused")
        ? undefined
        : thread?.since;
  const offset = input.clockOffsetMinutes ?? -state.house.offsetMinutes;
  const local = new Date((since ?? Number.NaN) + offset * minute);
  const time =
    since && Number.isFinite(local.getTime()) ? ` since ${local.toISOString().slice(11, 16)}` : "";
  const window = `${name} · lit window · ${reading?.state === "working" ? work : "working now"}`;
  const delivered = count(state.storehouse.delivered[slug] ?? 0, "delivery", "deliveries");
  const projects = new Map<string, Words>();
  for (const site of input.projects?.[slug] ?? []) {
    const folder = folderName(site.id);
    const size = [
      site.conversations === undefined ? "" : count(site.conversations, "conversation"),
      site.trackedFiles === undefined ? "" : count(site.trackedFiles, "tracked file"),
    ]
      .filter(Boolean)
      .join(" · ");
    projects.set(site.id, {
      line: `${name} · ${folder} · ${size || "the building grows with the project"}`,
      window: `${name} · lit window · working on ${folder} now`,
      loft: `${name} · lit window · working on ${folder} now`,
      flag: `${folder} · matching flags share a parent folder`,
    });
  }
  const sign = `${name} · the sign shows whose workshop it is`;
  const litSign = `${name} · lit sign · working now`;
  return {
    sign,
    litSign,
    figure: `${name} · ${action[doing]}${time}`,
    crates: `${name} · crates · finished work you haven’t opened`,
    projects,
    workshop: {
      line: `${name} · workshop · ${delivered}`,
      sign,
      litSign,
      loft: `${name} · loft light · a helper is working too`,
      door: creature.workshop.boardedAt
        ? `${name} · workshop · boarded up`
        : `${name} · workshop door · your conversation`,
      bench: `${name} · workbench · the latest conversation`,
      shelf: `${name} · shelf · ${delivered}`,
      queued: `${name} · workbench · ${count(reading?.notes ?? 0, "message")} queued`,
      board: `${name} · board · ${count(creature.chores.length, "chore")}`,
      lamp: `${name} · door lamp · finished work is waiting for you`,
      smoke: `${name} · smoke · work has been running for a while`,
      flag: `flag · this is ${name}’s workshop`,
      gate: `${name} · lantern · a gate is open to another machine`,
      ivy: `${name} · ivy · grows as the workshop gets older`,
      star: `${name} · star · earned honours`,
      garland: `${name} · garland · earned honours`,
      banner:
        input.decorations?.[slug]?.banner === 2
          ? `${name} · gold banner · earned honours`
          : `${name} · banner · earned honours`,
      ribbon: `${name} · ribbon · worked several days in a row`,
      window,
    },
  };
}

function folderName(path: string): string {
  return plain(path.split(/[\\/]/).filter(Boolean).at(-1)) || "project";
}

const maxLabelLetters = 48;
const maxLineLetters = 120;

function plain(value: string | undefined, most = maxLabelLetters): string {
  const text = value?.replace(/[\s\p{Cc}]+/gu, " ").trim() ?? "";
  if (text.length <= most) return text;
  return `${Array.from(text)
    .slice(0, most - 1)
    .join("")}…`;
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
