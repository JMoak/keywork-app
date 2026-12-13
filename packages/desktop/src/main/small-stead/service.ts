import type { DisplayLike, Point, Rect } from "../companion/placement.ts";
import {
  type PanelDrag,
  type PanelMenuAsk,
  type PanelRect,
  type PreviewPress,
  type SmallSteadPlaced,
  type SmallSteadStand,
  smallSteadChannels,
} from "./channels.ts";
import { panelMenu } from "./menu.ts";
import type { FeedPreview } from "./native-feed.ts";
import {
  dragged,
  firstPlace,
  inThePlaceOf,
  letGo,
  type Positions,
  resizedInPlace,
  roomForBoth,
  sameRect,
} from "./placement.ts";
import type { PositionBook } from "./positions.ts";
import type { PanelWindowLike } from "./window.ts";

export interface SenderLike {
  readonly id: number;
}

export interface OpenerLike extends SenderLike {
  send(channel: string, payload: unknown): void;
  isDestroyed(): boolean;
}

export interface SmallSteadIpc {
  handle(channel: string, handler: (sender: SenderLike, payload: unknown) => unknown): void;
  on(channel: string, listener: (sender: SenderLike, payload: unknown) => void): void;
  release(): void;
}

interface PlacedPane extends FeedPreview {
  readonly reserved: Rect;
}

export type PlacePreview<Pane extends PlacedPane = PlacedPane> = (
  ended: (failed: boolean) => void,
  pressed: (press: PreviewPress) => void,
  panel: Rect,
) => Pane | undefined;

interface PlacedFeed extends PlacedPane {
  readonly explorer?: boolean;
  readonly result?: PlacePreview;
}

export interface SmallSteadPorts {
  readonly previewOnShow?: boolean;
  readonly preview?: PlacePreview<PlacedFeed>;
  readonly screen: {
    displays(): readonly DisplayLike[];
    cursor(): Point | undefined;
    onChange(listener: () => void): () => void;
  };
  readonly book: PositionBook;
  readonly ipc: SmallSteadIpc;
  isConsole(sender: SenderLike): boolean;
  showConsole(): void;
  log(line: string): void;
}

export interface SmallSteadService {
  adopt(opener: OpenerLike, window: PanelWindowLike): void;
  holds(contentsId: number): boolean;
  keptFree(): readonly PanelRect[];
  heardTheKey(): boolean;
  settle(): Promise<void>;
  dispose(): void;
}

interface ResultSession {
  pane?: PlacedPane;
}

interface PreviewSession {
  feed?: PlacedFeed;
  result?: ResultSession;
}

const nowhere: SmallSteadPlaced = { shown: false, bounds: undefined, holdsKeyboard: false };

export function startSmallStead(ports: SmallSteadPorts): SmallSteadService {
  let positions: Positions = {};
  let held: { readonly opener: OpenerLike; readonly window: PanelWindowLike } | undefined;
  let placed = false;
  let at: Rect | undefined;
  let turns = 0;
  let showing = false;
  let preview: PreviewSession | undefined;
  let previewOnShow = ports.previewOnShow === true;
  let writing: Promise<void> = Promise.resolve();
  const reading = ports.book.read().then(
    (read) => {
      positions = read;
    },
    () => undefined,
  );

  const live = (): PanelWindowLike | undefined =>
    held === undefined || held.window.isDestroyed() ? undefined : held.window;

  const standing = (): SmallSteadPlaced => {
    const window = live();
    if (window === undefined) return nowhere;
    return {
      shown: window.isVisible(),
      bounds: boundsOf(window),
      holdsKeyboard: window.isFocused(),
    };
  };

  // Windows can read a frameless window back a unit larger than it was set, so the panel goes by
  // the rectangle it was given; read back and set again, it would grow at every move.
  const boundsOf = (window: PanelWindowLike): Rect => at ?? window.getBounds();

  const tell = (): void => {
    if (held === undefined || held.opener.isDestroyed()) return;
    held.opener.send(smallSteadChannels.placed, standing());
  };

  const place = (window: PanelWindowLike, bounds: Rect): void => {
    const before = boundsOf(window);
    at = bounds;
    if (sameRect(before, bounds)) return;
    const feed = preview?.feed;
    const result = preview?.result?.pane;
    if (feed && !roomForBoth(bounds, feed.reserved, ports.screen.displays())) {
      previewOnShow = false;
      closePreview();
    } else if (
      preview &&
      result &&
      !roomForBoth(bounds, result.reserved, ports.screen.displays())
    ) {
      closeResult(preview);
      if (held && !held.opener.isDestroyed())
        held.opener.send(smallSteadChannels.menuChose, "resultClosed");
    }
    window.setBounds(bounds);
  };

  const whereToStand = (window: PanelWindowLike, asked: SmallSteadStand): Rect => {
    const size = { width: Math.round(asked.width), height: Math.round(asked.height) };
    const displays = ports.screen.displays();
    if (asked.inThePlaceOf !== undefined) return inThePlaceOf(asked.inThePlaceOf, size, displays);
    if (placed) return resizedInPlace(boundsOf(window), size, displays);
    return firstPlace(positions, displays, size, ports.screen.cursor());
  };

  // A turn between the companion and the panel fades the panel in where the companion stood, or
  // out as the companion comes back; a later turn takes over from one still under way.
  const stand = async (asked: SmallSteadStand): Promise<SmallSteadPlaced> => {
    const owner = held;
    if (owner === undefined) return nowhere;
    const turn = ++turns;
    showing = asked.shown;
    if (!showing) closePreview();
    await reading;
    if (owner !== held || turn !== turns) return standing();
    const window = live();
    if (window === undefined) return nowhere;
    place(window, whereToStand(window, asked));
    placed = true;
    if (asked.backdrop !== undefined) window.setBackgroundColor(asked.backdrop);
    const fadeMs = asked.fadeMs ?? 0;
    const arriving = asked.shown && !window.isVisible();
    if (asked.shown) {
      if (arriving) {
        await window.fadeTo(fadeMs > 0 ? 0 : 1, 0);
        if (turn !== turns || live() !== window) return standing();
        window.floatAbove();
        window.showInactive();
      }
      void window.fadeTo(1, fadeMs);
    } else if (window.isVisible()) {
      window.yieldKeyboard();
      await window.fadeTo(0, fadeMs);
      if (turn === turns && live() === window) {
        window.hide();
        await window.fadeTo(1, 0);
      }
    }
    tell();
    if (
      arriving &&
      previewOnShow &&
      !preview &&
      turn === turns &&
      owner === held &&
      live() === window &&
      window.isVisible() &&
      !owner.opener.isDestroyed() &&
      ports.isConsole(owner.opener)
    ) {
      togglePreview(owner.opener, window);
    }
    return standing();
  };

  const relay =
    (session: PreviewSession, opener: OpenerLike, result?: ResultSession) =>
    (press: PreviewPress) => {
      if (
        preview !== session ||
        (result && session.result !== result) ||
        held?.opener !== opener ||
        !showing ||
        !live()?.isVisible() ||
        opener.isDestroyed() ||
        !ports.isConsole(opener)
      )
        return;
      opener.send(result ? smallSteadChannels.resultPress : smallSteadChannels.previewPress, press);
    };

  const resultPane = (
    session: PreviewSession,
    opener: OpenerLike,
    panel: PanelWindowLike,
  ): PlacedPane | undefined => {
    if (session.result) return session.result.pane;
    const start = session.feed?.result;
    if (!start) return;
    const result: ResultSession = {};
    session.result = result;
    const ended = (failed: boolean) => {
      if (preview !== session || session.result !== result) return;
      delete session.result;
      if (!opener.isDestroyed())
        opener.send(smallSteadChannels.menuChose, failed ? "resultFailed" : "resultClosed");
    };
    try {
      const pane = start(ended, relay(session, opener, result), panel.getBounds());
      if (!pane) {
        ended(true);
        return;
      }
      if (session.result !== result) {
        pane.close();
        return;
      }
      result.pane = pane;
      return pane;
    } catch {
      ended(true);
      return;
    }
  };

  const closeResult = (session: PreviewSession): void => {
    const result = session.result;
    delete session.result;
    result?.pane?.close();
  };

  const closePreview = (): void => {
    const session = preview;
    if (!session) return;
    preview = undefined;
    closeResult(session);
    session.feed?.close();
    if (held && !held.opener.isDestroyed())
      held.opener.send(smallSteadChannels.menuChose, "previewClosed");
  };

  const togglePreview = (opener: OpenerLike, window: PanelWindowLike): void => {
    if (!ports.preview) return;
    if (preview) {
      previewOnShow = false;
      closePreview();
      return;
    }
    const session: PreviewSession = {};
    preview = session;
    const ended = (failed: boolean) => {
      if (preview !== session) return;
      previewOnShow = false;
      preview = undefined;
      closeResult(session);
      if (!opener.isDestroyed())
        opener.send(smallSteadChannels.menuChose, failed ? "previewFailed" : "previewClosed");
    };
    try {
      const feed = ports.preview(ended, relay(session, opener), window.getBounds());
      if (!feed) {
        ended(true);
        return;
      }
      session.feed = feed;
    } catch {
      ended(true);
      return;
    }
    if (preview === session)
      opener.send(
        smallSteadChannels.menuChose,
        session.feed.result
          ? "previewWorkspace"
          : session.feed.explorer
            ? "previewExplorer"
            : "preview",
      );
  };

  const openMenu = (ask: PanelMenuAsk): void => {
    const window = live();
    if (!showing || !window?.isVisible() || !held || held.opener.isDestroyed()) return;
    const { opener } = held;
    const offered = preview;
    const turn = turns;
    window.popup(
      panelMenu(ask, ports.preview === undefined ? undefined : offered !== undefined),
      ask,
      (action) => {
        if (opener.isDestroyed() || live() !== window || !window.isVisible() || !showing) return;
        if (action === "preview") {
          if (turn === turns && preview === offered) togglePreview(opener, window);
          return;
        }
        opener.send(smallSteadChannels.menuChose, action);
      },
    );
  };

  const drag = (delta: PanelDrag): void => {
    const window = live();
    if (window === undefined || !window.isVisible()) return;
    place(window, dragged(boundsOf(window), delta.dx, delta.dy, ports.screen.displays()));
  };

  const dragEnd = (): void => {
    const window = live();
    if (window === undefined) return;
    const displays = ports.screen.displays();
    const settled = letGo(boundsOf(window), displays);
    place(window, settled.bounds);
    positions = { ...positions, [settled.position.layoutKey]: settled.position };
    const kept = positions;
    writing = writing
      .then(() => ports.book.write(kept))
      .catch((cause) => ports.log(`the panel: ${cause}`));
    tell();
  };

  const keyboard = (hold: boolean): SmallSteadPlaced => {
    const window = live();
    if (window === undefined || !window.isVisible()) return standing();
    if (hold) window.takeKeyboard();
    else window.yieldKeyboard();
    return standing();
  };

  const rehome = (): void => {
    closePreview();
    const window = live();
    if (window === undefined || !placed) return;
    const { width, height } = boundsOf(window);
    const displays = ports.screen.displays();
    if (!displays.length) return;
    place(window, firstPlace(positions, displays, { width, height }, ports.screen.cursor()));
    tell();
  };

  const fromItsConsole =
    <Payload>(act: (payload: Payload) => unknown) =>
    (sender: SenderLike, payload: unknown): unknown =>
      ports.isConsole(sender) && (held === undefined || held.opener.id === sender.id)
        ? act(payload as Payload)
        : undefined;

  const { ipc } = ports;
  ipc.handle(smallSteadChannels.stand, fromItsConsole(stand));
  ipc.handle(
    smallSteadChannels.keyboard,
    fromItsConsole((hold: boolean) => keyboard(hold === true)),
  );
  ipc.handle(
    smallSteadChannels.forward,
    fromItsConsole(() => ports.showConsole()),
  );
  const receive = (kind: "feed" | "result") =>
    fromItsConsole((frame: unknown) => {
      if (!preview || !held || held.opener.isDestroyed()) return;
      const panel = live();
      if (!showing || !panel?.isVisible()) return closePreview();
      if (frame === null) return kind === "feed" ? closePreview() : closeResult(preview);
      const pane = kind === "feed" ? preview.feed : resultPane(preview, held.opener, panel);
      if (
        typeof frame === "object" &&
        "scene" in frame &&
        "revision" in frame &&
        typeof frame.revision === "number"
      )
        pane?.update(frame.scene, frame.revision);
      else pane?.update(frame);
    });
  ipc.on(smallSteadChannels.previewFeed, receive("feed"));
  ipc.on(smallSteadChannels.previewResult, receive("result"));
  ipc.on(smallSteadChannels.drag, fromItsConsole(drag));
  ipc.on(smallSteadChannels.menu, fromItsConsole(openMenu));
  ipc.on(smallSteadChannels.dragEnd, fromItsConsole(dragEnd));
  const stopFollowingDisplays = ports.screen.onChange(rehome);

  return {
    adopt: (opener, window) => {
      closePreview();
      live()?.destroy();
      held = { opener, window };
      showing = window.isVisible();
      placed = false;
      at = undefined;
      window.on("closed", () => {
        if (held?.window === window) {
          closePreview();
          held = undefined;
        }
      });
      window.on("blur", () => {
        window.yieldKeyboard();
        tell();
      });
      window.on("focus", tell);
    },
    holds: (contentsId) => held?.window.contentsId === contentsId,
    keptFree: () => {
      const window = live();
      if (!window?.isVisible()) return [];
      const reserved = [boundsOf(window)];
      if (preview?.feed) reserved.push(preview.feed.reserved);
      const result = preview?.result?.pane;
      if (result && !sameRect(result.reserved, preview?.feed?.reserved))
        reserved.push(result.reserved);
      return reserved;
    },
    heardTheKey: () => {
      if (live()?.isVisible() !== true || held === undefined || held.opener.isDestroyed())
        return false;
      held.opener.send(smallSteadChannels.key, undefined);
      return true;
    },
    settle: async () => {
      await reading;
      await writing;
    },
    dispose: () => {
      closePreview();
      stopFollowingDisplays();
      ipc.release();
      live()?.destroy();
      held = undefined;
    },
  };
}
