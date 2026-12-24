import { stepWords, toolClip } from "@keywork-app/habitat";
import {
  type ArtOffset,
  aspectSeen,
  type BlockWorld,
  type CastMember,
  critterOf,
  eighthTurn,
  type FacedStand,
  facesAway,
  facesRight,
  headingAtRest,
  tickMs,
} from "@keywork-app/habitat/block";
import { sheetClips } from "@keywork-app/habitat/skins";
import { figureMoveAt, heardAt } from "../../../small-stead/figure-moves.ts";
import { eighthMs } from "./troupe.ts";

// What each creature in the town does from moment to moment between the facts that move it:
// resting, listening while the keeper writes, nodding when he sends or answers, the drawn clip of
// the tool at hand, ringing and waiting at the porch, greeting as its reply lands. Every rule is a
// pure function of the time and these inputs, so a window can ask when the next change is due and
// sleep until then.

type Pose = NonNullable<CastMember["cue"]>["pose"];

export interface LifeInputs {
  /** The heading that faces the keeper (the rest camera's angle). */
  readonly toward: number;
  readonly eye: { readonly c: number; readonly s: number };
  /** Each resident's seed from its own id (`seedOf`): where its loops start, so none run in step. */
  readonly seeds: ReadonlyMap<string, number>;
  /** The open conversation's creature while the composer holds a draft; `until` once it is empty. */
  readonly listening?:
    | { readonly slug: string; readonly since: number; readonly until?: number | undefined }
    | undefined;
  /** Sends and answers: each nods its creature once. */
  readonly heard?: readonly { readonly slug: string; readonly at: number }[];
  /** The tool each working creature has at hand, and since when. */
  readonly tools?: ReadonlyMap<string, { readonly name: string; readonly since: number }>;
  /** When each creature's reply landed: it turns to the keeper and greets once. */
  readonly replies?: ReadonlyMap<string, number>;
  readonly reduced: boolean;
}

export interface LifeFrame {
  readonly world: BlockWorld;
  readonly standing: ReadonlyMap<string, FacedStand>;
  readonly offsets: ReadonlyMap<string, ArtOffset>;
  /** When anything here next changes; undefined when nothing will without a new fact. */
  readonly next: number | undefined;
}

/** The rest clip's ticks that show its four drawn frames: open eyes, blink, stretch, look round. */
export const idleTicks = [0, 8, 16, 24] as const;
export const restWindowMs = 4_800;
export const blinkMs = 250;
export const stretchMs = 500;
export const lookMs = 750;
/** A creature that rests with its back to the keeper looks round by turning for this long. */
export const turnLookMs = 1_500;
/** A sent message keeps its creature listening this long before it gets to work. */
export const heardHoldMs = 1_500;
/** The asker rings this long on arriving at the porch, then waits. */
export const ringMs = 1_500;
/** A reply's greeting: it turns to the keeper, waves this long after the reply lands, then holds. */
export const greetAfterMs = 700;
export const greetMs = 500;
export const greetHoldMs = 1_500;
/** The hammer's beat: three blows of a raise and a strike, then a rest on the work clip's frame 0. */
export const hammerCycleMs = 3_250;
/** The porch's breath, which an asker's own offset delays by up to one cycle. */
export const breatheCycleMs = 1_200;
const blowMs = 750;
const raisedMs = 375;
const dipMs = 125;
const blows = 3;

const slots = 3;
const slotMs = restWindowMs / slots;
// Short enough that a beat, its start moved on to the next tick, ends before the next slot begins.
const jitterMs = 700;

type RestKind = "blink" | "stretch" | "look";

export interface RestBeat {
  readonly from: number;
  readonly until: number;
  readonly kind: RestKind;
  /** Which way a creature facing away turns to look: one eighth either way. */
  readonly turn: -1 | 1;
}

/** A creature's seed from its own id (its key): FNV-1a, so alike creatures still differ. */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * How far into a loop `cycleMs` long a creature's own clock starts, in whole art ticks, seeded from
 * its id: two creatures taking up the same tool in the same instant strike out of step.
 */
export function loopOffset(seed: number, cycleMs: number): number {
  return Math.floor(unit(seed, 0, 9) * Math.max(1, Math.floor(cycleMs / tickMs))) * tickMs;
}

/** How long the tool's clip takes before it repeats. */
export function toolCycleMs(tool: string, slow: boolean): number {
  const pose = toolClip(tool);
  if (pose === "hammer") return hammerCycleMs;
  return clipSequence(pose).length * (slow ? 1.5 * tickMs : tickMs);
}

/**
 * The k-th beat of a creature's rest: one in each window of 4.8 s, in its own third of the window
 * (by order) so neighbours never blink together, at a seeded moment within it. Mostly blinks; now
 * and then a stretch or a look round.
 */
export function restBeat(seed: number, order: number, k: number): RestBeat {
  // Each beat starts on an art tick, so a resting town draws its beats with the frames its mill and
  // pennants already need.
  const raw = k * restWindowMs + (order % slots) * slotMs + Math.floor(unit(seed, k, 1) * jitterMs);
  const at = Math.ceil(raw / tickMs) * tickMs;
  const pick = unit(seed, k, 2);
  const kind: RestKind = pick < 0.12 ? "stretch" : pick < 0.22 ? "look" : "blink";
  const last = kind === "blink" ? blinkMs : kind === "stretch" ? stretchMs : lookMs;
  return { from: at, until: at + last, kind, turn: unit(seed, k, 3) < 0.5 ? -1 : 1 };
}

/** The rest beat showing at `now`, if any, and when the rest next changes. */
export function restAt(
  seed: number,
  order: number,
  now: number,
  away = false,
): { beat: RestBeat | undefined; next: number } {
  const k = Math.floor((now - (order % slots) * slotMs) / restWindowMs);
  const ends = (beat: RestBeat) => (away ? beat.from + turnLookMs : beat.until);
  const shows = (beat: RestBeat) => !away || beat.kind !== "blink";
  for (const j of [k - 1, k]) {
    const beat = restBeat(seed, order, j);
    if (shows(beat) && beat.from <= now && now < ends(beat)) return { beat, next: ends(beat) };
  }
  for (let j = k; ; j++) {
    const beat = restBeat(seed, order, j);
    if (beat.from > now && shows(beat)) return { beat: undefined, next: beat.from };
  }
}

/** The drawn frame of the rest clip at `now`: 0 open, 1 blink, 2 stretch, 3 look. */
export function restFrameAt(seed: number, order: number, now: number): 0 | 1 | 2 | 3 {
  const { beat } = restAt(seed, order, now);
  if (!beat) return 0;
  return beat.kind === "blink" ? 1 : beat.kind === "stretch" ? 2 : 3;
}

export interface ToolCue {
  readonly pose: Pose;
  readonly index: number;
  /** The hammer's strike drops the figure one figure pixel (half a view pixel). */
  readonly dip: boolean;
  /** When the cue next shows a different frame. */
  readonly next: number;
}

/**
 * The drawn clip of the tool at hand, `since` ms after it was taken up. The hammer is timed as
 * blows (raise 375 ms, strike 125 ms a pixel lower, hold 250 ms; three blows, then a second's rest);
 * other clips run at the sheet's beat, half again as slow while someone else needs the keeper.
 */
export function toolCue(tool: string, since: number, slow: boolean): ToolCue {
  const pose = toolClip(tool);
  if (pose === "hammer") {
    const cycle = Math.floor(since / hammerCycleMs) * hammerCycleMs;
    const inCycle = since - cycle;
    if (inCycle >= blows * blowMs)
      return { pose: "work", index: idleTicks[0], dip: false, next: cycle + hammerCycleMs };
    const blow = Math.floor(inCycle / blowMs) * blowMs;
    const within = inCycle - blow;
    const raised = within < raisedMs;
    const next =
      cycle + blow + (raised ? raisedMs : within < raisedMs + dipMs ? raisedMs + dipMs : blowMs);
    return { pose, index: raised ? 0 : 2, dip: !raised && within < raisedMs + dipMs, next };
  }
  const hold = slow ? 1.5 * tickMs : tickMs;
  const index = Math.floor(since / hold);
  const sequence = clipSequence(pose);
  let ahead = index + 1;
  while (
    sequence.length > 1 &&
    ahead - index < sequence.length &&
    sequence[ahead % sequence.length] === sequence[index % sequence.length]
  )
    ahead++;
  return {
    pose,
    index,
    dip: false,
    next: sequence.length > 1 ? ahead * hold : Number.POSITIVE_INFINITY,
  };
}

function clipSequence(pose: Pose): number[] {
  const { beats, beatMs } = sheetClips[pose];
  const hold = pose === "walk-left" || pose === "walk-right" ? 1 : beatMs / tickMs;
  return beats.flatMap((beat) => Array<number>(hold).fill(beat));
}

/** What the creature block says while the keeper writes to the creature. */
export const listeningWords = "listening";
/** What it says once its tools are put away and before its reply lands. */
export const writingWords = "writing to you";

/** What the creature block says a creature is doing with its tool: "reading invitation.md". */
export function doingWords(tool: string, subject: string): string {
  return stepWords(tool, subject);
}

/** The town as it lives at `now`, with when it next changes. */
export function createLife() {
  const arrived = new Map<string, number>();
  return {
    at(
      world: BlockWorld,
      standing: ReadonlyMap<string, FacedStand>,
      now: number,
      inputs: LifeInputs,
    ): LifeFrame {
      if (inputs.reduced) {
        arrived.clear();
        return { world, standing, offsets: new Map(), next: undefined };
      }
      const cues = new Map<string, CastMember["cue"]>();
      const turned = new Map<string, number>();
      const offsets = new Map<string, ArtOffset>();
      const dues: number[] = [];
      const due = (at: number | undefined) => {
        if (at !== undefined && Number.isFinite(at) && at > now) dues.push(at);
      };
      const held = (pose: Pose, index: number) => ({ pose, from: now, until: now + 1, index });
      const moved = (slug: string, by: (t: number) => ArtOffset | undefined) => {
        const offset = by(now);
        if (offset) offsets.set(slug, offset);
        due(nextOffsetChange(by, now));
      };
      const asking = world.cast.some(
        (member) => critterOf(member.parts)?.doing === "porch" && member.stands !== member.home,
      );
      for (const member of world.cast) {
        const slug = member.slug;
        const seed = inputs.seeds.get(slug) ?? member.order;
        const stand = standing.get(slug);
        if (!stand || stand.stride !== undefined) {
          arrived.delete(slug);
          continue;
        }
        const doing = critterOf(member.parts)?.doing;
        const heading = stand.heading ?? headingAtRest(member, stand);
        const aspect = aspectSeen(heading, inputs.eye);
        const home = member.stands === member.home;
        const running = member.cue && member.cue.index === undefined;
        if (doing !== "porch" || home) arrived.delete(slug);
        const reply = inputs.replies?.get(slug);
        const tool = inputs.tools?.get(slug);
        const listen = inputs.listening?.slug === slug ? inputs.listening : undefined;
        if (doing === "porch" && !home) {
          // The asker reaches the porch, turns to the keeper, rings once, then waits breathing.
          // Its arrival is the earliest moment seen at the porch: a picture drawn ahead may have
          // been asked for first.
          arrived.set(slug, Math.min(arrived.get(slug) ?? now, now));
          const since = now - (arrived.get(slug) ?? now);
          const steps = Math.min(4, 1 + Math.floor(since / eighthMs));
          turned.set(slug, toward(heading, inputs.toward, steps));
          if (steps < 4) due(now - since + steps * eighthMs);
          if (since < ringMs) {
            cues.set(slug, held("ring", Math.floor(since / tickMs)));
            due(now - since + ringMs);
          } else {
            cues.set(slug, held("wait", 0));
            // Its breath starts at its own point, so two askers at one porch never breathe together.
            const from = now - since + ringMs + loopOffset(seed, breatheCycleMs);
            moved(slug, (t) => figureMoveAt("breathe", t - from));
          }
        } else if (reply !== undefined && home && now >= reply && now < reply + greetHoldMs) {
          // Its reply has landed: it turns to the keeper and waves once before it sets off.
          const since = now - reply;
          const steps = Math.min(4, 1 + Math.floor(since / eighthMs));
          turned.set(slug, toward(heading, inputs.toward, steps));
          if (steps < 4) due(reply + steps * eighthMs);
          const wave = now - (reply + greetAfterMs);
          const tick = wave < 0 || wave >= greetMs ? -1 : wave < 125 ? 0 : wave < 375 ? 2 : 0;
          cues.set(slug, tick < 0 ? held("idle", 0) : held("greet", tick));
          for (const edge of [greetAfterMs, greetAfterMs + 125, greetAfterMs + 375])
            due(reply + edge);
          due(reply + greetAfterMs + greetMs);
          due(reply + greetHoldMs);
        } else if (doing === "work" && home && tool && !running) {
          // The tool's clip, unless the product is playing its own cue (a stumble) over it, begun
          // at the creature's own point in the loop.
          const offset = loopOffset(seed, toolCycleMs(tool.name, asking));
          const cue = toolCue(tool.name, Math.max(0, now - tool.since) + offset, asking);
          cues.set(slug, held(cue.pose, cue.index));
          if (cue.dip) offsets.set(slug, { x: 0, y: 0.5 });
          due(tool.since - offset + cue.next);
        } else if (doing === "idle" && home && !running) {
          const listened = listen ? listening(listen, now, aspect) : undefined;
          if (listened) {
            if (listened.turn) turned.set(slug, heading - listened.turn * eighthTurn);
            due(listened.next);
            if (!listened.done) continue;
          }
          const away = facesAway(aspect);
          const rest = restAt(seed, member.order, now, away);
          due(rest.next);
          if (away) {
            if (rest.beat) turned.set(slug, heading - rest.beat.turn * eighthTurn);
          } else {
            const frame = !rest.beat
              ? 0
              : rest.beat.kind === "blink"
                ? 1
                : rest.beat.kind === "stretch"
                  ? 2
                  : 3;
            cues.set(slug, held("idle", idleTicks[frame]));
          }
        }
        // A delivery set down: the crate is down a second before the nods begin.
        const cue = member.cue;
        if (cue?.putDown !== undefined) {
          const from = cue.from;
          moved(slug, (t) => figureMoveAt("nod", t - from));
        }
        for (const { at } of (inputs.heard ?? []).filter((heard) => heard.slug === slug))
          if (now < at) due(at);
          else if (now < at + 1_000) moved(slug, (t) => heardAt(t - at));
      }
      const nextAt = dues.length ? Math.min(...dues) : undefined;
      if (cues.size === 0 && turned.size === 0) return { world, standing, offsets, next: nextAt };
      const cast = world.cast.map((member) =>
        cues.has(member.slug) ? { ...member, cue: cues.get(member.slug) } : member,
      );
      const stands = new Map(standing);
      for (const [slug, heading] of turned) {
        const stand = stands.get(slug);
        if (stand) stands.set(slug, { ...stand, heading });
      }
      return { world: { ...world, cast }, standing: stands, offsets, next: nextAt };
    },
  };
}

/**
 * Listening: the creature drops its rest pose for its turnaround and turns from the pose's
 * three-quarter view to face the way it stands, an eighth each 70 ms; when the draft is gone (and a
 * sent message has been heard) it turns back the same way and rests again.
 */
function listening(
  listen: NonNullable<LifeInputs["listening"]>,
  now: number,
  aspect: number,
): { turn: number; next: number | undefined; done: boolean } | undefined {
  if (now < listen.since) return { turn: 0, next: listen.since, done: true };
  // The pose's own view: the sheet is drawn facing front-right and mirrored for the right side.
  const posed = facesRight(aspect) ? 1 : 7;
  const apart = ((((posed - aspect) % 8) + 12) % 8) - 4;
  const span = Math.abs(apart);
  const sign = Math.sign(apart);
  if (listen.until === undefined || now < listen.until) {
    const k = Math.floor((now - listen.since) / eighthMs);
    const left = Math.max(0, span - k);
    return {
      turn: sign * left,
      next: left > 0 ? listen.since + (k + 1) * eighthMs : listen.until,
      done: false,
    };
  }
  const k = Math.floor((now - listen.until) / eighthMs);
  if (k >= span) return undefined;
  return {
    turn: sign * Math.min(span, k + 1),
    next: listen.until + (k + 1) * eighthMs,
    done: false,
  };
}

function toward(heading: number, target: number, eighths: number): number {
  const delta = Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
  return heading + Math.sign(delta) * Math.min(Math.abs(delta), eighths * eighthTurn);
}

/** When a small move next draws differently, looked for a quarter tick at a time. */
export function nextOffsetChange(
  by: (t: number) => ArtOffset | undefined,
  now: number,
  horizon = 4_000,
): number | undefined {
  const here = by(now);
  for (let t = now + 25; t <= now + horizon; t += 25) {
    const there = by(t);
    if (there?.x !== here?.x || there?.y !== here?.y) return t;
  }
  return undefined;
}

// A seeded number in [0, 1) for a creature's k-th rest beat.
function unit(seed: number, k: number, salt: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k | 0, 0xc2b2ae35) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}
