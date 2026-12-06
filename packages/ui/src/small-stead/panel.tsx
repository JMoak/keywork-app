import type { Hit } from "@keywork-app/habitat/block";
import type { SteadPlace } from "@keywork-app/protocol";
import { createSignal, type JSX, onCleanup, Show } from "solid-js";
import { advanceDrag, type DragState, idleDrag } from "../companion/drag.ts";
import type { Rect } from "../layout/index.ts";
import {
  BlockWorld,
  type BlockWorldControls,
  type StageFit,
  type StageFraming,
} from "../panes/stead/block/block-world.tsx";
import { pressedOn } from "../panes/stead/block/press.ts";
import type { FigureMoves } from "./figure-moves.ts";
import { smallSteadPicks, smallSteadRows, smallSteadTimes } from "./picks.ts";
import type { PanelTownProps } from "./town.ts";
import "./small-stead.css";

export type PanelStop = SteadPlace | "forward";

export interface PanelProps {
  readonly town: PanelTownProps;
  readonly framing: (fit: StageFit) => StageFraming;
  readonly figureMoves?: FigureMoves | undefined;
  readonly hidden: boolean;
  readonly rowsShown: number;
  readonly dimmed: boolean;
  readonly holdsKeyboard: boolean;
  readonly selected: PanelStop | undefined;
  readonly controls: BlockWorldControls | undefined;
  readonly rows: JSX.Element;
  readonly overTown?: JSX.Element;
  readonly line?: JSX.Element;
  onControls(controls: BlockWorldControls): void;
  onPress(place: SteadPlace, rect: Rect | undefined): void;
  onDrag(dx: number, dy: number): void;
  onDragEnd(): void;
  onTwoSizes(): void;
  onForward(): void;
  onMenu?(at: { x: number; y: number }): void;
  onPointer(over: boolean): void;
}

// The small stead's face: the whole town and a few rows below it. The town is dragged to move the
// panel, a place in it is pressed, and a double press on its ground switches between the two
// sizes. The corner that brings the stead forward shows while his pointer is over the panel or the
// panel has the keyboard.
export function SmallSteadPanel(props: PanelProps) {
  let town: HTMLDivElement | undefined;
  let drag: DragState = idleDrag;
  let dragged = false;
  const [pointerOver, setPointerOver] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const pointer = (over: boolean): void => {
    setPointerOver(over);
    props.onPointer(over);
  };
  let hovered: Hit | undefined;
  let lastGroundPress = Number.NEGATIVE_INFINITY;
  let holdingTheCorner: ReturnType<typeof setTimeout> | undefined;
  let heldTheCorner = false;
  const letGoOfTheCorner = (): void => {
    clearTimeout(holdingTheCorner);
    holdingTheCorner = undefined;
  };
  onCleanup(letGoOfTheCorner);

  const step = (input: Parameters<typeof advanceDrag>[1]): void => {
    const next = advanceDrag(drag, input);
    drag = next.state;
    for (const effect of next.effects) {
      if (effect.kind === "drag") {
        dragged = true;
        setDragging(true);
        props.onDrag(effect.dx, effect.dy);
      } else if (effect.kind === "dragEnd") {
        setDragging(false);
        props.onDragEnd();
      }
    }
  };
  let letGo = (): void => undefined;
  const followThePointer = (): void => {
    letGo();
    const realm = town?.ownerDocument.defaultView ?? window;
    const move = (event: PointerEvent) =>
      step({ type: "move", x: event.screenX, y: event.screenY, t: event.timeStamp });
    const up = (event: PointerEvent) => {
      step(event.type === "pointerup" ? { type: "up", t: event.timeStamp } : { type: "cancel" });
      letGo();
    };
    realm.addEventListener("pointermove", move);
    realm.addEventListener("pointerup", up);
    realm.addEventListener("pointercancel", up);
    letGo = () => {
      realm.removeEventListener("pointermove", move);
      realm.removeEventListener("pointerup", up);
      realm.removeEventListener("pointercancel", up);
      letGo = () => undefined;
    };
  };
  onCleanup(() => letGo());

  const rectOf = (hit: Hit): Rect | undefined => {
    const controls = props.controls;
    const stage = town?.querySelector(".kw-stead-block")?.getBoundingClientRect();
    if (controls === undefined || stage === undefined) return undefined;
    const within =
      hit.target.kind === "creature"
        ? controls.figureOnStage(hit.target.creature)
        : placeOf(hit) === undefined
          ? undefined
          : controls.onStage(placeOf(hit) as SteadPlace);
    return within === undefined
      ? undefined
      : { ...within, x: within.x + stage.left, y: within.y + stage.top };
  };

  const picked = (hit: Hit): void => {
    if (dragged) return;
    const place = placeOf(hit);
    if (place !== undefined) props.onPress(place, rectOf(hit));
  };

  const pressedTheGround = (event: MouseEvent): void => {
    if (dragged || hovered !== undefined) return;
    if (event.timeStamp - lastGroundPress <= smallSteadTimes.doublePressMs) {
      lastGroundPress = Number.NEGATIVE_INFINITY;
      props.onTwoSizes();
    } else lastGroundPress = event.timeStamp;
  };

  const townHeight = (): string =>
    `calc(100% - ${smallSteadRows.above + smallSteadRows.countRoom + props.rowsShown * (smallSteadRows.height + smallSteadRows.gap)}px)`;

  return (
    <div
      class="kw-small-stead"
      data-dimmed={props.dimmed ? "" : undefined}
      data-keys={props.holdsKeyboard ? "" : undefined}
      data-over={pointerOver() ? "" : undefined}
      style={{ "--kw-small-stead-wash": String(smallSteadPicks.dimWash) }}
      onPointerEnter={() => pointer(true)}
      onPointerLeave={() => pointer(false)}
    >
      <div
        class="kw-small-stead-town"
        role="application"
        aria-label="the town: drag it to move the panel; a double press on its ground, or + and -, changes its size"
        ref={town}
        data-dragging={dragging() ? "" : undefined}
        style={{ height: townHeight() }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragged = false;
          step({ type: "down", x: event.screenX, y: event.screenY, t: event.timeStamp });
          followThePointer();
        }}
        onClick={pressedTheGround}
        onKeyDown={(event) => {
          if (event.key !== "+" && event.key !== "-") return;
          event.preventDefault();
          props.onTwoSizes();
        }}
      >
        <BlockWorld
          {...props.town}
          focused={false}
          hidden={props.hidden}
          eye={smallSteadPicks.eye}
          label="the town; a creature or a building opens its latest work"
          framing={props.framing}
          figureMoves={props.figureMoves}
          idleStepMs={smallSteadTimes.idleStepMs}
          onControls={props.onControls}
          onHover={(hit) => {
            hovered = hit;
          }}
          onPick={picked}
        >
          <Show when={selectedRect(props.selected, props.controls)}>
            {(rect) => (
              <span
                class="kw-small-stead-selected"
                aria-hidden="true"
                style={{
                  left: `${rect().x}px`,
                  top: `${rect().y}px`,
                  width: `${rect().width}px`,
                  height: `${rect().height}px`,
                }}
              />
            )}
          </Show>
          {props.overTown}
        </BlockWorld>
      </div>
      {props.rows}
      {props.line}
      <button
        type="button"
        class="kw-small-stead-forward"
        data-selected={props.selected === "forward" ? "" : undefined}
        aria-label="Bring the stead forward"
        title="Bring the stead forward; hold for the panel's menu"
        tabIndex={-1}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const corner = event.currentTarget.getBoundingClientRect();
          holdingTheCorner = setTimeout(() => {
            holdingTheCorner = undefined;
            heldTheCorner = true;
            props.onMenu?.({ x: Math.round(corner.left), y: Math.round(corner.bottom) });
          }, smallSteadTimes.holdForMenuMs);
        }}
        onPointerUp={letGoOfTheCorner}
        onPointerLeave={letGoOfTheCorner}
        onClick={() => {
          if (heldTheCorner) heldTheCorner = false;
          else props.onForward();
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 11.5 11.5 4.5 M7.5 4.5 H11.5 V8.5" />
        </svg>
      </button>
      <div class="kw-small-stead-wash" aria-hidden="true" />
    </div>
  );
}

function placeOf(hit: Hit): SteadPlace | undefined {
  return pressedOn(hit)?.place;
}

function selectedRect(
  selected: PanelStop | undefined,
  controls: BlockWorldControls | undefined,
): Rect | undefined {
  if (selected === undefined || selected === "forward" || controls === undefined) return undefined;
  return controls.onStage(selected);
}
