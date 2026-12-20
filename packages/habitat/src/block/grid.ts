import type { ArtOffset, DrawList, DrawUnit, View } from "./draw-list.ts";
import { grid } from "./figure-art.ts";
import { shiftedList } from "./map/drawn.ts";
import { halfCell, type Staging } from "./model.ts";
import {
  type ArtRect,
  figureRectsOf,
  placeKey,
  placeOfTarget,
  placeRectsOf,
  rectOfPlace,
} from "./places.ts";

export { evenCrop, minimumFit, sideMargin } from "./pixel-grid.ts";
export const { rasterStep, townFit, wholeScale } = grid;

export function rasterView(view: View): View {
  const step = view.step ?? 1;
  if (step === 1) return view;
  const scale = view.scale / step;
  return {
    ...view,
    step: 1,
    scale,
    width: Math.ceil(view.width / step),
    height: Math.ceil(view.height / step),
    offset: view.offset && gridOffset(view.offset, scale),
    pan: view.pan && { x: view.pan.x / step, y: view.pan.y / step },
  };
}

export function panToFocus(
  list: DrawList,
  focus: Staging["focus"],
  units: readonly DrawUnit[],
  streetWidth: number | undefined,
): DrawList {
  const { pan, scale, offset, height } = list.view;
  if (!pan) return list;
  const plots = placeRectsOf(list);
  const body =
    typeof focus === "string"
      ? figureRectsOf(list, "body").get(focus)
      : focus && rectOfPlace(plots, focus);
  const move = (by: number, limit: number) =>
    Math.max(-Math.floor(limit), Math.min(Math.floor(limit), Math.round(by * scale))) / scale;
  const dx = body ? move(list.pivot.x - body.x - body.width / 2, pan.x) : 0;
  const dy = body
    ? move(height / (2 * scale) + (offset?.y ?? 0) - body.y - body.height / 2, pan.y)
    : 0;
  if (!pan.x || !streetWidth) return shiftedList(list, dx, dy);
  const half = streetWidth / 2 - pan.x / scale;
  const centre = list.view.width / (2 * scale) + (offset?.x ?? 0);
  const left = Math.round((centre - half) * scale) / scale;
  const right = Math.round((centre + half) * scale) / scale;
  const shift = body
    ? plotShift([...plots.values()], body, left, right, dx, Math.floor(pan.x) / scale, scale)
    : 0;

  // The two tiers need not share a gutter. Keep a clipped plot beyond the
  // edge with its fittings so its offscreen rect still drives marks and navigation.
  const beyond = new Map<string, ArtRect>();
  for (const [key, rect] of plots) {
    if (rect === body) continue;
    const x = rect.x + shift;
    const end = x + rect.width;
    if ((x < left && end > left) || (x < right && end > right)) {
      beyond.set(key, { ...rect, x: x < left ? left - rect.width : right, y: rect.y + dy });
    }
  }
  if (!beyond.size) return shiftedList(list, shift, dy);
  const omitted = (unit: DrawUnit) => {
    const target = unit.item?.target;
    const place = target && placeOfTarget(target);
    return place && beyond.has(placeKey(place));
  };
  const cells = new Set(units.filter(omitted).map((unit) => unit.cell));
  const quads = units.flatMap((unit) => {
    if (!unit.item) return unit.quads;
    return (unit.item.target ? omitted(unit) : cells.has(unit.cell)) ? [] : unit.quads;
  });
  return { ...shiftedList({ ...list, quads }, shift, dy), beyond };
}

function plotShift(
  plots: ArtRect[],
  focus: ArtRect,
  left: number,
  right: number,
  desired: number,
  limit: number,
  scale: number,
) {
  let best = desired;
  let penalty = Infinity;
  for (let d = -halfCell * scale; d <= halfCell * scale; d++) {
    const dx = desired + d / scale;
    if (Math.abs(dx) > limit) continue;
    if (focus.x + dx < left + 2 || focus.x + focus.width + dx > right - 2) continue;
    let cost = Math.abs(d);
    for (const plot of plots) {
      const a = plot.x + dx;
      const b = a + plot.width;
      if (a >= right || b <= left) continue;
      if (a < left || b > right)
        cost += (halfCell + Math.min(b, right) - Math.max(a, left)) * scale;
    }
    if (cost < penalty) {
      best = dx;
      penalty = cost;
    }
  }
  return best;
}

export function gridOffset(offset: ArtOffset, scale: number): ArtOffset {
  return {
    x: Math.round(offset.x * scale) / scale,
    y: Math.round(offset.y * scale) / scale,
  };
}
