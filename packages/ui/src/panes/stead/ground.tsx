import { type Accessor, createEffect, createSignal, Index, on, onCleanup } from "solid-js";
import { KeyHint } from "../../chrome/key-act.tsx";
import type { Rect } from "../../layout/index.ts";
import { isElement, isPageBody } from "../../surfaces/runtime/realm.ts";
import "./ground.css";

export interface TownGround {
  readonly room: Rect;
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
    setHeld(false);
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
  readonly key: string;
  readonly pressed?: boolean;
  onPress(): void;
}

interface TownHandProps {
  readonly room: Rect | undefined;
  readonly foot: number | undefined;
  readonly acts: readonly HandAct[];
}

export function TownHand(props: TownHandProps) {
  const position = () => {
    const room = props.room;
    if (!room) return;
    return {
      left: `${room.x}px`,
      top: `${props.foot ?? room.y + room.height}px`,
      width: `${room.width}px`,
    };
  };
  return (
    <fieldset
      class="kw-town-hand"
      aria-label="the town's controls"
      data-native-activation
      style={position()}
    >
      <div class="kw-town-hand-row">
        <Index each={props.acts}>
          {(act) => (
            <button
              type="button"
              aria-label={act().spoken}
              aria-keyshortcuts={shortcut(act().key)}
              aria-pressed={act().pressed}
              title={`${act().spoken} (${act().key})`}
              onClick={(event) => {
                event.stopPropagation();
                act().onPress();
              }}
            >
              <span>{act().label}</span>
              <KeyHint>{keyChip(act().key)}</KeyHint>
            </button>
          )}
        </Index>
      </div>
    </fieldset>
  );
}

interface ProjectActProps {
  readonly room: Rect;
  readonly building: Rect;
  readonly chord: string;
  onPress(): void;
}

export function ProjectAct(props: ProjectActProps) {
  const position = () => {
    const { room, building } = props;
    const right = building.x + building.width / 2 < room.x + room.width / 2;
    const x = right ? building.x + building.width + 7 : building.x - 7;
    const y = Math.max(room.y + 4, Math.min(room.y + room.height - 32, building.y + 4));
    return {
      left: `${x}px`,
      top: `${y}px`,
      transform: `translateX(clamp(${room.x + 4 - x}px, ${right ? "0px" : "-100%"}, calc(${room.x + room.width - x - 4}px - 100%)))`,
    };
  };
  return (
    <button
      type="button"
      class="kw-town-project"
      data-native-activation
      style={position()}
      aria-label="open project"
      aria-keyshortcuts={shortcut(props.chord)}
      title={`open project (${props.chord})`}
      onClick={(event) => {
        event.stopPropagation();
        props.onPress();
      }}
    >
      open project <KeyHint>{props.chord}</KeyHint>
    </button>
  );
}

function shortcut(chord: string): string | undefined {
  if (!chord) return;
  const names: Record<string, string> = {
    left: "ArrowLeft",
    right: "ArrowRight",
    up: "ArrowUp",
    down: "ArrowDown",
    ctrl: "Control",
    alt: "Alt",
    shift: "Shift",
    space: "Space",
    enter: "Enter",
    esc: "Escape",
  };
  return chord
    .split("+")
    .map((key) => names[key] ?? key)
    .join("+");
}

function keyChip(chord: string): string {
  if (chord === "left") return "←";
  if (chord === "right") return "→";
  return chord;
}
