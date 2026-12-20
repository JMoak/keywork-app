import type { FeedItem } from "@keywork-app/protocol";
import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js";
import { DrawBoundary } from "../chrome/draw-boundary.tsx";
import type { Rect } from "../layout/index.ts";
import type { ShellSeams } from "../panes/registry.ts";
import { reducedMotionActive, reducedMotionQuery, watchMedia } from "../panes/stead/painter.ts";
import type { ScreenRect } from "../surfaces/port.ts";
import { createFeedKeys, type FeedKeys } from "./actions.ts";
import { createFeedCast } from "./cast.ts";
import type { FeedItems, FeedView } from "./index.ts";
import { FeedList, type FeedViewport } from "./list.tsx";
import { feedCopy } from "./look.ts";
import type { PagePoint } from "./stage.ts";
import "./feed.css";

export interface FeedRowsProps {
  viewport?: FeedViewport | undefined;
  shell: ShellSeams;
  // The surface's own view of the feed, when something beside the rows follows the same one.
  view?: FeedView | undefined;
  most: number;
  onMore?: ((more: number) => void) | undefined;
  looked?: boolean | undefined;
  keys?: FeedKeys | undefined;
  chordsOf?: ((action: string) => readonly string[]) | undefined;
  say?: ((words: string) => void) | undefined;
  onScreen?: ((onPage: Rect, row: HTMLElement) => ScreenRect | undefined) | undefined;
  comesFrom?: ((item: FeedItem) => PagePoint | undefined) | undefined;
  standsOut?: ((settingId: string) => boolean) | undefined;
}

// The feed as a few one-line rows, for a small panel: the first `most` items in the feed's
// order, with `onMore` told how many more there are whenever that changes.
export function FeedRows(props: FeedRowsProps) {
  return (
    <DrawBoundary part="The feed">
      <Show when={props.shell.feedItems} keyed>
        {(feed) => <Rows {...props} feed={feed} />}
      </Show>
    </DrawBoundary>
  );
}

function Rows(props: FeedRowsProps & { feed: FeedItems }) {
  const view = props.view ?? props.feed.view();
  const home = (): Pick<ShellSeams, "client"> => props.shell.steadHome?.shell ?? props.shell;
  const cast = createFeedCast({
    creatures: () => home().client.creatures(),
    nameOf: (creature) => props.shell.creatureNames?.nameOf(creature),
  });
  const ownKeys = createFeedKeys();
  const [pointerOver, setPointerOver] = createSignal(false);
  const [reduced, setReduced] = createSignal(reducedMotionActive());
  onCleanup(watchMedia(reducedMotionQuery, () => setReduced(reducedMotionActive())));
  const most = (): number => Math.max(0, Math.floor(props.most));
  const shown = createMemo(() => view.items().slice(0, most()));
  const more = createMemo(() => Math.max(0, view.items().length - most()));
  createEffect(() => props.onMore?.(more()));
  const over = (now: boolean): void => {
    setPointerOver(now);
    view.pointer(now);
  };

  return (
    <div class="kw-feed-rows" onPointerEnter={() => over(true)} onPointerLeave={() => over(false)}>
      <FeedList
        feed={props.feed}
        view={view}
        items={props.viewport ? view.items() : shown()}
        viewport={props.viewport}
        form="row"
        cast={cast}
        keys={props.keys ?? ownKeys}
        label={feedCopy.feed}
        looked={props.looked ?? pointerOver()}
        reducedMotion={reduced()}
        say={(words) => props.say?.(words)}
        chordsOf={props.chordsOf}
        onScreen={props.onScreen}
        comesFrom={props.comesFrom}
        standsOut={props.standsOut}
      />
    </div>
  );
}
