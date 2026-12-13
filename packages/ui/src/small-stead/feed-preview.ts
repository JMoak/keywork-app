import type { FeedItem } from "@keywork-app/protocol";
import {
  type Accessor,
  batch,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import type { FeedKeys } from "../feed/actions.ts";
import type { PressedFrom } from "../feed/acts.ts";
import type { FeedItems, FeedView } from "../feed/index.ts";
import { type FeedViewport, feedFoldId } from "../feed/list.tsx";
import { feedLook, stateWords } from "../feed/look.ts";
import { onTheFeed, openable } from "../feed/order.ts";
import {
  feedBackToken,
  feedClearToken,
  feedCommandsToken,
  feedOpenToken,
  feedSearchToken,
  feedTownToken,
  hasResult,
  nativeFeedFrame,
  nativeFeedPageSize,
  nativeFeedScene,
} from "./native-feed.ts";
import { resultThings } from "./native-feed-detail.ts";
import type { ResultReader } from "./native-result.ts";
import type { PreviewPress, SmallSteadPort } from "./port.ts";
import { createResultWindow } from "./result-preview.ts";
import type { PanelTownProps } from "./town.ts";
import { createTownPreview } from "./town-preview.ts";

interface PreviewSeams {
  readonly port: Pick<
    SmallSteadPort,
    "previewFeed" | "onPreviewPress" | "keyboard" | "previewResult" | "onResultPress"
  >;
  readonly reader?: ResultReader;
  readonly town?: Accessor<PanelTownProps>;
  readonly feed: Accessor<FeedItems | undefined>;
  readonly view: Accessor<FeedView | undefined>;
  readonly shown: Accessor<boolean>;
  readonly typing: Accessor<boolean>;
  readonly size: Accessor<number>;
  readonly keys: FeedKeys;
  readonly from: Accessor<PressedFrom | undefined>;
  readonly portrait: Parameters<typeof nativeFeedFrame>[1];
  readonly colors: Accessor<Parameters<typeof nativeFeedFrame>[2]>;
  openCommands?: (() => void) | undefined;
  say(words: string): void;
}

const searchLimit = 120;
let nextRevision = 0;

function matching(
  items: readonly FeedItem[],
  query: string,
  portrait: PreviewSeams["portrait"],
): readonly FeedItem[] {
  const words = query.trim().normalize("NFKC").toLowerCase().split(/\s+/);
  if (!words[0]) return items;
  return items.filter((item) => {
    const text = [
      item.title,
      item.creature,
      item.creature && portrait(item.creature).name,
      item.project,
      item.line?.text,
      item.state,
      stateWords[item.state],
      item.about.kind,
      item.needs?.kind === "ask" ? item.needs.tool : undefined,
      item.stale && "stale",
      item.quietedAt && "quiet",
      ...item.files.map((file) => file.path),
      ...resultThings(item).flatMap((thing) => [
        thing.kind,
        thing.title,
        thing.kind === "file" || thing.kind === "diff" ? thing.ref : undefined,
      ]),
    ]
      .filter(Boolean)
      .join(" ")
      .normalize("NFKC")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function createFeedPreview(seams: PreviewSeams) {
  const { port, keys } = seams;
  const [open, setOpen] = createSignal(false);
  const [offset, setOffset] = createSignal(0);
  const [cursor, setCursor] = createSignal<string>();
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [explorer, setExplorer] = createSignal(false);
  const [workspace, setWorkspace] = createSignal(false);
  const [resident, setResident] = createSignal<string>();
  const [liveQuery, setLiveQuery] = createSignal("");
  const [pastQuery, setPastQuery] = createSignal("");
  const [editing, setEditing] = createSignal(false);
  const [detail, setDetail] = createSignal<{ id: string; page: number }>();
  const query = () => (historyOpen() ? pastQuery() : liveQuery());
  let previous: string | undefined;
  let returnOffset = 0;
  let busy = false;
  let disposed = false;

  const visibleHistory = createMemo<readonly FeedItem[]>(
    () => {
      if (!open() || !seams.shown() || !port.previewFeed || !port.onPreviewPress) return [];
      return seams.feed()?.store.history().slice(0, feedLook.historyShownAtMost) ?? [];
    },
    [],
    { equals: (a, b) => a.length === b.length && a.every((item, i) => item === b[i]) },
  );

  const live = createMemo(() => (open() && seams.shown() ? (seams.view()?.items() ?? []) : []));
  const filteredLive = createMemo(() => {
    const slug = resident();
    return slug
      ? live().filter((item) => item.creature === slug)
      : matching(live(), liveQuery(), seams.portrait);
  });
  const filteredHistory = createMemo(() => matching(visibleHistory(), pastQuery(), seams.portrait));

  const town = createTownPreview({
    town: seams.town,
    live,
    colors: seams.colors,
    portrait: seams.portrait,
    commands: () => seams.openCommands !== undefined && !seams.typing(),
    choose(slug, selected) {
      if (selected && seams.feed()?.store.item(selected.id)?.seq !== selected.seq) return;
      const target = selected ?? live().find((item) => item.creature === slug);
      batch(() => {
        town.close();
        setHistoryOpen(false);
        setResident(slug);
        setLiveQuery(seams.portrait(slug).name || slug);
        setOffset(0);
        setCursor(undefined);
        if (target) keys.enter(target.id);
        else keys.leave();
        if (selected) inspectItem(selected);
      });
    },
  });
  const hasReader = () =>
    workspace() && Boolean(port.previewResult && port.onResultPress && seams.reader);

  const frame = createMemo(() => {
    if (!open() || !seams.shown() || !port.previewFeed) return;
    const rows = filteredLive();
    const colors = seams.colors();
    if (!port.onPreviewPress) return { scene: nativeFeedScene(rows, seams.portrait, colors) };
    const history = filteredHistory();
    const past = historyOpen();
    const visible = past ? history : rows;
    const held = detail();
    const item = held && visible.find((row) => row.id === held.id);
    const inspecting = item && held ? { item, page: held.page } : undefined;
    const selected = inspecting?.item.id ?? cursor();
    const fallback = selected === undefined || selected === feedFoldId ? offset() : untrack(offset);
    const undo = seams.feed()?.acts.undoable();
    const page = nativeFeedFrame(
      past ? live() : rows,
      seams.portrait,
      colors,
      selected,
      fallback,
      {
        items: past ? history : visibleHistory(),
        open: past,
        focused: selected === feedFoldId,
      },
      undo?.item,
      seams.openCommands !== undefined && !seams.typing(),
      explorer()
        ? {
            workspace: hasReader(),
            town: workspace() && seams.town !== undefined,
            query: query(),
            editing: editing(),
            total: (past ? visibleHistory() : live()).length,
            detail: inspecting,
          }
        : undefined,
    );
    return {
      scene: town.frame()?.scene ?? page.scene,
      page,
      undo,
      live: rows,
      rows: visible,
      inspecting,
      history,
      past,
      revision: ++nextRevision,
    };
  });

  createEffect(() => {
    const current = frame();
    if (current) port.previewFeed?.(current.scene, current.revision);
    if (detail() && !current?.inspecting) setDetail(undefined);
  });

  const result = createResultWindow({
    port,
    reader: seams.reader,
    colors: seams.colors,
    current(item) {
      const current = frame();
      return (
        !disposed &&
        !seams.typing() &&
        hasReader() &&
        !town.frame() &&
        current?.rows?.some((row) => row.id === item.id && row.seq === item.seq) === true &&
        seams.feed()?.store.item(item.id)?.seq === item.seq
      );
    },
    open(item, current) {
      const revision = frame()?.revision;
      if (revision !== undefined) void press({ revision, token: feedOpenToken }, { item, current });
    },
    fallback(item) {
      setDetail({ id: item.id, page: 0 });
      seams.say("Could not open the preview. Showing details in the feed.");
    },
  });
  function inspectItem(item: FeedItem): void {
    if (hasReader() && hasResult(item) && result.load(item)) return;
    result.close();
    setDetail({ id: item.id, page: 0 });
  }
  const showTown = () =>
    batch(() => {
      result.close();
      setDetail(undefined);
      setEditing(false);
      town.show();
    });

  const toggleHistory = (): void => {
    result.close();
    const current = frame();
    if (!current?.page || (!visibleHistory().length && !current.past)) return;
    if (!current.past) returnOffset = current.page.offset;
    const target = current.past
      ? (current.live.find((row) => row.id === previous) ??
        current.live[returnOffset] ??
        current.live[0])
      : current.history[0];
    seams.view()?.touched();
    batch(() => {
      setEditing(false);
      setDetail(undefined);
      setHistoryOpen(!current.past);
      setOffset(current.past ? returnOffset : 0);
      if (keys.active()) keys.enter(target?.id ?? feedFoldId);
    });
  };

  const viewport = createMemo((): FeedViewport | undefined => {
    const current = frame();
    if (!current?.page) return;
    const size = seams.size();
    const at = current.rows.findIndex(
      (row) => row.id === (current.inspecting?.item.id ?? cursor()),
    );
    const start = Math.max(current.page.offset, at + 1 - size);
    return {
      live: current.live,
      history: current.history,
      fold:
        visibleHistory().length || current.past
          ? { count: visibleHistory().length, open: current.past, onToggle: toggleHistory }
          : undefined,
      start: Math.min(start, Math.max(0, current.rows.length - size)),
      pageSize: nativeFeedPageSize,
      size,
      cursor(id) {
        if (!current.past && id !== undefined && id !== feedFoldId) previous = id;
        batch(() => {
          setOffset(current.page.offset);
          setCursor(id);
        });
      },
    };
  });

  const enter = (): void => {
    const current = frame();
    if (!current?.page) {
      keys.enter();
      return;
    }
    if (current.inspecting) {
      keys.enter(current.inspecting.item.id);
      return;
    }
    const listed = [...current.page.picks.values()];
    const start = previous && listed.includes(previous) ? previous : listed[0];
    batch(() => keys.enter(start));
  };

  const type = (text: string) =>
    batch(() => {
      if (!historyOpen()) setResident(undefined);
      const setQuery = historyOpen() ? setPastQuery : setLiveQuery;
      setQuery(text.slice(0, searchLimit));
      setOffset(0);
      setCursor(undefined);
      setDetail(undefined);
    });
  const edit = () =>
    batch(() => {
      town.close();
      result.close();
      setDetail(undefined);
      setEditing(true);
    });
  const finish = (clear: boolean, last = false) =>
    batch(() => {
      const selected = cursor();
      if (clear) type("");
      const rows = frame()?.rows ?? [];
      const target =
        clear && rows.some((row) => row.id === selected) ? selected : rows.at(last ? -1 : 0)?.id;
      if (!target && !clear) return;
      setEditing(false);
      if (target) keys.enter(target);
    });
  const turnPage = (by: number) => {
    const current = frame();
    if (!current?.page) return;
    const inspecting = current.inspecting;
    if (inspecting) {
      const max = (current.page.detailPages ?? 1) - 1;
      const next = Math.max(0, Math.min(max, Math.min(max, inspecting.page) + by));
      if (next !== inspecting.page) setDetail({ id: inspecting.item.id, page: next });
      return;
    }
    const start = current.page.offset + by * nativeFeedPageSize;
    const first = current.rows[start];
    if (!first) return;
    seams.view()?.touched();
    batch(() => {
      setOffset(start);
      if (keys.active()) keys.enter(first.id);
    });
  };
  const requestSearch = async () => {
    const prior = frame();
    if (!prior?.page || busy || disposed || seams.typing()) return;
    busy = true;
    try {
      const held = await port.keyboard(true);
      if (disposed || prior !== frame() || seams.typing()) return;
      if (held.shown && held.holdsKeyboard) edit();
      else seams.say("Click the small town and press Ctrl+F to search.");
    } catch {
      if (!disposed) seams.say("Click the small town and press Ctrl+F to search.");
    } finally {
      busy = false;
    }
  };

  const press = async (
    { revision, token }: PreviewPress,
    opening?: { item: FeedItem; current(): boolean },
  ): Promise<void> => {
    const current = frame();
    const feed = seams.feed();
    const view = seams.view();
    if (disposed || busy || !current?.page || current.revision !== revision || !feed || !view)
      return;
    const { page, rows, inspecting } = current;
    if (workspace() && !opening) {
      if (seams.typing()) return;
      if (town.frame()) {
        if (token === feedCommandsToken) seams.openCommands?.();
        else town.act(token);
        return;
      }
      if (token === feedTownToken && seams.town) {
        showTown();
        void port.keyboard(true).catch(() => undefined);
        return;
      }
      if (token > nativeFeedPageSize) result.close();
    }
    if (explorer() && !seams.typing()) {
      if (token === feedSearchToken) return requestSearch();
      if (token === feedClearToken) return finish(true);
      if (token === feedBackToken) return void setDetail(undefined);
    }
    if (token === feedCommandsToken) {
      if (!seams.typing()) seams.openCommands?.();
      return;
    }
    if (token === 6) {
      toggleHistory();
      return;
    }
    if (token === 4 || token === 5) return turnPage(token === 4 ? -1 : 1);

    const tool = page.tools.get(token);
    const id =
      token === feedOpenToken
        ? (opening?.item.id ?? inspecting?.item.id)
        : (tool?.id ?? page.picks.get(token));
    const displayed = rows.find((item) => item.id === id);
    if (id === undefined || !displayed || seams.typing()) return;
    const inspect = explorer() && !tool && !inspecting && !opening;
    if (current.past && displayed.state === "needs-you" && !inspect) return;
    if (token === feedOpenToken && !openable(displayed)) return;
    const matches = () => {
      const item = feed.store.item(id);
      return (
        !disposed &&
        current === frame() &&
        (!opening || (opening.current() && opening.item.seq === displayed.seq)) &&
        seams.feed() === feed &&
        !seams.typing() &&
        item !== undefined &&
        onTheFeed(item) !== current.past &&
        item.seq === displayed.seq &&
        (!tool || (!current.past && item.state !== "needs-you"))
      );
    };
    if (!matches()) return;
    busy = true;
    try {
      const held = await port.keyboard(true);
      if (!held.shown || !held.holdsKeyboard || !matches()) return;
      const from = seams.from();
      view.touched();
      batch(() => {
        setEditing(false);
        keys.enter(id);
        if (inspect) inspectItem(displayed);
        else result.close();
      });
      if (inspect) return;
      const { acts } = feed;
      if (tool?.action === "undoTakeIn" && acts.undoable() !== current.undo) return;
      const outcome = await (tool
        ? acts[tool.action](id)
        : from && openable(displayed)
          ? acts.press(id, from)
          : undefined);
      if (outcome && !outcome.ok && !disposed) seams.say(outcome.said);
    } catch {
      if (!disposed) seams.say("Could not complete that action. Try again from the feed.");
    } finally {
      busy = false;
    }
  };

  const handle = (event: KeyboardEvent): boolean => {
    if (!explorer() || event.defaultPrevented || event.isComposing || seams.typing() || disposed)
      return false;
    const current = frame();
    if (!current?.page) return false;
    const key = event.key;
    const modified = event.ctrlKey || event.metaKey;
    if (event.altKey) {
      if (
        modified ||
        event.shiftKey ||
        key.toLowerCase() !== "t" ||
        !workspace() ||
        !seams.town ||
        editing()
      )
        return false;
      if (!event.repeat) {
        if (town.frame()) town.close();
        else showTown();
      }
      return true;
    }
    if (editing()) {
      if (modified) return false;
      if (key === "Escape") finish(true);
      else if (key === "Enter" || key === "ArrowDown" || key === "ArrowUp")
        finish(false, key === "ArrowUp");
      else return false;
      return true;
    }
    if (!event.shiftKey && (modified ? key.toLowerCase() === "f" : key === "/")) {
      edit();
      return true;
    }
    if (key === "F6" && event.shiftKey && !modified) {
      batch(() => {
        town.close();
        result.close();
        setResident(undefined);
        setDetail(undefined);
        setLiveQuery("");
        if (historyOpen()) toggleHistory();
      });
      return false;
    }
    if (town.handle(event) || result.handle(event)) return true;
    if (modified) return false;
    if (current.inspecting) {
      if (key === "Escape" || key === "ArrowLeft" || key === "Backspace") setDetail(undefined);
      else if (key === "ArrowUp" || key === "PageUp" || key === "k") turnPage(-1);
      else if (key === "ArrowDown" || key === "PageDown" || key === "j") turnPage(1);
      else if (key === "Enter" && !event.repeat)
        void press({ revision: current.revision, token: feedOpenToken });
      else if (key === "F6") {
        setDetail(undefined);
        return false;
      }
      return true;
    }
    if (query() && key === "Escape") {
      finish(true);
      return true;
    }
    if (keys.active() && (key === "Enter" || key === "ArrowRight")) {
      const id = cursor();
      if (id === feedFoldId || !id) return false;
      const item = current.rows.find((row) => row.id === id);
      if (!event.repeat && item && seams.feed()?.store.item(id)?.seq === item.seq)
        inspectItem(item);
      return true;
    }
    return false;
  };

  if (port.onPreviewPress) onCleanup(port.onPreviewPress((input) => void press(input)));
  onCleanup(() => {
    disposed = true;
    if (untrack(open)) port.previewFeed?.(null);
  });

  return {
    viewport,
    enter,
    handle,
    query,
    editing,
    type,
    blur: () => setEditing(false),
    resultEnded: result.ended,
    show(visible: boolean, explore = false, panes = false) {
      batch(() => {
        setWorkspace(visible && explore && panes);
        setExplorer(visible && explore);
        setOpen(visible);
        if (!visible) {
          result.close();
          town.reset();
          setResident(undefined);
          setHistoryOpen(false);
          setLiveQuery("");
          setPastQuery("");
          setDetail(undefined);
          setEditing(false);
          previous = undefined;
          setCursor(undefined);
          setOffset(0);
        }
      });
    },
  };
}
