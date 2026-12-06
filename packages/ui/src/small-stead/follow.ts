import { type Accessor, createEffect, createMemo, on, onCleanup, untrack } from "solid-js";
import type { FeedItems } from "../feed/index.ts";
import type { Rect } from "../layout/index.ts";
import {
  type BlockWorldControls,
  type StageFit,
  type StageFraming,
  siteAt,
} from "../panes/stead/block/block-world.tsx";
import { focusOf, sameFocus, type TownFocus } from "./focus.ts";
import { smallSteadView } from "./picks.ts";
import type { PanelTown } from "./town.ts";
import { createTownView } from "./town-view.ts";

export interface FollowSeams {
  readonly feed: Accessor<FeedItems | undefined>;
  readonly town: PanelTown;
  readonly controls: Accessor<BlockWorldControls | undefined>;
  readonly chosen: Accessor<string | undefined>;
  readonly pointerOver: Accessor<boolean>;
}

export interface FollowedView {
  readonly framing: Accessor<(fit: StageFit) => StageFraming>;
  reveal(at: Rect): void;
  walkedTo(at: Rect | undefined): void;
}

// The view of a town too big for the panel rests on what matters most there and glides to it
// when that changes: never while his pointer is over the panel, and not twice within a few
// seconds. What he asks to see, a pointer at the edge pressed or a place walked to by key, comes
// into view at once.
export function followWhatMatters(seams: FollowSeams): FollowedView {
  const view = createTownView({ places: () => seams.controls()?.townOnStage() ?? [] });
  createEffect(() => {
    seams.controls()?.townOnStage();
    untrack(view.settle);
  });
  const focus = createMemo(
    () =>
      focusOf({
        items: seams.feed()?.store.items() ?? [],
        chosen: seams.chosen(),
        hasBuilding: (creature, directory) =>
          siteAt(seams.town.sites(), { kind: "project", creature, directory }) !== undefined,
      }),
    undefined,
    { equals: sameFocus },
  );
  const rectOf = (target: TownFocus): Rect | undefined => {
    const controls = seams.controls();
    if (controls === undefined) return undefined;
    if (target.kind === "place") return controls.onStage(target.place);
    return (
      controls.figureOnStage(target.creature) ??
      controls.onStage({ kind: "workshop", creature: target.creature })
    );
  };

  let placed = false;
  let owed = false;
  let lastMovedAt = Number.NEGATIVE_INFINITY;
  let later: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(later));

  const moved = (shown: boolean): void => {
    if (shown) lastMovedAt = Date.now();
  };
  const focusNow = (): Rect | undefined => {
    const target = focus();
    return target === undefined ? undefined : rectOf(target);
  };
  const follow = (): void => {
    clearTimeout(later);
    owed = false;
    if (!placed) return;
    if (seams.pointerOver()) {
      owed = true;
      return;
    }
    const wait = lastMovedAt + smallSteadView.glidesAtMostEveryMs - Date.now();
    if (wait > 0) {
      later = setTimeout(follow, wait);
      return;
    }
    const at = untrack(focusNow);
    if (at !== undefined) moved(view.show(at, smallSteadView.glideMs));
  };

  createEffect(() => {
    if (placed) return;
    const controls = seams.controls();
    if (controls === undefined || controls.townOnStage().length === 0) return;
    placed = true;
    const at = untrack(focusNow);
    if (at !== undefined) view.show(at, 0);
  });
  createEffect(on(focus, follow, { defer: true }));
  createEffect(
    on(
      seams.pointerOver,
      (over) => {
        if (!over && owed) follow();
      },
      { defer: true },
    ),
  );

  return {
    framing: view.framing,
    reveal: (at) => moved(view.show(at, smallSteadView.glideMs)),
    walkedTo: (at) => {
      if (at !== undefined) moved(view.show(at, smallSteadView.walkGlideMs));
    },
  };
}
