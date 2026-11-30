import type { Rect } from "../../../layout/index.ts";
import type { StageSize } from "./block-world.tsx";

export const cardGapPx = 6;

export interface SeenSpan {
  readonly top: number;
  readonly bottom: number;
}

export function wholeOnStage(
  store: Rect | undefined,
  stage: StageSize,
  width: number,
  wanted: number,
  seen?: SeenSpan,
): Record<string, string> {
  const ceiling = (seen?.top ?? 0) + cardGapPx;
  const floor = Math.min(stage.height - stage.foot, seen?.bottom ?? stage.height) - cardGapPx;
  if (seen !== undefined && (store === undefined || floor <= ceiling)) {
    return {
      left: `${cardGapPx}px`,
      top: `${Math.round(ceiling)}px`,
      "max-height": `${Math.max(0, Math.round(floor - ceiling))}px`,
    };
  }
  if (store === undefined || floor <= ceiling) {
    return {
      left: `${cardGapPx}px`,
      top: `${cardGapPx}px`,
      "max-height": `calc(100% - ${cardGapPx * 2}px)`,
    };
  }
  const middle = store.x + store.width / 2;
  const left = Math.max(cardGapPx, Math.min(stage.width - width - cardGapPx, middle - width / 2));
  const height = Math.min(wanted, floor - ceiling);
  const under = store.y + store.height + cardGapPx;
  const over = store.y - cardGapPx - height;
  const hangs = under + height <= floor || over < ceiling;
  const top = hangs ? Math.max(ceiling, Math.min(under, floor - height)) : over;
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    "max-height": `${Math.round(floor - top)}px`,
    "--kw-rise-from": `${Math.round(middle - left)}px ${hangs ? "0%" : "100%"}`,
  };
}

export function seenSpanOf(card: HTMLElement): SeenSpan | undefined {
  const stage = card.parentElement;
  const scroller = stage === null ? undefined : scrollerAbove(stage);
  if (stage === null || scroller === undefined) return undefined;
  const shown = scroller.getBoundingClientRect();
  const drawn = stage.getBoundingClientRect();
  return {
    top: Math.max(0, shown.top - drawn.top),
    bottom: Math.min(drawn.height, shown.bottom - drawn.top),
  };
}

export function followSeenSpan(
  card: HTMLElement,
  onSeen: (seen: SeenSpan | undefined) => void,
): () => void {
  const stage = card.parentElement;
  const scroller = stage === null ? undefined : scrollerAbove(stage);
  const read = (): void => onSeen(seenSpanOf(card));
  read();
  scroller?.addEventListener("scroll", read, { passive: true });
  return () => scroller?.removeEventListener("scroll", read);
}

function scrollerAbove(element: HTMLElement): HTMLElement | undefined {
  for (let held = element.parentElement; held !== null; held = held.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(held).overflowY)) return held;
  }
  return undefined;
}
