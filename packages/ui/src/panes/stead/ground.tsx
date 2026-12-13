import { type Accessor, createEffect, createSignal, Index, on, onCleanup, Show } from "solid-js";
import type { Rect } from "../../layout/index.ts";
import { isElement, isPageBody } from "../../surfaces/runtime/realm.ts";
import type { StageFit, StageFraming } from "./block/block-world.tsx";
import "./ground.css";

// The town standing as the ground of the whole console: the room it has to itself beside the
// conversation and the feed, whether the leader key is held, and the way to everything else.
export interface TownGround {
  readonly room: Rect;
  readonly leader: boolean;
  more(): void;
}

// The largest whole scale at which the town fits its room, drawn in the middle of that room
// however large the stage around it is.
export function framedIn(room: Rect): (fit: StageFit) => StageFraming {
  return (fit) => {
    const across = (room.width * fit.dpr) / fit.extent.width;
    const down = (room.height * fit.dpr) / fit.extent.height;
    const scale = Math.max(1, Math.floor(Math.min(across, down)));
    const toArt = fit.dpr / scale;
    return {
      scale,
      offset: {
        x: Math.round((room.x + room.width / 2 - fit.width / 2) * toArt),
        y: Math.round((room.y + room.height / 2 - fit.height / 2) * toArt),
      },
      gliding: false,
    };
  };
}

export function sameRoom(one: Rect | undefined, other: Rect | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;
  return (
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}

// Whether the town holds the keyboard by his own act: it is the pane with the keyboard, and a key
// brought it there or has been pressed in it since. Being the only pane, or the first one when
// the stead opens, is not his act, so at rest it never holds them.
export function createKeysHeld(
  focused: Accessor<boolean>,
  within: () => Element | undefined,
  page: Document = document,
): Accessor<boolean> {
  const [held, setHeld] = createSignal(false);
  let lastHand: "key" | "pointer" | undefined;
  const pressedAKey = (event: KeyboardEvent): void => {
    lastHand = "key";
    const target = event.target;
    if (!focused() || !isElement(target)) return;
    if (within()?.contains(target) === true || isPageBody(target)) setHeld(true);
  };
  const pressedThePointer = (): void => {
    lastHand = "pointer";
  };
  createEffect(on(focused, (now) => setHeld(now && lastHand === "key")));
  page.addEventListener("keydown", pressedAKey, true);
  page.addEventListener("pointerdown", pressedThePointer, true);
  onCleanup(() => {
    page.removeEventListener("keydown", pressedAKey, true);
    page.removeEventListener("pointerdown", pressedThePointer, true);
  });
  return held;
}

// Whether a point on the town's pane is on the town: its room, and the band its controls stand in
// below it. The pane spans the whole ground, so pointing at the sky beside the town is not this.
export function pointsAtTheTown(room: Rect, x: number, y: number, band: number): boolean {
  return x >= room.x && x <= room.x + room.width && y >= room.y && y <= room.y + room.height + band;
}

export interface HandAct {
  readonly label: string;
  readonly spoken: string;
  readonly icon?: "isometric" | "turn";
  readonly setting?: "height" | "angle";
  readonly key?: string | undefined;
  readonly pressed?: boolean | undefined;
  readonly group: "look" | "town" | "more";
  onPress(): void;
}

export interface TownHandProps {
  readonly room: Rect;
  readonly acts: readonly HandAct[];
  readonly keysShown: boolean;
  readonly band: number;
}

// The town's controls, standing on the town: they show while it is pointed at, while it holds
// the keyboard by his act, or with the leader key, and never at rest.
export function TownHand(props: TownHandProps) {
  return (
    <fieldset
      class="kw-town-hand"
      aria-label="the town's controls"
      data-native-activation
      data-keys={props.keysShown ? "" : undefined}
      data-narrow={props.room.width < 620 ? "" : undefined}
      style={{
        left: `${props.room.x}px`,
        top: `${props.room.y + props.room.height + props.band}px`,
        width: `${props.room.width}px`,
      }}
    >
      <HandRow acts={props.acts.filter((act) => act.group === "look")} />
      <HandRow acts={props.acts.filter((act) => act.group !== "look")} />
    </fieldset>
  );
}

function HandRow(props: Pick<TownHandProps, "acts">) {
  return (
    <div class="kw-town-hand-row">
      <Index each={props.acts}>
        {(act, at) => (
          <button
            type="button"
            aria-label={act().spoken}
            aria-pressed={act().pressed}
            title={act().key ? `${act().spoken} (${act().key})` : act().spoken}
            data-icon={act().icon}
            data-setting={act().setting}
            data-starts={at > 0 && props.acts[at - 1]?.group !== act().group ? "" : undefined}
            onClick={(event) => {
              event.stopPropagation();
              act().onPress();
            }}
          >
            <Show when={act().icon === "isometric"}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M10 1.5 18 6v8l-8 4.5L2 14V6zM2 6l8 4.5L18 6m-8 4.5v8" />
              </svg>
            </Show>
            {act().label}
            <Show when={act().key && act().icon !== "turn"}>
              <kbd>{act().key}</kbd>
            </Show>
          </button>
        )}
      </Index>
    </div>
  );
}
