import { createSignal, onCleanup, onMount } from "solid-js";
import type { Rect } from "../../../layout/index.ts";
import { watchSize } from "../painter.ts";

export interface CardStage {
  readonly width: number;
  readonly height: number;
  readonly foot?: number | undefined;
  readonly taken?: readonly Rect[] | undefined;
}

export interface CardSize {
  readonly width: number;
  readonly height: number;
}

export interface ClearSeat {
  ref(card: HTMLElement): void;
  readonly style: Record<string, string>;
}

export function clearSeat(anchor: () => Rect, stage: () => CardStage): ClearSeat {
  const [size, setSize] = createSignal<CardSize>({ width: 0, height: 0 }, { equals: sameSize });
  return {
    ref: (card) => {
      const measure = (): void => {
        setSize({ width: card.offsetWidth, height: card.offsetHeight });
      };
      onMount(measure);
      onCleanup(watchSize(card, measure));
    },
    get style() {
      return seatedClear(anchor(), stage(), size());
    },
  };
}

export function seatedClear(
  anchor: Rect,
  stage: CardStage,
  size: CardSize,
): Record<string, string> {
  const preferred = besideTheBuilding(anchor, stage);
  const taken = (stage.taken ?? []).filter((rect) => rect.width > 0 && rect.height > 0);
  if (taken.length === 0 || size.width === 0 || size.height === 0) return preferred;
  const [first, ...others] = seatsAround(anchor, stage, size);
  const clear = (seat: Rect): boolean => taken.every((rect) => !overlaps(seat, rect));
  if (first === undefined || clear(first)) return preferred;
  const free = others.find((seat) => onTheStage(seat, stage) && clear(seat));
  return free === undefined
    ? { ...preferred, visibility: "hidden" }
    : { left: `${Math.round(free.x)}px`, top: `${Math.round(free.y)}px` };
}

export function yields(seat: Pick<ClearSeat, "style">): boolean {
  return seat.style.visibility === "hidden";
}

const cardGap = 6;
const roomAbove = 72;

function besideTheBuilding(building: Rect, stage: CardStage): Record<string, string> {
  const middle = building.x + building.width / 2;
  const across =
    middle < stage.width / 2
      ? { left: `${Math.max(cardGap, Math.round(building.x))}px` }
      : {
          right: `${Math.max(cardGap, Math.round(stage.width - building.x - building.width))}px`,
        };
  const down =
    building.y >= roomAbove
      ? { bottom: `${Math.round(stage.height - building.y + cardGap)}px` }
      : { top: `${Math.round(building.y + building.height + cardGap)}px` };
  return { ...across, ...down };
}

function seatsAround(anchor: Rect, stage: CardStage, size: CardSize): Rect[] {
  const fromTheLeft = anchor.x + anchor.width / 2 < stage.width / 2;
  const alignedLeft = Math.max(cardGap, anchor.x);
  const alignedRight =
    stage.width - Math.max(cardGap, stage.width - anchor.x - anchor.width) - size.width;
  const across = fromTheLeft ? [alignedLeft, alignedRight] : [alignedRight, alignedLeft];
  const over = anchor.y - cardGap - size.height;
  const under = anchor.y + anchor.height + cardGap;
  const down = anchor.y >= roomAbove ? [over, under] : [under, over];
  const seat = (x: number, y: number): Rect => ({ x, y, ...size });
  return [
    ...down.flatMap((y) => across.map((x) => seat(x, y))),
    seat(anchor.x + anchor.width + cardGap, anchor.y),
    seat(anchor.x - cardGap - size.width, anchor.y),
  ];
}

function onTheStage(seat: Rect, stage: CardStage): boolean {
  return (
    seat.x >= 0 &&
    seat.y >= 0 &&
    seat.x + seat.width <= stage.width &&
    seat.y + seat.height <= stage.height - (stage.foot ?? 0)
  );
}

function overlaps(one: Rect, other: Rect): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

function sameSize(one: CardSize, other: CardSize): boolean {
  return one.width === other.width && one.height === other.height;
}
