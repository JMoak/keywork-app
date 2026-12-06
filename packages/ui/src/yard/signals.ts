import type { Quiet } from "@keywork-app/protocol";
import { type Accessor, createEffect, createSignal, on, onCleanup } from "solid-js";
import type { StancePort, Surroundings, SurroundingsPort } from "../host/port.ts";
import { followStance } from "../host/stance.ts";
import type { DraftLedger } from "../shell/drafts.ts";
import { listenInEveryDocument, openWindows } from "../surfaces/runtime/windows.ts";

export interface KeeperSignals {
  readonly visible: boolean;
  readonly draftOpen: boolean;
  readonly streaming: boolean;
  readonly railFocused: boolean;
  readonly returnedAt: number | undefined;
  readonly fullscreen: boolean;
  readonly fullscreenElsewhere: boolean;
  readonly displayShared: boolean;
  readonly doNotDisturb: boolean;
  readonly quietHours: boolean;
}

export interface KeeperSignalSeams {
  readonly focusedThread: Accessor<string | undefined>;
  readonly railFocused: Accessor<boolean>;
  readonly drafts: Pick<DraftLedger, "open"> | undefined;
  streaming(sessionId: string): boolean;
  readonly surroundings: SurroundingsPort | undefined;
  readonly stance?: StancePort | undefined;
  readonly quiet?: Accessor<Quiet | null> | undefined;
  readonly page?: KeeperPage | undefined;
  now(): number;
}

export interface KeeperPage {
  hidden(): boolean;
  fullscreen(): boolean;
  watch(changed: () => void): () => void;
}

export const unseenSurroundings: Surroundings = {
  fullscreen: false,
  fullscreenElsewhere: false,
  displayShared: false,
};

export function createKeeperSignals(seams: KeeperSignalSeams): Accessor<KeeperSignals> {
  const stance = followStance(seams.stance);
  const page = seams.page ?? browserPage(() => stance().consoleShown);
  const [visible, setVisible] = createSignal(!page.hidden());
  const [pageFullscreen, setPageFullscreen] = createSignal(page.fullscreen());
  onCleanup(
    page.watch(() => {
      setVisible(!page.hidden());
      setPageFullscreen(page.fullscreen());
    }),
  );
  createEffect(
    on(
      () => stance().consoleShown,
      () => setVisible(!page.hidden()),
      { defer: true },
    ),
  );
  const surroundings = followSurroundings(seams.surroundings);
  const returnedAt = returnsFromAway(() => !visible(), seams.now);
  const streaming = (): boolean => {
    const thread = seams.focusedThread();
    return thread !== undefined && seams.streaming(thread);
  };

  return () => ({
    visible: visible(),
    draftOpen: seams.drafts?.open(seams.focusedThread()) ?? false,
    streaming: streaming(),
    railFocused: seams.railFocused(),
    returnedAt: returnedAt(),
    fullscreen: pageFullscreen() || surroundings().fullscreen,
    fullscreenElsewhere: surroundings().fullscreenElsewhere,
    displayShared: surroundings().displayShared,
    doNotDisturb: seams.quiet?.()?.reason === "do-not-disturb",
    quietHours: seams.quiet?.()?.reason === "quiet-hours",
  });
}

export function followSurroundings(port: SurroundingsPort | undefined): Accessor<Surroundings> {
  const [held, setHeld] = createSignal(unseenSurroundings);
  if (port === undefined) return held;
  let heard = false;
  onCleanup(
    port.onChange((next) => {
      heard = true;
      setHeld(next);
    }),
  );
  void port.read().then(
    (read) => {
      if (!heard) setHeld(read);
    },
    () => undefined,
  );
  return held;
}

function returnsFromAway(away: Accessor<boolean>, now: () => number): Accessor<number | undefined> {
  const [returnedAt, setReturnedAt] = createSignal<number>();
  createEffect(
    on(away, (isAway, wasAway) => {
      if (wasAway === true && !isAway) setReturnedAt(now());
    }),
  );
  return returnedAt;
}

// A console that is never throttled reports its page visible while its window is hidden or
// minimised, so the host's word on whether a console is shown counts for the console's own page.
function browserPage(consoleShown: Accessor<boolean>): KeeperPage {
  if (typeof document === "undefined") {
    return { hidden: () => false, fullscreen: () => false, watch: () => () => undefined };
  }
  const events = ["visibilitychange", "fullscreenchange"] as const;
  const pages = (): Document[] => openWindows().map((realm) => realm.document);
  const unseen = (page: Document): boolean =>
    page.visibilityState === "hidden" || (page === document && !consoleShown());
  return {
    hidden: () => pages().every(unseen),
    fullscreen: () => pages().some((page) => page.fullscreenElement != null),
    watch: (changed) => {
      const stops = events.map((event) => listenInEveryDocument(event, changed));
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
