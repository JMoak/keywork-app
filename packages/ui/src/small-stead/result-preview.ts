import type { PaletteSource } from "@keywork-app/habitat/render";
import type { FeedItem } from "@keywork-app/protocol";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import { openable } from "../feed/order.ts";
import {
  type NativeResult,
  nativeResultFrame,
  type ResultReader,
  readNativeResult,
} from "./native-result.ts";
import type { SmallSteadPort } from "./port.ts";

interface ResultSeams {
  readonly port: Pick<SmallSteadPort, "previewResult" | "onResultPress">;
  readonly reader: ResultReader | undefined;
  readonly colors: Accessor<PaletteSource>;
  current(item: FeedItem): boolean;
  open(item: FeedItem, current: () => boolean): void;
  fallback(item: FeedItem): void;
}

interface ResultView {
  readonly item: FeedItem;
  readonly page: number;
  readonly result?: NativeResult;
}

let revision = 0;

export function createResultWindow(seams: ResultSeams) {
  const { port, reader } = seams;
  const [view, setView] = createSignal<ResultView>();
  const frame = createMemo(() => {
    const active = view();
    if (!active || !seams.current(active.item)) return;
    return {
      ...nativeResultFrame(active.item, seams.colors(), active.result, active.page),
      active,
      revision: ++revision,
    };
  });
  const close = () => {
    if (!untrack(view)) return;
    setView(undefined);
    port.previewResult?.(null);
  };
  const ended = (failed: boolean) => {
    const item = view()?.item;
    setView(undefined);
    if (failed && item && seams.current(item)) seams.fallback(item);
  };
  createEffect(() => {
    const shown = frame();
    if (shown) port.previewResult?.(shown.scene, shown.revision);
    else if (view()) close();
  });
  onCleanup(close);

  const load = (item: FeedItem, file = 0) => {
    if (!reader || !port.previewResult || !port.onResultPress || !seams.current(item)) return false;
    const pending = { item, page: 0 };
    setView(pending);
    const current = () => view() === pending && seams.current(item);
    void readNativeResult(item, reader, file, current).then(
      (result) => {
        if (current()) setView({ item, result, page: 0 });
      },
      () => {
        if (!current()) return;
        close();
        seams.fallback(item);
      },
    );
    return true;
  };

  const act = (token: number) => {
    const shown = frame();
    if (!shown) return;
    const { active, pages } = shown;
    const { result, item, page } = active;
    if (token === 17) return close();
    if (token === 18 && openable(item)) return seams.open(item, () => shown === frame());
    if (!result) return;
    if (token === 21) load(item, result.file);
    if (token === 19 || token === 20) {
      const file = result.file + (token === 19 ? -1 : 1);
      if (file >= 0 && file < result.files.length) load(item, file);
    }
    if (token === 4 || token === 5) {
      const next = page + (token === 4 ? -1 : 1);
      if (next >= 0 && next < pages) setView({ ...active, page: next });
    }
  };
  if (port.onResultPress)
    onCleanup(
      port.onResultPress(({ revision, token }) => {
        if (frame()?.revision === revision) act(token);
      }),
    );

  const handle = (event: KeyboardEvent): boolean => {
    const shown = frame();
    if (!shown) return false;
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() !== "r") return false;
      if (!event.repeat) act(21);
      return true;
    }
    if (key === "Escape" || key === "Backspace" || key === "F6") close();
    else if (key === "ArrowUp" || key === "PageUp" || key === "k") act(4);
    else if (key === "ArrowDown" || key === "PageDown" || key === "j") act(5);
    else if (key === "ArrowLeft") act(19);
    else if (key === "ArrowRight") act(20);
    else if (key === "Enter" && !event.repeat) act(18);
    else if ((key === "Home" || key === "End") && shown.active.result)
      setView({ ...shown.active, page: key === "Home" ? 0 : shown.pages - 1 });
    return true;
  };
  return { load, close, ended, handle };
}
