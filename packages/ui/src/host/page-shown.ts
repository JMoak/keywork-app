import { createSignal } from "solid-js";
import type { StancePort } from "./port.ts";

// A console page that is never throttled reports itself visible while its window is hidden or
// minimised, so for the console's own page the host's word on whether a console is shown stands
// in. A page in a window of its own, such as a pane outside, still answers for itself.
const [consoleShown, setConsoleShown] = createSignal(true);
const watchers = new Set<() => void>();

export function followConsoleShown(port: StancePort | undefined): () => void {
  if (port === undefined) return () => undefined;
  let heard = false;
  const take = (shown: boolean): void => {
    if (shown === consoleShown()) return;
    setConsoleShown(shown);
    for (const watcher of [...watchers]) watcher();
  };
  const stop = port.onChange((stance) => {
    heard = true;
    take(stance.consoleShown);
  });
  void port.read().then(
    (stance) => {
      if (!heard) take(stance.consoleShown);
    },
    () => undefined,
  );
  return () => {
    stop();
    take(true);
  };
}

export function pageUnseen(node: Node | undefined): boolean {
  if (typeof document === "undefined") return false;
  const page = node?.ownerDocument ?? document;
  return page.visibilityState === "hidden" || (page === document && !consoleShown());
}

export function onConsoleShownChange(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
