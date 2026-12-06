import type { DisplayLike, Point, Rect } from "../companion/placement.ts";
import {
  type PanelDrag,
  type PanelMenuAsk,
  type PanelRect,
  type SmallSteadPlaced,
  type SmallSteadStand,
  smallSteadChannels,
} from "./channels.ts";
import { panelMenu } from "./menu.ts";
import {
  dragged,
  firstPlace,
  inThePlaceOf,
  letGo,
  type Positions,
  resizedInPlace,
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

export interface SmallSteadPorts {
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

const nowhere: SmallSteadPlaced = { shown: false, bounds: undefined, holdsKeyboard: false };

export function startSmallStead(ports: SmallSteadPorts): SmallSteadService {
  let positions: Positions = {};
  let held: { readonly opener: OpenerLike; readonly window: PanelWindowLike } | undefined;
  let placed = false;
  let at: Rect | undefined;
  let turns = 0;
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
    if (!sameRect(before, bounds)) window.setBounds(bounds);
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
    await reading;
    const window = live();
    if (window === undefined) return nowhere;
    place(window, whereToStand(window, asked));
    placed = true;
    if (asked.backdrop !== undefined) window.setBackgroundColor(asked.backdrop);
    const fadeMs = asked.fadeMs ?? 0;
    if (asked.shown) {
      turns += 1;
      if (!window.isVisible()) {
        await window.fadeTo(fadeMs > 0 ? 0 : 1, 0);
        window.floatAbove();
        window.showInactive();
      }
      void window.fadeTo(1, fadeMs);
    } else if (window.isVisible()) {
      window.yieldKeyboard();
      turns += 1;
      const turn = turns;
      await window.fadeTo(0, fadeMs);
      if (turn === turns) {
        window.hide();
        await window.fadeTo(1, 0);
      }
    }
    tell();
    return standing();
  };

  const openMenu = (ask: PanelMenuAsk): void => {
    const window = live();
    if (window === undefined || !window.isVisible() || held === undefined) return;
    const { opener } = held;
    window.popup(panelMenu(ask), ask, (action) => {
      if (!opener.isDestroyed()) opener.send(smallSteadChannels.menuChose, action);
    });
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
    const window = live();
    if (window === undefined || !placed) return;
    const { width, height } = boundsOf(window);
    const displays = ports.screen.displays();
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
  ipc.on(smallSteadChannels.drag, fromItsConsole(drag));
  ipc.on(smallSteadChannels.menu, fromItsConsole(openMenu));
  ipc.on(smallSteadChannels.dragEnd, fromItsConsole(dragEnd));
  const stopFollowingDisplays = ports.screen.onChange(rehome);

  return {
    adopt: (opener, window) => {
      live()?.destroy();
      held = { opener, window };
      placed = false;
      at = undefined;
      window.on("closed", () => {
        if (held?.window === window) held = undefined;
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
      return window?.isVisible() === true ? [boundsOf(window)] : [];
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
      stopFollowingDisplays();
      ipc.release();
      live()?.destroy();
      held = undefined;
    },
  };
}
