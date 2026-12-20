import type { PowerTier } from "@keywork-app/habitat";
import { reportRendererFault } from "../../chrome/app-fault.tsx";
import { type SchedulerHost, tierScheduler } from "../../companion/tier-scheduler.ts";
import { requestFrame } from "../../surfaces/runtime/realm.ts";

export interface FieldSense {
  stage?(): HTMLElement | undefined;
  hidden(): boolean;
  resting(): boolean;
  lastInputAt(): number;
}

export interface FieldPicture {
  readonly nextWakeAt: number | undefined;
  readonly still: boolean;
  readonly active?: boolean;
}

export type DrawField = (now: number, tier: PowerTier) => FieldPicture;

export interface SteadField {
  tier(): PowerTier;
  wakes(): number;
  frames(): number;
  request(): void;
  redraw(): void;
  stop(): void;
}

export const interactHoldMs = 1000;
export const activeFrameMs = 1000 / 30;

export function tierAt(
  now: number,
  lastInputAt: number,
  hidden: boolean,
  resting: boolean,
  active = false,
): PowerTier {
  if (hidden) return "hidden";
  if (now - lastInputAt < interactHoldMs) return "interact";
  if (active) return "active";
  return resting ? "rest" : "ambient";
}

export function steadField(host: SchedulerHost, sense: FieldSense, drawAt: DrawField): SteadField {
  let still = true;
  let active = false;
  let stale = false;
  let wakes = 0;
  let frames = 0;
  let queued = false;
  let retiering = false;

  const tierNow = (now: number): PowerTier =>
    tierAt(
      now,
      active ? sense.lastInputAt() : Number.NEGATIVE_INFINITY,
      sense.hidden(),
      sense.resting() && still,
      active,
    );

  const draw = (now: number): number | undefined => {
    wakes += 1;
    let picture: FieldPicture;
    try {
      picture = drawAt(now, tierNow(now));
      if (stale) sense.stage?.()?.removeAttribute("data-stale");
      stale = false;
    } catch (cause) {
      if (!stale) {
        stale = true;
        sense.stage?.()?.setAttribute("data-stale", "");
        reportRendererFault(cause);
      }
      picture = { still: true, nextWakeAt: now + 1000 };
    }
    still = picture.still;
    active = picture.active === true;
    if (!retiering && tierNow(now) !== scheduler.tier()) request();
    return picture.nextWakeAt;
  };
  const scheduler = tierScheduler(
    countingFrames(host, () => (frames += 1)),
    draw,
  );

  const retier = (): void => {
    retiering = true;
    try {
      const tier = tierNow(host.now());
      if (tier === scheduler.tier()) scheduler.poke();
      else scheduler.setTier(tier, false);
      const settled = tierNow(host.now());
      if (settled !== scheduler.tier()) scheduler.setTier(settled, false);
    } finally {
      retiering = false;
    }
  };
  const request = (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      retier();
    });
  };

  return {
    tier: () => scheduler.tier(),
    wakes: () => wakes,
    frames: () => frames,
    request,
    redraw: retier,
    stop: () => scheduler.stop(),
  };
}

export function browserFieldHost(pane: () => Node | undefined = () => undefined): SchedulerHost {
  const timeout = (handle: unknown) => handle as ReturnType<typeof setTimeout>;
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(timeout(handle)),
    requestAnimationFrame: (fn) => {
      if (displayFrames()) return requestFrame(pane() ?? document, fn);
      const timer = setTimeout(() => fn(Date.now()), activeFrameMs);
      return () => clearTimeout(timer);
    },
    cancelAnimationFrame: (cancel) => (cancel as () => void)(),
    random: () => Math.random(),
  };
}

function displayFrames(): boolean {
  return typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function";
}

function countingFrames(host: SchedulerHost, count: () => void): SchedulerHost {
  return {
    ...host,
    requestAnimationFrame: (fn) =>
      host.requestAnimationFrame((at) => {
        count();
        fn(at);
      }),
  };
}
