import type { TickScheduler } from "@keywork-app/client";
import type { CreatureSummary, FeedItem, ServedRefusal } from "@keywork-app/protocol";
import { type Accessor, createMemo, createSignal, For, type JSX, onCleanup, Show } from "solid-js";
import { DrawBoundary } from "../chrome/draw-boundary.tsx";
import { KeyHint } from "../chrome/key-act.tsx";
import type { HostPort } from "../host/port.ts";
import type { Rect } from "../layout/index.ts";
import type { SteadPlaceBoard } from "../panes/stead/block/board.ts";
import { pageOnDesk } from "../surfaces/outside/across.ts";
import type { ScreenRect, SurfacesPort } from "../surfaces/port.ts";
import { type FeedKeys, feedFocusActionId, feedNeedsActionId } from "./actions.ts";
import { createFeedCast } from "./cast.ts";
import type { FeedItems } from "./index.ts";
import { FeedList, nothingNeedsHim } from "./list.tsx";
import { feedCopy, feedLook, foldedLine, needingLine } from "./look.ts";
import { needsHim } from "./order.ts";
import type { PagePoint } from "./stage.ts";
import "./feed.css";

export interface FeedColumnProps {
  feed: FeedItems;
  keys: FeedKeys;
  looked: boolean;
  reducedMotion: boolean;
  creatures(): Promise<readonly CreatureSummary[] | ServedRefusal>;
  nameOf?: ((creature: string) => string | undefined) | undefined;
  host?: Pick<HostPort, "surfaces"> | undefined;
  places?: SteadPlaceBoard | undefined;
  standsOut?: ((settingId: string) => boolean) | undefined;
  seat?: Rect | undefined;
  leader?: boolean | undefined;
  lead?: JSX.Element;
  chordsOf(action: string): readonly string[];
  say(words: string): void;
  tick?: TickScheduler | undefined;
  now?: (() => number) | undefined;
}

// The feed as a column: what needs him first and whole, then the rest by time, with what was put
// away below a fold. It stands wherever a surface gives it a column's room; given a seat, it
// stands there over the ground with no heading, and names its keys only while they are asked for.
export function FeedColumn(props: FeedColumnProps) {
  return (
    <DrawBoundary part="The feed" fallbackClass="kw-feed-column" seat={seated(props.seat)}>
      <Column {...props} />
    </DrawBoundary>
  );
}

function Column(props: FeedColumnProps) {
  const view = props.feed.view();
  const cast = createFeedCast({
    creatures: () => props.creatures(),
    nameOf: (creature) => props.nameOf?.(creature),
  });
  const consoleOnDesk = followConsole(props.host?.surfaces);
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const counted = createMemo(() =>
    Object.values(props.feed.store.folded()).reduce((sum, count) => sum + count, 0),
  );
  const needing = createMemo(() => view.items().filter(needsHim).length);
  const goToNeedingHim = (): void => {
    view.touched();
    if (props.feed.acts.goToNeedingHim() === undefined) props.say(nothingNeedsHim);
  };
  const onScreen = (onPage: Rect): ScreenRect | undefined => {
    const console = consoleOnDesk();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    return console === undefined ? undefined : pageOnDesk(console, viewport, onPage);
  };
  const comesFrom = (item: FeedItem): PagePoint | undefined => {
    if (item.creature === null) return undefined;
    const workshop = props.places?.onPage({ kind: "workshop", creature: item.creature });
    return workshop === undefined
      ? undefined
      : { x: workshop.x + workshop.width / 2, y: workshop.y + workshop.height / 2 };
  };
  const footLine = () =>
    props.keys.active()
      ? feedCopy.walkHint
      : idleHint(props.chordsOf(feedFocusActionId)[0], props.chordsOf(feedNeedsActionId)[0]);
  const footShown = (): boolean =>
    props.keys.active() ||
    props.leader === true ||
    (props.seat === undefined && feedLook.keysFoot === "always");

  return (
    <aside
      class="kw-feed-column"
      style={{ "--kw-feed-column-width": `${feedLook.columnWidthPx}px`, ...seated(props.seat) }}
      aria-label={feedCopy.feed}
      data-seated={props.seat === undefined ? undefined : ""}
      data-active={props.keys.active() ? "" : undefined}
      onPointerEnter={() => view.pointer(true)}
      onPointerLeave={() => view.pointer(false)}
    >
      <Show when={props.seat === undefined}>
        <header class="kw-feed-top">
          <h2 class="kw-feed-heading">{feedCopy.feed}</h2>
          <Show when={needing() > 0}>
            <button type="button" tabIndex={-1} class="kw-feed-needing" onClick={goToNeedingHim}>
              {needingLine(needing())}
            </button>
          </Show>
        </header>
      </Show>
      <div class="kw-feed-scroll">
        {props.lead}
        <FeedList
          feed={props.feed}
          view={view}
          items={view.items()}
          history={props.feed.store.history()}
          fold={
            props.feed.store.history().length === 0
              ? undefined
              : {
                  count: props.feed.store.history().length,
                  open: historyOpen(),
                  onToggle: () => setHistoryOpen((open) => !open),
                }
          }
          form="card"
          cast={cast}
          keys={props.keys}
          label={feedCopy.feed}
          looked={props.looked}
          reducedMotion={props.reducedMotion}
          say={props.say}
          chordsOf={props.chordsOf}
          onScreen={onScreen}
          comesFrom={comesFrom}
          standsOut={props.standsOut}
          tick={props.tick}
          now={props.now}
        />
        <Show when={view.items().length === 0 && props.feed.store.history().length === 0}>
          <p class="kw-feed-empty">{feedCopy.empty}</p>
        </Show>
        <Show when={historyOpen() && counted() > 0}>
          <p class="kw-feed-older">{foldedLine(counted())}</p>
        </Show>
      </div>
      <Show when={footShown()}>
        <p class="kw-feed-foot">
          <For each={footLine()}>
            {([word, ...keys]) => (
              <span>
                <For each={keys}>
                  {(key) => (
                    <>
                      <KeyHint>{key}</KeyHint>{" "}
                    </>
                  )}
                </For>
                {word}
              </span>
            )}
          </For>
        </p>
      </Show>
    </aside>
  );
}

function seated(seat: Rect | undefined): JSX.CSSProperties {
  if (seat === undefined) return {};
  return {
    left: `${seat.x}px`,
    top: `${seat.y}px`,
    width: `${seat.width}px`,
    height: `${seat.height}px`,
  };
}

function idleHint(focus: string | undefined, needs: string | undefined) {
  return [
    ...(focus === undefined ? [] : [["keys", focus] as const]),
    ...(needs === undefined ? [] : [["what needs you", needs] as const]),
  ];
}

function followConsole(surfaces: SurfacesPort | undefined): Accessor<ScreenRect | undefined> {
  const [console, setConsole] = createSignal<ScreenRect>();
  if (surfaces === undefined) return console;
  let followed = true;
  onCleanup(() => {
    followed = false;
  });
  onCleanup(surfaces.onDeskChanged((desk) => setConsole(desk.console)));
  void Promise.resolve()
    .then(() => surfaces.desk())
    .then(
      (desk) => {
        if (followed && console() === undefined) setConsole(desk.console);
      },
      () => undefined,
    );
  return console;
}
