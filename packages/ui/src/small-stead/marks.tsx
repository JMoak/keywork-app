import type { FeedItem, FeedState, SteadPlace } from "@keywork-app/protocol";
import {
  createMemo,
  createRenderEffect,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
} from "solid-js";
import type { Rect } from "../layout/index.ts";
import type { BlockWorldControls } from "../panes/stead/block/block-world.tsx";
import type { EnteredWork } from "./entered.ts";
import { moveOfState } from "./figure-moves.ts";
import { type MarkedWork, markedWorkOf, markGround, markToward, pixelGlyphOf } from "./mark-art.ts";
import { smallSteadPicks, smallSteadTimes } from "./picks.ts";
import { type SpokenTo, standingOf, stillAwaited } from "./talk.ts";
import "./marks.css";

// A town that keeps its marks to itself: only what needs him stays marked. Every other mark shows
// while it is news, while he asks for the marks by pointing at the town or taking the keyboard
// there, and at a creature he spoke to until its answer has settled.
export interface CalmMarks {
  readonly asked: boolean;
  readonly spokenTo?: ReadonlyMap<string, SpokenTo> | undefined;
}

// The town marks the feed as one surface shows it, so a mark comes as its item enters there and
// not before, and its small move plays then.
export interface TownMarksProps {
  readonly work: EnteredWork | undefined;
  readonly controls: BlockWorldControls | undefined;
  readonly onReveal?: ((at: Rect) => void) | undefined;
  readonly calm?: CalmMarks | undefined;
}

export { type MarkedWork, markedWorkOf };

interface Marked {
  readonly state: FeedState;
  readonly stateAt: number;
  readonly figure?: string;
  readonly place?: SteadPlace;
  readonly awaited?: boolean;
}

// Where something happens, the town marks it: the creature an item is about, and the building
// of its project, give the item's small move when its state changes and then keep a steady mark of
// that state beside them. A place beyond the edge of the view gets its mark at that edge, pointing
// toward it; where the view can move, pressing that pointer brings the place into view.
export function TownMarks(props: TownMarksProps) {
  if (smallSteadPicks.marks === "none") return null;
  const marked = createMemo((): ReadonlyMap<string, Marked> => {
    const marks = new Map<string, Marked>();
    const work = props.work;
    if (work === undefined) return marks;
    const markOf = (item: FeedItem): Pick<Marked, "state" | "stateAt"> => ({
      state: item.state,
      stateAt: work.since(item),
    });
    const { ofCreature, ofPlace } = markedWorkOf(work.items());
    const spokenTo = props.calm?.spokenTo;
    for (const [creature, item] of ofCreature) {
      const spoken = spokenTo?.get(creature);
      if (spoken !== undefined && standingOf(item) === spoken.was) continue;
      const awaited = spoken !== undefined && stillAwaited(spoken, item);
      marks.set(keyOf(item, creature), { ...markOf(item), figure: creature, awaited });
    }
    for (const [key, { item, place }] of ofPlace) {
      marks.set(keyOf(item, key), { ...markOf(item), place });
    }
    for (const [creature, spoken] of spokenTo ?? []) {
      if (standingOf(ofCreature.get(creature)) !== spoken.was) continue;
      marks.set(`${creature}\nspoken to\n${spoken.at}`, {
        state: "working",
        stateAt: spoken.at,
        figure: creature,
        awaited: true,
      });
    }
    return marks;
  });
  return (
    <div class="kw-town-marks" aria-hidden="true">
      <For each={[...marked().keys()]}>
        {(key) => (
          <Show when={marked().get(key)}>
            {(mark) => (
              <MarkAt
                mark={mark()}
                controls={props.controls}
                onReveal={props.onReveal}
                calm={props.calm}
              />
            )}
          </Show>
        )}
      </For>
    </div>
  );
}

function keyOf(item: FeedItem, where: string): string {
  return `${where}\n${item.id}\n${item.state}\n${item.stateAt}`;
}

type Edge = "left" | "right" | "top";

interface MarkAtProps {
  readonly mark: Marked;
  readonly controls: BlockWorldControls | undefined;
  readonly onReveal: ((at: Rect) => void) | undefined;
  readonly calm: CalmMarks | undefined;
}

function MarkAt(props: MarkAtProps) {
  const state = (): FeedState => props.mark.state;
  const [moving, setMoving] = createSignal(false);
  const [news, setNews] = createSignal(false);
  // The time its state entered can come a moment after the mark itself, as the surface notes it.
  createRenderEffect(
    on(
      () => props.mark.stateAt,
      (since) => {
        const newsFor = smallSteadTimes.markMovesForMs - (Date.now() - since);
        setNews(newsFor > 0);
        if (newsFor <= 0) return;
        setMoving(true);
        const over = setTimeout(() => setNews(false), newsFor);
        onCleanup(() => clearTimeout(over));
      },
    ),
  );
  const rests = (): boolean =>
    props.calm !== undefined &&
    !props.calm.asked &&
    state() !== "needs-you" &&
    props.mark.awaited !== true &&
    !news();
  const ripples = (): boolean => moving() && (props.calm === undefined || state() === "needs-you");
  const at = (): Rect | undefined => {
    const controls = props.controls;
    const { figure, place } = props.mark;
    if (controls === undefined) return undefined;
    if (figure !== undefined) return controls.figureOnStage(figure);
    return place === undefined ? undefined : controls.onStage(place);
  };
  const edge = (): Edge | undefined => {
    const rect = at();
    const width = props.controls?.stageSize().width;
    if (rect === undefined || width === undefined) return undefined;
    if (rect.x + rect.width <= 0) return "left";
    if (rect.x >= width) return "right";
    return rect.y + rect.height <= 0 ? "top" : undefined;
  };
  const left = (rect: Rect): number => {
    const width = props.controls?.stageSize().width ?? 0;
    const side = edge();
    if (side === "left") return 2;
    if (side === "right") return width - 24;
    if (props.mark.figure && !side) {
      return Math.max(2, Math.min(width - 16, rect.x + rect.width / 2 - 7));
    }
    const x = rect.x + (side === "top" ? rect.width / 2 - 11 : rect.width - 2);
    return Math.min(Math.max(2, x), Math.max(2, width - 24));
  };
  const top = (rect: Rect): number => {
    const height = props.controls?.stageSize().height ?? rect.y;
    const inset = props.mark.figure ? 18 : 4;
    return Math.min(Math.max(2, rect.y - inset), Math.max(2, height - 16));
  };
  const position = (rect: Rect) => {
    const x = `${left(rect)}px`;
    const y = `${top(rect)}px`;
    return {
      left: x,
      top: y,
      "--kw-town-mark-x": x,
      "--kw-town-mark-y": y,
      "--kw-town-mark-reach": `${Math.max(rect.width, rect.height) + 16}px`,
    };
  };
  const reveals = (): boolean => props.onReveal !== undefined && edge() !== undefined;
  return (
    <Show when={at()}>
      {(rect) => (
        <span
          class="kw-town-mark"
          data-state={state()}
          data-art={smallSteadPicks.marks}
          data-move={moving() ? moveOfState[state()] : undefined}
          data-edge={edge()}
          data-reveals={reveals() ? "" : undefined}
          data-rests={rests() ? "" : undefined}
          style={position(rect())}
        >
          <Show when={ripples()}>
            <span class="kw-town-mark-ring" />
          </Show>
          <StateGlyph state={state()} />
          <Show when={edge()}>
            <svg class="kw-town-mark-toward" viewBox="0 0 6 10" aria-hidden="true">
              <path d={markToward} />
            </svg>
          </Show>
          <Show when={reveals()}>
            <button
              type="button"
              class="kw-town-mark-reveal"
              tabIndex={-1}
              aria-label="Bring it into view"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                props.onReveal?.(rect());
              }}
            />
          </Show>
        </span>
      )}
    </Show>
  );
}

export function StateGlyph(props: { state: FeedState }): JSX.Element {
  if (smallSteadPicks.marks === "pixels") {
    return (
      <svg
        class="kw-state-glyph"
        viewBox="0 0 9 9"
        shape-rendering="crispEdges"
        data-state={props.state}
        aria-hidden="true"
      >
        <path class="kw-state-ground" d={markGround} />
        {pixelGlyph(props.state)}
      </svg>
    );
  }
  return (
    <svg class="kw-state-glyph" viewBox="0 0 12 12" data-state={props.state} aria-hidden="true">
      {glyphOf(props.state)}
    </svg>
  );
}

// The pixel glyphs come from the shared mark art, so the native window draws the same marks.
function pixelGlyph(state: FeedState): JSX.Element {
  const glyph = pixelGlyphOf(state);
  return (
    <>
      <path fill-rule="evenodd" d={glyph.fill} />
      <Show when={glyph.cuts}>
        {(cuts) => (
          <g class="kw-state-ground">
            <For each={cuts()}>
              {([x, y]) => <rect class="kw-state-glyph-dot" x={x} y={y} width="1" height="1" />}
            </For>
          </g>
        )}
      </Show>
    </>
  );
}

function glyphOf(state: FeedState): JSX.Element {
  switch (state) {
    case "working":
      return (
        <>
          <circle class="kw-state-glyph-dot" cx="2.5" cy="6" r="1.3" />
          <circle class="kw-state-glyph-dot" cx="6" cy="6" r="1.3" />
          <circle class="kw-state-glyph-dot" cx="9.5" cy="6" r="1.3" />
        </>
      );
    case "needs-you":
      return (
        <>
          <circle cx="6" cy="6" r="5.5" />
          <path class="kw-state-glyph-cut" d="M6 3v3.4M6 8.6v.1" />
        </>
      );
    case "delivered":
      return (
        <>
          <circle cx="6" cy="6" r="5.5" />
          <path class="kw-state-glyph-cut" d="M3.4 6.2 5.2 8 8.7 4.2" />
        </>
      );
    case "replied":
      return <path class="kw-state-glyph-line" d="M1.5 2h9v6h-5l-2.5 2v-2h-1.5z" />;
    case "stopped":
      return (
        <>
          <rect x="0.8" y="0.8" width="10.4" height="10.4" rx="2" />
          <path class="kw-state-glyph-cut" d="M3.5 6h5" />
        </>
      );
    case "earned":
      return <path d="M6 .6 7.6 4.3l4 .3-3 2.6.9 3.9L6 9 2.5 11.1l.9-3.9-3-2.6 4-.3z" />;
  }
}
