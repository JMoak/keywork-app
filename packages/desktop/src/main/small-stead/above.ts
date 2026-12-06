import type { Act, ActPart, ScreenRect } from "../surfaces/channels.ts";

export interface AboveFacts {
  readonly inFront: boolean;
  // Where the small stead and the companion stand, while they do.
  readonly keptFree: readonly ScreenRect[];
}

// The small stead and the companion stand on top of every other window, so an act whose windows
// come out of one of them, or go back into it, travels above them too, or it would start or end
// hidden under them. So does a set he pressed for while the stead is behind his other work: it
// comes up over the app he is in, not under it.
export function standsAbove(act: Act, facts: AboveFacts): boolean {
  const pressed = act.parts.some((part) => part.entering?.show.onTop === true);
  if (pressed && !facts.inFront) return true;
  return act.parts.some((part) =>
    endsOf(part).some((end) => facts.keptFree.some((free) => holdsTheMiddleOf(free, end))),
  );
}

function endsOf(part: ActPart): readonly ScreenRect[] {
  const how = part.entering?.how;
  const from = how !== undefined && "from" in how ? [how.from] : [];
  const into = part.leaving === undefined ? [] : [part.to];
  return [...from, ...into];
}

function holdsTheMiddleOf(outer: ScreenRect, inner: ScreenRect): boolean {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x < outer.x + outer.width && y >= outer.y && y < outer.y + outer.height;
}
