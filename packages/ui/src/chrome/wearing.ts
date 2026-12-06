import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
} from "solid-js";
import { whenWindowChanges } from "../surfaces/runtime/realm.ts";
import { arrivalMs } from "../surfaces/runtime/transplant.ts";
import type { Outfit } from "../theme/attire.ts";
import type { Theme } from "../theme/schema.ts";
import { dressElement, swapAtOnce, undressElement } from "../theme/variables.ts";
import { chromeWeight } from "./root-attributes.ts";
import { finishTurn, turnOver, turnShows } from "./turn.ts";

// What a frame shows itself wearing. It follows what is asked of it, and where the change is the
// pane's own and the pane is in sight, its face turns over and changes edge on. A frame still
// arriving in a window just arrives in what it wears.
export function wearOutfit(
  asked: Accessor<Outfit | undefined>,
  frameOf: () => HTMLElement | undefined,
): Accessor<Outfit | undefined> {
  const wanted = createMemo(asked);
  const [shown, setShown] = createSignal(untrack(wanted));
  const wearsTheWindows = createMemo(() => ownTheme(shown()) === undefined);
  let arrivedAt: number | undefined;
  let stopFollowing: (() => void) | undefined;
  let holding: (() => void) | undefined;

  const put = (frame: HTMLElement, outfit: Outfit | undefined): void => {
    if (ownTheme(outfit) !== ownTheme(untrack(shown))) dress(frame, ownTheme(outfit));
    setShown(outfit);
  };
  const arriving = (): boolean =>
    arrivedAt !== undefined && performance.now() - arrivedAt < arrivalMs;
  const firstPut = (frame: HTMLElement, outfit: Outfit | undefined): void => {
    stopFollowing = whenWindowChanges(frame, () => {
      arrivedAt = performance.now();
    });
    dress(frame, ownTheme(outfit));
    setShown(outfit);
  };
  const change = (frame: HTMLElement, next: Outfit | undefined): void => {
    const face = faceOf(frame);
    const turns = !arriving() && isItsOwnChange(untrack(shown), next) && turnShows(face);
    if (!turns) {
      finishTurn(face);
      put(frame, next);
      return;
    }
    turnOver({ face, ground: groundOf(frame, next), swap: () => put(frame, next) });
  };

  createEffect(
    on(wanted, (next) => {
      const frame = frameOf();
      if (frame === undefined) return;
      holding?.();
      holding = undefined;
      if (stopFollowing === undefined) firstPut(frame, next);
      else if (next?.hand !== true && heTypesIn(frame))
        holding = whenHeMovesOn(frame, () => change(frame, next));
      else change(frame, next);
    }),
  );
  createEffect(() => {
    const frame = frameOf();
    const weight = chromeWeight();
    if (frame === undefined || !wearsTheWindows()) return;
    swapAtOnce(frame, () => {
      frame.dataset.chrome = weight;
    });
  });
  onCleanup(() => {
    holding?.();
    stopFollowing?.();
    const frame = frameOf();
    if (frame === undefined) return;
    finishTurn(faceOf(frame));
    undressElement(frame);
  });
  return shown;
}

export function ownTheme(outfit: Outfit | undefined): Theme | undefined {
  return outfit === undefined || outfit.source === "window" ? undefined : outfit.theme;
}

// A pane's own change: who chose or what was chosen is different. A theme that only follows the
// window's, and one being tried on, swap at once with the rest.
export function isItsOwnChange(from: Outfit | undefined, to: Outfit | undefined): boolean {
  if (ownTheme(from) === ownTheme(to)) return false;
  if (from?.trying === true || to?.trying === true) return false;
  return sourceOf(from) !== sourceOf(to) || from?.choice !== to?.choice;
}

// A pane outside the console stands alone in its window: the window's whole chrome is its face,
// and what stands behind is the window's own ground.
const outsideFace = ".kw-surface";
const outsideGround = ".kw-outside";

const typedIn = "textarea, input, [contenteditable]:not([contenteditable='false'])";

function sourceOf(outfit: Outfit | undefined): Outfit["source"] {
  return outfit?.source ?? "window";
}

function faceOf(frame: HTMLElement): HTMLElement {
  return frame.closest<HTMLElement>(outsideFace) ?? frame;
}

function wearersOf(frame: HTMLElement): HTMLElement[] {
  const ground = frame.closest<HTMLElement>(outsideGround);
  return ground === null ? [frame] : [frame, ground];
}

function groundOf(frame: HTMLElement, next: Outfit | undefined) {
  const element = frame.closest<HTMLElement>(outsideGround);
  if (element === null) return undefined;
  return { element, to: ownTheme(next)?.tokens.background ?? windowGround(element) };
}

function windowGround(element: HTMLElement): string {
  const page = element.ownerDocument;
  const worn = page.defaultView?.getComputedStyle(page.documentElement);
  return worn?.getPropertyValue("--kw-background").trim() ?? "";
}

function dress(frame: HTMLElement, theme: Theme | undefined): void {
  for (const wearer of wearersOf(frame)) {
    if (theme === undefined) undressElement(wearer);
    else dressElement(wearer, theme);
  }
}

function heTypesIn(frame: HTMLElement): boolean {
  const page = frame.ownerDocument;
  const active = page.activeElement;
  return active !== null && frame.contains(active) && page.hasFocus() && active.matches(typedIn);
}

function whenHeMovesOn(frame: HTMLElement, then: () => void): () => void {
  const view = frame.ownerDocument.defaultView;
  let waiting = true;
  const stop = (): void => {
    waiting = false;
    frame.removeEventListener("focusout", left);
    view?.removeEventListener("blur", moved);
  };
  const moved = (): void => {
    if (!waiting) return;
    stop();
    then();
  };
  const left = (): void => queueMicrotask(() => !heTypesIn(frame) && moved());
  frame.addEventListener("focusout", left);
  view?.addEventListener("blur", moved);
  return stop;
}
