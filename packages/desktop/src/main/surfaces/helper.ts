import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import {
  type LeavingStyle,
  noStagecraft,
  type ScreenPoint,
  type ScreenRect,
  type SmallMoveName,
  type Spring,
  type Stagecraft,
  type Via,
} from "./channels.ts";

export const helperProtocol = 1;

// The protocol whose movers play a whole plan: arrivals, leavings and small moves on springs.
export const plansProtocol = 2;

export const plansArguments: readonly string[] = [`--protocol=${plansProtocol}`];

export interface HelperPipes {
  write(line: string): void;
  onLine(listener: (line: string) => void): void;
  onClosed(listener: () => void): void;
  kill(): void;
}

export interface Journey {
  readonly window: string;
  readonly at: ScreenPoint;
  readonly to: ScreenPoint;
}

// One window's part in a play, in screen pixels: the frame its owner says it has, the frame it
// goes to, how long after the play starts it sets off, how long it takes, and whether it takes
// its new size at once as it sets off instead of growing into it on the way.
export interface Role {
  readonly window: string;
  readonly at: ScreenRect;
  readonly to: ScreenRect;
  readonly delayMs: number;
  readonly durationMs: number;
  readonly sizeAtOnce?: boolean;
}

// The most windows one play line may carry; the helper refuses a longer one.
export const mostRolesInAPlay = 32;

// How a window is first shown within a plan, in screen pixels.
export type Showing =
  | { readonly style: "glide"; readonly from: ScreenRect; readonly fadeMs: number }
  | { readonly style: "lift"; readonly byPx: number; readonly fadeMs: number }
  | {
      readonly style: "pop";
      readonly fromScale: number;
      readonly fadeMs: number;
      readonly bounce: number;
    }
  | {
      readonly style: "unfold";
      readonly from: ScreenRect;
      readonly fadeMs: number;
      readonly bounce: number;
    };

// One window's part in a plan, in screen pixels: the frame its owner says it has, the frame the
// real window is left in, its wait, its spring, and how it arrives, leaves or comes up to full
// opacity when it does one of those.
export interface PlanPart {
  readonly window: string;
  readonly at: ScreenRect;
  readonly to: ScreenRect;
  readonly afterMs: number;
  readonly spring: Spring;
  readonly sizeAtOnce?: boolean;
  readonly arrive?: Showing | undefined;
  readonly leave?: { readonly style: LeavingStyle; readonly fadeMs: number } | undefined;
  readonly via?: Via | undefined;
  readonly fadeInMs?: number | undefined;
  readonly alwaysGrows?: boolean | undefined;
}

export const mostPartsInAPlan = 32;

export interface Motion {
  readonly window: string;
  readonly name: SmallMoveName;
  readonly toward?: ScreenPoint | undefined;
  readonly strength?: number | undefined;
  readonly afterMs?: number | undefined;
}

export const mostWindowsInAGesture = 64;

// What a window's own frame is drawn in: a colour, nothing at all, or what the system would choose.
export type FramePaint = { readonly colour: string } | "none" | "system";

export interface HelperWatcher {
  settled(glide: number): void;
  refused(window: string, reason: string): void;
  synced(): void;
  retired(): void;
  greeted?(): void;
}

export interface PanesHelper {
  inUse(): boolean;
  craft(): Stagecraft;
  glide(id: number, durationMs: number, journeys: readonly Journey[]): void;
  play(id: number, roles: readonly Role[]): void;
  // Marked `above`, the act's windows travel above every other window and land at the top of
  // the ordinary ones; a mover that has not said it knows the word is never sent it.
  plan(id: number, parts: readonly PlanPart[], above?: boolean): void;
  gesture(id: number, motions: readonly Motion[]): void;
  painted(window: string, size: { readonly width: number; readonly height: number }): void;
  release(window: string): void;
  frame(window: string, paint: FramePaint): void;
  sync(): void;
  watch(watcher: HelperWatcher): void;
  retire(why: string): void;
  // The mover is lost: its process ended, or it stopped answering. One that can be started again
  // is; otherwise it is retired.
  lose(why: string): void;
  close(): void;
}

// How many times in a session a mover that was lost is started again; past that the session goes
// on without one, so a mover that keeps failing cannot keep the app busy starting it.
export const moverStartsAgainAtMost = 5;

// A mover that does not know the newer protocol ends, or greets with its usage, when started in
// it; `asBefore` starts it again as it has always been started, once. A mover that served and was
// then lost is started again by `afresh`, the way it was started the first time; whatever it had
// under way is finished without it meanwhile, as when it is retired.
export function panesHelper(
  pipes: HelperPipes,
  parentPid: number,
  tell: (news: string) => void = () => undefined,
  asBefore?: () => HelperPipes,
  afresh?: () => HelperPipes,
): PanesHelper {
  let state: "starting" | "serving" | "over" = "starting";
  let watcher: HelperWatcher | undefined;
  let speaking = pipes;
  let startAgain = asBefore;
  let startsLeft = afresh === undefined ? 0 : moverStartsAgainAtMost;
  let craft: Stagecraft = noStagecraft;

  const close = (): void => {
    if (state === "over") return;
    state = "over";
    craft = noStagecraft;
    speaking.kill();
  };

  const retire = (why: string): void => {
    if (state === "over") return;
    close();
    tell(`the panes mover is retired for this session: ${why}`);
    watcher?.retired();
  };

  const lose = (why: string): void => {
    if (state !== "serving" || afresh === undefined || startsLeft === 0) {
      retire(why);
      return;
    }
    startsLeft -= 1;
    const lost = speaking;
    state = "starting";
    craft = noStagecraft;
    startAgain = asBefore;
    watcher?.retired();
    try {
      listenTo(afresh());
    } catch {
      state = "over";
      lost.kill();
      tell(`the panes mover is retired for this session: ${why}, and it would not start again`);
      return;
    }
    lost.kill();
    tell(`the panes mover is started again: ${why}`);
  };

  const say = (line: string): void => {
    if (state !== "serving") return;
    try {
      speaking.write(line);
    } catch {
      lose("it could not be written to");
    }
  };

  const serve = (abilities: Stagecraft): void => {
    state = "serving";
    craft = abilities;
    watcher?.greeted?.();
  };

  const greeted = (line: string): void => {
    const abilities = abilitiesGreeted(line, parentPid);
    if (abilities !== undefined) serve(abilities);
    else failedToStart(`it greeted with "${line}"`);
  };

  const failedToStart = (why: string): void => {
    const again = startAgain;
    startAgain = undefined;
    if (again === undefined || !startedAgain(again)) retire(why);
  };

  const startedAgain = (open: () => HelperPipes): boolean => {
    try {
      const before = speaking;
      listenTo(open());
      before.kill();
      return true;
    } catch {
      return false;
    }
  };

  const refused = (window = "-", reason = ""): void => {
    if (window === "-") retire(`it could not read a command (${reason})`);
    else if (!reason.startsWith(unpaintedFrame)) watcher?.refused(window, reason);
  };

  const heard = (line: string): void => {
    const [word, ...rest] = line.split(/\s+/);
    if (word === "settled") watcher?.settled(Number(rest[0]));
    else if (word === "stats") watcher?.synced();
    else if (word === "refused") refused(rest[0], rest[1]);
    else if (word === "in-place") tell(`the panes mover played ${rest[0]} in place (${rest[1]})`);
    else if (word === "knows") learned(rest);
  };

  const learned = (words: readonly string[]): void => {
    if (!craft.wholeActs || !words.includes(aboveWord)) return;
    craft = { ...craft, above: true };
    watcher?.greeted?.();
  };

  const listenTo = (next: HelperPipes): void => {
    speaking = next;
    next.onLine((line) => {
      if (speaking !== next) return;
      if (state === "starting") greeted(line.trim());
      else if (state === "serving") heard(line.trim());
    });
    next.onClosed(() => {
      if (speaking !== next) return;
      if (state === "starting") failedToStart("its process ended");
      else lose("its process ended");
    });
  };
  listenTo(pipes);

  return {
    inUse: () => state === "serving",
    craft: () => craft,
    glide: (id, durationMs, journeys) =>
      say(`glide ${id} ${durationMs} ${journeys.map(journeyWord).join(" ")}`),
    play: (id, roles) => say(`play ${id} ${roles.map(roleWord).join(" ")}`),
    plan: (id, parts, above) => {
      const marked = above === true && craft.above === true ? ` ${aboveWord}` : "";
      say(`plan ${id}${marked} ${parts.map(partWord).join(" ")}`);
    },
    gesture: (id, motions) => say(`gesture ${id} ${motions.map(motionWord).join(" ")}`),
    painted: (window, { width, height }) => {
      if (craft.scaled) say(`painted ${window} ${Math.round(width)},${Math.round(height)}`);
    },
    release: (window) => say(`release ${window}`),
    frame: (window, paint) => say(`border ${window} ${paintWord(paint)}`),
    sync: () => say(syncRequest),
    watch: (next) => {
      watcher = next;
    },
    retire,
    lose,
    close,
  };
}

export function frameColour(hex: unknown): string | undefined {
  return typeof hex === "string" ? hex.match(/^#?([0-9a-f]{6})$/i)?.[1]?.toLowerCase() : undefined;
}

export function helperPipes(path: string, withArguments: readonly string[] = []): HelperPipes {
  const child = spawn(path, [...withArguments], {
    stdio: ["pipe", "pipe", "ignore"],
    env: {},
    shell: false,
    windowsHide: true,
  });
  const lines = createInterface({ input: child.stdout });
  const closed = new Set<() => void>();
  const tellClosed = (): void => {
    for (const listener of [...closed]) listener();
  };
  for (const source of [child, child.stdin, child.stdout, lines]) source.on("error", tellClosed);
  child.on("exit", tellClosed);
  return {
    write: (line) => void child.stdin.write(`${line}\n`),
    onLine: (listener) => void lines.on("line", listener),
    onClosed: (listener) => void closed.add(listener),
    kill: () => void child.kill(),
  };
}

// The helper answers `stats` only after every command before it has taken effect, which makes
// the pair the one round trip the protocol has.
const syncRequest = "stats";

// The word a mover that knows it lists after its greeting, on a line of its own: `knows above`.
// Older movers refuse a whole plan that carries it.
const aboveWord = "above";

// Colouring a frame is refused where the desktop cannot do it (before Windows 11), and that
// says nothing about whether the window can be moved.
const unpaintedFrame = "border-failed";

function abilitiesGreeted(line: string, parentPid: number): Stagecraft | undefined {
  if (line === `ready ${helperProtocol} ${parentPid}`) return noStagecraft;
  if (line === `ready ${plansProtocol} ${parentPid} scaled`)
    return { wholeActs: true, scaled: true };
  return line === `ready ${plansProtocol} ${parentPid} in-place`
    ? { wholeActs: true, scaled: false }
    : undefined;
}

function partWord(part: PlanPart): string {
  const { window, at, to, afterMs, spring, sizeAtOnce, arrive, leave, via, fadeInMs } = part;
  const fields = [
    afterMs > 0 ? `after=${Math.round(afterMs)}` : undefined,
    spring.durationMs > 0 ? `spring=${springWord(spring)}` : undefined,
    sizeAtOnce === true ? "size=now" : undefined,
    arrive === undefined ? undefined : `arrive=${showingWord(arrive)}`,
    leave === undefined ? undefined : `leave=${leave.style},${Math.round(leave.fadeMs)}`,
    via === undefined ? undefined : `via=${viaWord(via)}`,
    fadeInMs === undefined ? undefined : `fade=100,${Math.round(fadeInMs)}`,
  ].filter((field) => field !== undefined);
  return [`${window}@${rectWord(at)}>${rectWord(to)}`, ...fields].join(";");
}

function viaWord({ at, thenMs, finishMs }: Via): string {
  return `${rectWord(at)},${Math.round(thenMs)},${Math.round(finishMs)}`;
}

function springWord({ durationMs, bounce }: Spring): string {
  const percent = wholePercent(bounce);
  return percent > 0 ? `${Math.round(durationMs)},${percent}` : `${Math.round(durationMs)}`;
}

function showingWord(showing: Showing): string {
  const fadeMs = Math.round(showing.fadeMs);
  switch (showing.style) {
    case "glide":
      return fadeMs > 0
        ? `glide,${rectWord(showing.from)},${fadeMs}`
        : `glide,${rectWord(showing.from)}`;
    case "lift":
      return `lift,${Math.round(showing.byPx)},${fadeMs}`;
    case "pop":
      return `pop,${wholePercent(showing.fromScale)},${fadeMs},${wholePercent(showing.bounce)}`;
    case "unfold":
      return `unfold,${rectWord(showing.from)},${fadeMs},${wholePercent(showing.bounce)}`;
  }
}

function motionWord({ window, name, toward, strength, afterMs }: Motion): string {
  const point = toward === undefined ? "" : `:${Math.round(toward.x)},${Math.round(toward.y)}`;
  const scaled = strength === undefined || strength === 1 ? "" : `*${wholePercent(strength)}`;
  const delayed = afterMs === undefined || afterMs <= 0 ? "" : `+${Math.round(afterMs)}`;
  return `${window}:${name}${point}${scaled}${delayed}`;
}

function wholePercent(share: number): number {
  return Math.round(share * 100);
}

function paintWord(paint: FramePaint): string {
  if (paint === "system") return "clear";
  return paint === "none" ? "none" : paint.colour;
}

function roleWord({ window, at, to, delayMs, durationMs, sizeAtOnce }: Role): string {
  const timing = `+${Math.round(delayMs)}~${Math.round(durationMs)}`;
  return `${window}@${rectWord(at)}>${rectWord(to)}${timing}${sizeAtOnce === true ? "!" : ""}`;
}

function rectWord({ x, y, width, height }: ScreenRect): string {
  return [x, y, width, height].map(Math.round).join(",");
}

function journeyWord({ window, at, to }: Journey): string {
  return `${window}@${Math.round(at.x)},${Math.round(at.y)}>${Math.round(to.x)},${Math.round(to.y)}`;
}
