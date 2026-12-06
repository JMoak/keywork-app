// How a pane's face turns over when its theme changes: edge on at the middle, where the theme
// changes. Every value is a setting; a ruling changes one line.
export const turnLook = {
  ms: 280,
  away: "cubic-bezier(0.8, 0, 0.8, 0.2)",
  toward: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  // Several turned in one act set off this far apart, across the screen; 0 turns them together.
  rippleMs: 40,
  rippleAtMostMs: 160,
  depthInWidths: 3,
  leastDepthPx: 1200,
  framesAHalf: 6,
} as const;

export interface Turning {
  readonly face: HTMLElement;
  readonly ground?: Ground | undefined;
  swap(): void;
}

// What stands behind the face while it turns, and the colour it carries over to.
export interface Ground {
  readonly element: HTMLElement;
  readonly to: string;
}

export interface Turn {
  readonly done: Promise<void>;
  finish(): void;
}

export function turnOver(turning: Turning): Turn {
  underWay.get(turning.face)?.finish();
  const turn = turnOf(turning);
  underWay.set(turning.face, turn);
  if (settingOff.length === 0) queueMicrotask(setOffAcrossTheScreen);
  settingOff.push(turn);
  return turn;
}

export function finishTurn(face: HTMLElement): void {
  underWay.get(face)?.finish();
}

export function turnShows(face: HTMLElement): boolean {
  if (!face.isConnected || typeof face.animate !== "function") return false;
  const { width, height } = face.getBoundingClientRect();
  return width > 0 && height > 0 && !prefersStillness(face);
}

export function rippleStep(count: number): number {
  if (count < 2) return 0;
  return Math.min(turnLook.rippleMs, turnLook.rippleAtMostMs / (count - 1));
}

export function faceAt(degrees: number, width: number): string {
  const depth = Math.max(turnLook.leastDepthPx, width * turnLook.depthInWidths);
  const back = (width / 2) * Math.abs(Math.sin((degrees * Math.PI) / 180));
  return `perspective(${px(depth)}) translateZ(${px(-back)}) rotateY(${rounded(degrees)}deg)`;
}

interface SettingOff extends Turn {
  readonly face: HTMLElement;
  over(): boolean;
  begin(afterMs: number): void;
}

const underWay = new WeakMap<HTMLElement, Turn>();
const settingOff: SettingOff[] = [];

function setOffAcrossTheScreen(): void {
  const turns = settingOff
    .splice(0)
    .filter((turn) => !turn.over())
    .map((turn) => ({ turn, at: placeOnScreen(turn.face) }))
    .sort((one, other) => one.at.x - other.at.x || one.at.y - other.at.y);
  const step = rippleStep(turns.length);
  turns.forEach(({ turn }, order) => {
    turn.begin(order * step);
  });
}

function turnOf(turning: Turning): SettingOff {
  const { face, ground } = turning;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const playing: Animation[] = [];
  let swapped = false;
  let over = false;
  let settle: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const play = (element: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
    if (typeof element.animate === "function") playing.push(element.animate(frames, timing));
  };
  const swapOnce = (): void => {
    if (swapped) return;
    swapped = true;
    turning.swap();
  };
  const turn: SettingOff = {
    face,
    done,
    over: () => over,
    finish: () => {
      if (over) return;
      over = true;
      for (const timer of timers) clearTimeout(timer);
      swapOnce();
      for (const animation of playing) animation.cancel();
      if (underWay.get(face) === turn) underWay.delete(face);
      settle();
    },
    begin: (afterMs) => {
      if (over) return;
      const half = turnLook.ms / 2;
      const { width } = face.getBoundingClientRect();
      play(face, halfTurn(0, 90, width), {
        duration: half,
        delay: afterMs,
        easing: turnLook.away,
        fill: "both",
      });
      if (ground !== undefined) {
        play(ground.element, groundCarried(ground), {
          duration: turnLook.ms,
          delay: afterMs,
          fill: "both",
        });
      }
      timers.push(
        setTimeout(() => {
          swapOnce();
          play(face, halfTurn(-90, 0, width), { duration: half, easing: turnLook.toward });
        }, afterMs + half),
        setTimeout(turn.finish, afterMs + turnLook.ms),
      );
    },
  };
  return turn;
}

function halfTurn(from: number, to: number, width: number): Keyframe[] {
  const frames = turnLook.framesAHalf;
  return Array.from({ length: frames + 1 }, (_, at) => ({
    offset: at / frames,
    transform: faceAt(from + ((to - from) * at) / frames, width),
  }));
}

function groundCarried({ element, to }: Ground): Keyframe[] {
  const from = element.ownerDocument.defaultView?.getComputedStyle(element).backgroundColor;
  return [
    { backgroundColor: from === undefined || from === "" ? to : from },
    { backgroundColor: to },
  ];
}

function placeOnScreen(face: HTMLElement): { x: number; y: number } {
  const view = face.ownerDocument.defaultView;
  const { left, top } = face.getBoundingClientRect();
  return { x: (view?.screenX ?? 0) + left, y: (view?.screenY ?? 0) + top };
}

function prefersStillness(face: HTMLElement): boolean {
  const view = face.ownerDocument.defaultView;
  return (
    typeof view?.matchMedia === "function" &&
    view.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function px(length: number): string {
  return `${rounded(length)}px`;
}

function rounded(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}
