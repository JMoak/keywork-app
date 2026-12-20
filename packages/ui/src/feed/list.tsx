import type { TickScheduler } from "@keywork-app/client";
import type { FeedItem } from "@keywork-app/protocol";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { chordsOfKey, formatChord } from "../keys/chord.ts";
import type { Rect } from "../layout/index.ts";
import { admitsAnswer, answersTakeKeys } from "../page/ask-card-guard.ts";
import { askingWhy, stopAskingWhy } from "../page/ask-card-why.ts";
import { frameTick } from "../shell/frame-tick.ts";
import { pageOnDesk } from "../surfaces/outside/across.ts";
import type { ScreenRect } from "../surfaces/port.ts";
import { isNode, observeSize, windowOf } from "../surfaces/runtime/realm.ts";
import { type FeedKeys, feedFocusActionId, feedNeedsActionId } from "./actions.ts";
import type { FeedActed } from "./acts.ts";
import type { FeedCast } from "./cast.ts";
import { commandsFor } from "./commands.ts";
import type { Entered, FeedView } from "./entering.ts";
import type { FeedItems } from "./index.ts";
import { commandFits, FeedItemView } from "./item.tsx";
import {
  type AnswerKey,
  answeredByKey,
  answerKeysOf,
  type FeedForm,
  feedCopy,
  feedLook,
  foldLabel,
  historyLine,
  olderLine,
  spokenOf,
} from "./look.ts";
import { needsHim } from "./order.ts";
import { watchWhatHeSees } from "./seen.ts";
import { createFeedStage, type PagePoint } from "./stage.ts";

export interface FeedFold {
  readonly count: number;
  readonly open: boolean;
  onToggle(): void;
}

export interface FeedViewport {
  readonly live?: readonly FeedItem[];
  readonly history: readonly FeedItem[];
  readonly fold: FeedFold | undefined;
  readonly start: number;
  readonly size: number;
  readonly pageSize?: number;
  cursor(id: string | undefined): void;
}

export interface FeedListProps {
  viewport?: FeedViewport | undefined;
  feed: FeedItems;
  view: FeedView;
  items: readonly FeedItem[];
  history?: readonly FeedItem[] | undefined;
  fold?: FeedFold | undefined;
  form: FeedForm;
  cast: FeedCast;
  keys?: FeedKeys | undefined;
  label: string;
  looked: boolean;
  reducedMotion: boolean;
  say(words: string): void;
  chordsOf?: ((action: string) => readonly string[]) | undefined;
  onScreen?: ((onPage: Rect, row: HTMLElement) => ScreenRect | undefined) | undefined;
  comesFrom?: ((item: FeedItem) => PagePoint | undefined) | undefined;
  standsOut?: ((settingId: string) => boolean) | undefined;
  tick?: TickScheduler | undefined;
  now?: (() => number) | undefined;
}

export const feedFoldId = "kw-feed-fold";
const feedMoreId = "kw-feed-more";

export const nothingNeedsHim = "nothing on the feed needs you";

// A list of feed items in one form, with its motion, its keys and its pointer ways. The surface
// it stands in says which items it shows and tells the view when the pointer is over it.
export function FeedList(props: FeedListProps) {
  let root: HTMLDivElement | undefined;
  let ghosts: HTMLDivElement | undefined;
  const acts = props.feed.acts;
  const [cursor, setCursor] = createSignal<string>();
  const [width, setWidth] = createSignal(0);
  const [clock, setClock] = createSignal(Date.now());
  const [polite, setPolite] = createSignal("");
  const [assertive, setAssertive] = createSignal("");
  let waitAnnounced = false;
  createEffect(() => {
    if (!answersTakeKeys() || !waitAnnounced) return;
    waitAnnounced = false;
    setPolite((line) => (line === feedCopy.aMoment ? "" : line));
  });
  const ticking = setInterval(() => setClock(Date.now()), feedLook.clockEveryMs);
  onCleanup(() => clearInterval(ticking));

  const fold = () => props.viewport?.fold ?? props.fold;
  const [historyLimit, setHistoryLimit] = createSignal<number>(feedLook.historyPageSize);
  const archive = () => (fold()?.open ? (props.viewport?.history ?? props.history ?? []) : []);
  const history = createMemo(() =>
    props.viewport ? archive() : archive().slice(0, historyLimit()),
  );
  const remaining = () => archive().length - history().length;
  const live = () => props.viewport?.live ?? props.items;
  const shown = createMemo(() => [...live(), ...history()]);
  const commandOf = commandsFor(live, props.feed.readAsks);
  const byId = createMemo(() => new Map(shown().map((item) => [item.id, item] as const)));
  const allIds = createMemo(() => live().map((item) => item.id), [], { equals: sameIds });
  const historyIds = createMemo(() => history().map((item) => item.id), [], { equals: sameIds });
  const walked = createMemo(() => [
    ...(props.viewport?.fold?.open ? [] : allIds()),
    ...(fold() === undefined ? [] : [feedFoldId]),
    ...historyIds(),
    ...(remaining() > 0 ? [feedMoreId] : []),
  ]);
  const active = (): boolean => props.keys?.active() === true;
  const placeOfCursor = createMemo<{ place: number } | undefined>((held) => {
    const at = walked().indexOf(cursor() ?? "");
    return at === -1 ? held : { place: at };
  });
  const current = createMemo(() => {
    const order = walked();
    return order[Math.min(placeOfCursor()?.place ?? 0, order.length - 1)];
  });
  const currentItem = (): FeedItem | undefined => byId().get(current() ?? "");
  createEffect(() => props.viewport?.cursor(active() ? current() : undefined));

  const onFold = () => active() && current() === feedFoldId;
  const visibleFold = () => (!props.viewport || onFold() ? fold() : undefined);
  const visible = (ids: string[], past: boolean): string[] => {
    const page = props.viewport;
    if (!page) return ids;
    if (past !== (page.fold?.open === true)) return [];
    return ids.slice(page.start, page.start + page.size - (onFold() ? 1 : 0));
  };
  const liveIds = createMemo(() => visible(allIds(), false), [], { equals: sameIds });
  const pastIds = createMemo(() => visible(historyIds(), true), [], { equals: sameIds });

  let flyers: HTMLDivElement | undefined;
  const flyerLayer = (): HTMLElement | undefined => {
    const page = root?.ownerDocument;
    if (page === undefined || flyers?.ownerDocument === page) return flyers;
    flyers?.remove();
    flyers = page.createElement("div");
    flyers.className = "kw-feed-list kw-feed-flyers";
    flyers.dataset.form = props.form;
    flyers.setAttribute("aria-hidden", "true");
    page.body.append(flyers);
    return flyers;
  };
  onCleanup(() => flyers?.remove());
  const stage = createFeedStage(
    { list: () => root, ghosts: () => ghosts, flyers: flyerLayer },
    {
      tick: props.tick ?? frameTick(),
      now: props.now ?? (() => performance.now()),
      reducedMotion: () => props.reducedMotion,
      moodOf: (item) => props.cast.who(item.creature)?.mood ?? "brisk",
      comesFrom: (item) => props.comesFrom?.(item),
    },
  );
  onCleanup(stage.dispose);
  onCleanup(
    props.view.onEnter((entered) => {
      stage.entered(entered);
      announce(entered);
      props.cast.reread(entered.map(({ item }) => item.creature));
    }),
  );
  onCleanup(props.view.onLeave((left) => stage.left(left)));
  createEffect(on([liveIds, pastIds], () => stage.laidOut(), { defer: true }));

  const seeing = watchWhatHeSees({
    looked: () => props.looked,
    itemOf: (id) => byId().get(id),
    seen: (item) => acts.seen(item),
  });
  createEffect(() => {
    shown();
    seeing.settle();
  });

  const announce = (entered: readonly Entered[]): void => {
    const told = entered.filter(({ why }) => why !== "line");
    const spoken = (items: readonly Entered[]): string =>
      items.map(({ item }) => spokenOf(item, props.cast.who(item.creature)?.name)).join(" ");
    const needing = told.filter(({ item }) => needsHim(item));
    const rest = told.filter(({ item }) => !needsHim(item));
    if (needing.length > 0) setAssertive(spoken(needing));
    if (rest.length > 0) setPolite(spoken(rest));
  };

  const said = (acted: FeedActed): void => {
    if (!acted.ok) props.say(acted.said);
  };
  const onScreen = (row: HTMLElement): ScreenRect => {
    const onPage = atRestOnPage(row);
    return props.onScreen?.(onPage, row) ?? onItsOwnWindow(onPage, row);
  };
  const press = (item: FeedItem, row: HTMLElement): void => {
    props.view.touched();
    const from = { rect: onScreen(row), on: windowOf(row) };
    void acts.press(item, from).then(said);
  };
  let answeredAt: { id: string; place: number } | undefined;
  const answer = (item: FeedItem, key: AnswerKey, by: "key" | "pointer"): void => {
    props.view.touched();
    if (key.gives === "back") {
      if (item.needs?.kind === "ask") stopAskingWhy(item.needs.callId);
      return;
    }
    if (props.form === "row" && commandOf(item)) {
      const row = rowOf(item.id);
      if (!row?.hasAttribute("data-keys") || !commandFits(row)) return;
    }
    if (!admitsAnswer(by)) {
      if (by === "key" && !waitAnnounced) {
        waitAnnounced = true;
        setPolite(feedCopy.aMoment);
      }
      return;
    }
    if (by === "key" && (key.gives.kind !== "ask" || key.gives.pick !== "deny" || key.gives.reason))
      answeredAt = { id: item.id, place: live().findIndex((row) => row.id === item.id) };
    void acts.answer(item, key.gives, by).then((words) => {
      if (words !== undefined) props.say(words);
    });
  };
  const quiet = (item: FeedItem): void => {
    props.view.touched();
    void (item.quietedAt === null ? acts.quiet(item) : acts.unquiet(item)).then(said);
  };
  const putAway = (item: FeedItem): void => {
    props.view.touched();
    void acts.putAway(item).then(said);
  };
  const undo = (): void => {
    props.view.touched();
    void acts.undoTakeIn().then(said);
  };
  const keysOf = (item: FeedItem): readonly AnswerKey[] =>
    answerKeysOf(item, whyAsked(item), commandOf(item));
  const whyAsked = (item: FeedItem): boolean =>
    item.needs?.kind === "ask" && askingWhy(item.needs.callId);
  const isHistory = (id: string): boolean => historyIds().includes(id);

  const rowOf = (id: string): HTMLElement | undefined =>
    root?.querySelector<HTMLElement>(`[data-item="${cssEscaped(id)}"]:not([data-ghost])`) ??
    undefined;
  const standOn = (id: string | undefined): void => {
    if (id === undefined) return;
    answeredAt = undefined;
    setCursor(id);
    const row =
      id === feedFoldId || id === feedMoreId
        ? root?.querySelector<HTMLElement>(`#${id}`)
        : rowOf(id);
    row?.scrollIntoView?.({ block: "nearest" });
  };
  createEffect(() => {
    const rows = live();
    if (!active()) {
      answeredAt = undefined;
      return;
    }
    if (!answeredAt) return;
    const waiting = rows.filter(needsHim);
    if (waiting.some((item) => item.id === answeredAt?.id)) return;
    const next = waiting[Math.min(answeredAt.place, waiting.length - 1)];
    answeredAt = undefined;
    if (next) standOn(next.id);
  });
  const step = (by: number): void => {
    const order = walked();
    const at = order.indexOf(current() ?? "");
    standOn(order[Math.min(Math.max(0, at + by), order.length - 1)]);
  };
  const page = (direction: -1 | 1): void => {
    const viewport = props.viewport;
    if (!viewport) {
      step(direction * visibleCount(root));
      return;
    }
    const rows = viewport.fold?.open ? historyIds() : allIds();
    const at = rows.indexOf(current() ?? "");
    if (at < 0) {
      step(direction);
      return;
    }
    const by = viewport.pageSize ?? viewport.size;
    standOn(rows[Math.min(Math.max(0, at + by * direction), rows.length - 1)]);
  };
  const showMore = (): void => {
    const firstNew = historyIds().length;
    setHistoryLimit((limit) => limit + feedLook.historyPageSize);
    if (active()) standOn(historyIds()[firstNew]);
  };
  const enter = (): void => {
    const at = current();
    if (at === feedMoreId) {
      showMore();
      return;
    }
    if (at === feedFoldId) {
      fold()?.onToggle();
      return;
    }
    const item = currentItem();
    const row = item === undefined ? undefined : rowOf(item.id);
    if (item === undefined || row === undefined) return;
    if (isHistory(item.id) && item.state === "needs-you") return;
    stage.gives(item.id);
    press(item, row);
  };
  const onCurrent = (act: (item: FeedItem) => void) => (): void => {
    const item = currentItem();
    if (item !== undefined && !isHistory(item.id)) act(item);
  };
  const goToNeedingHim = (): void => {
    const item = acts.goToNeedingHim();
    if (item === undefined) props.say(nothingNeedsHim);
  };
  const keyed: Readonly<Record<string, () => void>> = {
    j: () => step(1),
    ArrowDown: () => step(1),
    k: () => step(-1),
    ArrowUp: () => step(-1),
    PageUp: () => page(-1),
    PageDown: () => page(1),
    Home: () => standOn(walked()[0]),
    End: () => standOn(walked().at(-1)),
    Enter: enter,
    q: onCurrent(quiet),
    x: onCurrent(putAway),
    Delete: onCurrent(putAway),
    u: undo,
    Escape: () => {
      if (props.viewport?.fold?.open) props.viewport.fold.onToggle();
      else props.keys?.leave();
    },
  };
  const chordIs = (event: KeyboardEvent, action: string): boolean => {
    const bound = props.chordsOf?.(action) ?? [];
    return chordsOfKey(event).some((chord) => bound.includes(formatChord(chord)));
  };
  const actFor = (event: KeyboardEvent): (() => void) | undefined => {
    if (chordIs(event, feedNeedsActionId)) return goToNeedingHim;
    if (chordIs(event, feedFocusActionId)) return () => props.keys?.leave();
    if (event.ctrlKey || event.altKey || event.metaKey) return undefined;
    const item = currentItem();
    const answered =
      item === undefined || isHistory(item.id) ? undefined : answeredByKey(keysOf(item), event.key);
    if (item !== undefined && answered !== undefined)
      return () => {
        if (!event.repeat) answer(item, answered, "key");
      };
    return keyed[event.key];
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    const claim = (act: () => void): void => {
      event.preventDefault();
      event.stopPropagation();
      props.view.touched();
      act();
    };
    const act = actFor(event);
    if (act !== undefined) claim(act);
  };

  createEffect(
    on(active, (now) => {
      if (!now || root === undefined) return;
      standOn(props.keys?.at() ?? current());
      if (!root.contains(root.ownerDocument.activeElement)) root.focus({ preventScroll: true });
    }),
  );
  createEffect(
    on(
      () => props.keys?.at(),
      (at) => {
        if (active() && at !== undefined) standOn(at);
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      acts.wentTo,
      (id) => {
        if (id === undefined || !byId().has(id)) return;
        if (props.viewport?.fold?.open) props.viewport.fold.onToggle();
        props.keys?.enter(id);
      },
      { defer: true },
    ),
  );
  onMount(() => {
    if (root === undefined) return;
    const list = root;
    setWidth(list.clientWidth);
    onCleanup(
      observeSize(list, () => {
        setWidth(list.clientWidth);
        stage.laidOut();
      }),
    );
  });

  const row = (id: string, history: boolean): JSX.Element => {
    const item = createMemo<FeedItem | undefined>((held) => byId().get(id) ?? held);
    let release: (() => void) | undefined;
    onCleanup(() => release?.());
    return (
      <Show when={item()}>
        {(held) => (
          <FeedItemView
            item={held()}
            command={commandOf(held())}
            form={history ? "row" : props.form}
            who={props.cast.who(held().creature)}
            now={clock()}
            optionId={optionIdOf(id)}
            cursor={active() && current() === id}
            undoable={acts.undoable()?.item === id}
            askingWhy={whyAsked(held())}
            shortChip={width() < feedLook.shortChipBelowPx}
            history={history}
            standsOut={props.standsOut}
            held={(element) => {
              const letGo = stage.hold(id, element);
              const unwatch = seeing.watch(id, element);
              release = () => {
                letGo();
                unwatch();
              };
            }}
            onPressing={(down) => (down ? stage.pressed(id) : stage.released(id))}
            onPress={(element) => press(held(), element)}
            onAnswer={(key) => answer(held(), key, "pointer")}
            onUndo={undo}
            onQuiet={() => quiet(held())}
            onPutAway={() => putAway(held())}
          />
        )}
      </Show>
    );
  };

  return (
    <div
      class="kw-feed-list"
      data-form={props.form}
      data-active={active() ? "" : undefined}
      style={{ "--kw-feed-row-gap": `${feedLook.rowGapPx}px` }}
    >
      <div
        ref={root}
        class="kw-feed-items"
        role="listbox"
        tabIndex={-1}
        aria-label={props.label}
        aria-activedescendant={
          active() && current() !== undefined ? optionIdOf(current() ?? "") : undefined
        }
        data-keys-owned
        onKeyDown={onKeyDown}
        onPointerDown={() => props.view.touched()}
        onWheel={() => props.view.touched()}
        onMouseDown={(event) => event.preventDefault()}
        onFocusOut={(event) => {
          const next = event.relatedTarget;
          if (active() && !(isNode(next) && event.currentTarget.contains(next))) {
            props.keys?.leftFor(next);
          }
        }}
      >
        <For each={liveIds()}>{(id) => row(id, false)}</For>
        <Show when={visibleFold()}>
          {(fold) => (
            <button
              type="button"
              tabIndex={-1}
              id={feedFoldId}
              class="kw-feed-fold"
              role="option"
              aria-selected={active() && current() === feedFoldId}
              aria-label={foldLabel(fold().count, fold().open, remaining())}
              data-cursor={active() && current() === feedFoldId ? "" : undefined}
              onClick={() => fold().onToggle()}
            >
              {historyLine(fold().count, remaining())}
            </button>
          )}
        </Show>
        <For each={pastIds()}>{(id) => row(id, true)}</For>
        <Show when={remaining() > 0}>
          <button
            type="button"
            tabIndex={-1}
            id={feedMoreId}
            class="kw-feed-fold"
            role="option"
            aria-selected={active() && current() === feedMoreId}
            data-cursor={active() && current() === feedMoreId ? "" : undefined}
            onClick={showMore}
          >
            {olderLine(remaining())}
          </button>
        </Show>
      </div>
      <div ref={ghosts} class="kw-feed-ghosts" aria-hidden="true" />
      <p class="kw-feed-spoken" aria-live="polite">
        {polite()}
      </p>
      <p class="kw-feed-spoken" aria-live="assertive">
        {assertive()}
      </p>
    </div>
  );
}

export function optionIdOf(id: string): string {
  if (id === feedFoldId || id === feedMoreId) return id;
  return `kw-feed-item-${id.replace(/[^\w-]/g, "_")}`;
}

// Where the row rests on its page, whatever small move or give it is drawn in at this moment.
function atRestOnPage(row: HTMLElement): Rect {
  const drawn = row.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = row;
  return {
    x: drawn.left + (drawn.width - width) / 2,
    y: drawn.top + (drawn.height - height) / 2,
    width,
    height,
  };
}

function onItsOwnWindow(onPage: Rect, row: HTMLElement): ScreenRect {
  const realm = windowOf(row);
  const frame = {
    x: realm.screenX,
    y: realm.screenY,
    width: realm.outerWidth,
    height: realm.outerHeight,
  };
  return pageOnDesk(frame, { width: realm.innerWidth, height: realm.innerHeight }, onPage);
}

function visibleCount(list: HTMLElement | undefined): number {
  if (!list) return 1;
  const scroll = list.closest(".kw-feed-scroll");
  if (!scroll) return Math.max(1, list.childElementCount);
  const bounds = scroll.getBoundingClientRect();
  let count = 0;
  for (const row of list.children) {
    const box = row.getBoundingClientRect();
    if (box.top >= bounds.bottom) break;
    if (box.top >= bounds.top && box.bottom <= bounds.bottom) count++;
  }
  return Math.max(1, count);
}

function cssEscaped(id: string): string {
  return id.replace(/["\\]/g, "\\$&");
}

function sameIds(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => id === other[at]);
}
