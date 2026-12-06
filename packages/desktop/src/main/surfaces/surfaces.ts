import type { Clock } from "../companion/companion.ts";
import { standsAbove } from "../small-stead/above.ts";
import {
  type Act,
  type ActPart,
  type ConsoleMove,
  type ConsoleMoved,
  type ConsolePart,
  type ConsoleStand,
  type Desk,
  type Glide,
  noStagecraft,
  type Play,
  type PlayPart,
  type Restack,
  type ScreenPoint,
  type ScreenRect,
  type SmallMove,
  type Stagecraft,
  type SurfaceEvent,
  type SurfaceId,
  type SurfaceMover,
  type SurfaceShow,
  surfaceChannels,
} from "./channels.ts";
import {
  boundsShowing,
  consoleOutline,
  type DeskScreen,
  deskLayoutKey,
  deskOf,
  originOf,
  sameRect,
  shifted,
  translationBetween,
  wholeRect,
} from "./desk.ts";
import {
  type FrameGlide,
  type GlideClock,
  type Glider,
  type GlideTrack,
  glideFrame,
  glider,
  type PlayTrack,
} from "./glide.ts";
import { frameColour, type PanesHelper } from "./helper.ts";
import { type MoveLedger, moveLedger } from "./ledger.ts";
import { helpedGlider, type StageMove, type Stager, type StageTrack } from "./mover.ts";
import type { EveryFrame } from "./pacer.ts";
import type { CloseRequest, ConsoleWindowLike, PixelSize, SurfaceWindowLike } from "./window.ts";

export interface SenderLike {
  readonly id: number;
}

export interface IpcPort {
  handle(channel: string, handler: (sender: SenderLike, payload: unknown) => unknown): void;
  on(channel: string, listener: (sender: SenderLike, payload: unknown) => void): void;
  release(): void;
}

export interface ScreenPort extends DeskScreen {
  pixelsOf(point: ScreenPoint): ScreenPoint;
  onChange(listener: () => void): () => void;
}

export interface ConsolePort {
  of(sender: SenderLike): ConsoleWindowLike | undefined;
}

// Whether the stead is in front of the keeper, and what stands for it on the desk while it is
// not: the companion or the small stead, which no pane is seated over.
export interface StanceSense {
  inFront(): boolean;
  keptFree(): readonly ScreenRect[];
}

export interface SurfacePorts {
  childrenRideWithParent: boolean;
  screen: ScreenPort;
  consoles: ConsolePort;
  ipc: IpcPort;
  clock: Clock;
  everyFrame: EveryFrame;
  helper?: PanesHelper | undefined;
  // The panes are owned by a window other than the console, so nothing keeps them above it and
  // their place among other windows is the host's to give.
  panesStandAlone?: boolean | undefined;
  stance?: StanceSense | undefined;
}

export interface SurfaceService {
  adopt(console: ConsoleWindowLike, window: SurfaceWindowLike, id: SurfaceId): void;
  holds(contentsId: number): boolean;
  backdrop(): string | undefined;
  standingChanged(): void;
  dispose(): void;
}

export const newsEveryMs = 50;

// A pane still coming up to full opacity when a new order reaches it finishes doing so on the way.
export const unveilFadeMs = 80;

export function startSurfaces(ports: SurfacePorts): SurfaceService {
  const host = new SurfaceHost(ports);
  host.registerIpc();
  return {
    adopt: (console, window, id) => host.adopt(console, window, id),
    holds: (contentsId) => host.holds(contentsId),
    backdrop: () => host.backdrop,
    standingChanged: () => host.screenChanged(),
    dispose: () => host.dispose(),
  };
}

interface Owner {
  readonly console: ConsoleWindowLike;
  readonly surfaces: Map<SurfaceId, Surface>;
  readonly moved: Map<Surface, SurfaceMover>;
  order: readonly SurfaceId[];
  frame: ScreenRect;
  flight: ConsoleFlight | undefined;
  deskStale: boolean;
  deskSaid: string | undefined;
  news: unknown;
}

interface ConsoleFlight {
  readonly from: ConsoleStand;
  readonly settled: (moved: ConsoleMoved) => void;
  glide: FrameGlide | undefined;
}

interface Reframing {
  readonly id?: unknown;
  readonly frame?: unknown;
}

interface Rebacking {
  readonly id?: unknown;
  readonly backdrop?: unknown;
}

const drawingReportsAtMost = 90;
const notYetDrawn: PixelSize = { width: 0, height: 0 };

// What the mover may carry: a pane, or a console stepping aside within an act.
type Mobile = Surface | Owner;

// Who keeps an act's windows above every other window for the journey.
type Raising = "by-the-mover" | "by-the-host";

interface Surface {
  readonly id: SurfaceId;
  readonly window: SurfaceWindowLike;
  readonly owner: Owner;
  readonly ledger: MoveLedger;
  follows: boolean;
  leaving: boolean;
  framed: boolean;
  veiled: boolean;
  placed: ScreenRect | undefined;
}

class SurfaceHost {
  readonly ports: SurfacePorts;
  readonly owners = new Map<number, Owner>();
  readonly glides: Glider<Mobile>;
  readonly mover: Stager<Mobile> | undefined;
  readonly frames: GlideClock;
  backdrop: string | undefined;
  readonly pagesWatched = new Set<string>();
  readonly raised = new Set<Surface>();
  stopWatchingScreen: (() => void) | undefined;
  disposed = false;

  constructor(ports: SurfacePorts) {
    this.ports = ports;
    this.frames = { now: () => ports.clock.now(), everyFrame: ports.everyFrame };
    const unaided = glider<Mobile>(this.frames);
    this.mover = this.helped(unaided);
    this.glides = this.mover ?? unaided;
  }

  helped(unaided: Glider<Mobile>): Stager<Mobile> | undefined {
    const { helper, clock, screen } = this.ports;
    if (helper === undefined) return undefined;
    return helpedGlider<Mobile>({
      helper,
      unaided,
      clock,
      windowOf: (body) =>
        isAConsole(body) ? (body.console.nativeHandle?.() ?? "") : body.window.nativeHandle(),
      pixelsOf: (point) => screen.pixelsOf(point),
      letGo: (body) => {
        if (!isAConsole(body)) this.holdPlace(body);
      },
      stillThere: (body) =>
        isAConsole(body) ? this.attends(body) : this.keeps(body) && !body.window.isDestroyed(),
      craftChanged: () => this.tellCraft(),
    });
  }

  craft(): Stagecraft {
    return this.mover?.craft() ?? noStagecraft;
  }

  tellCraft(): void {
    if (this.disposed) return;
    for (const owner of this.owners.values()) {
      owner.console.send(surfaceChannels.craftChanged, this.craft());
    }
  }

  registerIpc(): void {
    const { ipc } = this.ports;
    const asked = this.askedByConsole.bind(this);
    ipc.handle(
      surfaceChannels.desk,
      asked((owner) => this.deskOf(owner)),
    );
    ipc.on(surfaceChannels.watchDesk, (sender) => void this.ownerOf(sender));
    ipc.handle(
      surfaceChannels.show,
      asked((owner, request: SurfaceShow) => this.show(owner, request)),
    );
    ipc.handle(
      surfaceChannels.hide,
      asked((owner, id: SurfaceId) => this.hide(owner, id)),
    );
    ipc.handle(
      surfaceChannels.close,
      asked((owner, id: SurfaceId) => this.close(owner, id)),
    );
    ipc.handle(
      surfaceChannels.glide,
      asked((owner, glide: Glide) => this.glide(owner, glide)),
    );
    ipc.handle(
      surfaceChannels.play,
      asked((owner, play: Play) => this.play(owner, play)),
    );
    ipc.handle(
      surfaceChannels.enact,
      asked((owner, act: Act) => this.enact(owner, act)),
    );
    ipc.handle(
      surfaceChannels.craft,
      asked(() => this.craft()),
    );
    ipc.handle(
      surfaceChannels.focus,
      asked((owner, id: SurfaceId) => {
        const surface = this.named(owner, id);
        if (this.inFront()) surface.window.focus();
      }),
    );
    ipc.handle(
      surfaceChannels.focusConsole,
      asked((owner) => {
        if (this.inFront()) owner.console.focus();
      }),
    );
    ipc.handle(
      surfaceChannels.stack,
      asked((owner, order: Restack | readonly SurfaceId[]) =>
        this.stack(owner, isARestack(order) ? order : { bottomToTop: order }),
      ),
    );
    ipc.handle(
      surfaceChannels.frame,
      asked((owner, { id, frame }: Reframing) => this.reframe(owner, id, frame)),
    );
    ipc.handle(
      surfaceChannels.backdrop,
      asked((owner, { id, backdrop }: Rebacking) => this.reback(owner, id, backdrop)),
    );
    ipc.handle(
      surfaceChannels.moveConsole,
      asked((owner, move: ConsoleMove) => this.moveConsole(owner, move)),
    );
    ipc.on(surfaceChannels.broughtHome, (sender, id) => this.broughtHome(sender, id));
  }

  adopt(console: ConsoleWindowLike, window: SurfaceWindowLike, id: SurfaceId): void {
    if (this.disposed) window.destroy();
    else this.register(this.attend(console), window, id);
  }

  register(owner: Owner, window: SurfaceWindowLike, id: SurfaceId): void {
    const replaced = owner.surfaces.get(id);
    if (replaced !== undefined) this.discard(replaced);
    const surface: Surface = {
      id,
      window,
      owner,
      ledger: moveLedger(),
      follows: false,
      leaving: false,
      framed: false,
      veiled: false,
      placed: undefined,
    };
    owner.surfaces.set(id, surface);
    this.listenTo(surface);
    this.emit(owner, { kind: "ready", id });
  }

  holds(contentsId: number): boolean {
    return this.everySurface().some((surface) => surface.window.contentsId === contentsId);
  }

  dispose(): void {
    for (const owner of this.owners.values()) owner.console.send(surfaceChannels.leaving, null);
    this.disposed = true;
    this.glides.stop();
    for (const owner of [...this.owners.values()]) this.forget(owner);
    this.stopWatchingScreen?.();
    this.ports.ipc.release();
  }

  show(owner: Owner, request: SurfaceShow): void {
    const surface = this.named(owner, request.id);
    if (!holdsAPane(request.bounds)) throw new Error("a pane outside needs a place to stand");
    this.takeFromGlide(surface);
    this.backdrop = request.backdrop;
    surface.window.setBackgroundColor(request.backdrop);
    surface.window.setTitle(request.title);
    surface.window.setZoomFactor(owner.console.zoomFactor());
    this.place(surface, wholeRect(request.bounds));
    surface.follows = request.follows;
    this.paint(surface, request.frame);
    surface.veiled = false;
    if (keeperWantsFocus(request)) this.showFocused(surface);
    else surface.window.showInactive();
    this.standInOrder(surface, request);
  }

  showFocused(surface: Surface): void {
    surface.window.show();
    surface.window.focus();
  }

  hide(owner: Owner, id: SurfaceId): void {
    const surface = owner.surfaces.get(id);
    if (surface === undefined) return;
    this.takeFromGlide(surface);
    this.unpaint(surface);
    surface.veiled = false;
    if (this.reusable(surface)) surface.window.hide();
    else this.retire(surface);
  }

  // On Windows a maximised window ignores every placement, shows maximised again from hidden,
  // and can only be restored by a call that also takes focus; and a frame keeps its colour once
  // the helper that set it is gone. Neither window is kept for the next pane.
  reusable(surface: Surface): boolean {
    return !surface.window.isMaximized() && !surface.framed;
  }

  retire(surface: Surface): void {
    this.release(surface);
    this.emit(surface.owner, { kind: "closed", id: surface.id });
    if (!surface.window.isDestroyed()) surface.window.destroy();
  }

  close(owner: Owner, id: SurfaceId): void {
    const surface = owner.surfaces.get(id);
    if (surface !== undefined) this.discard(surface);
  }

  glide(owner: Owner, glide: Glide): Promise<void> {
    const tracks = glide.moves.flatMap((move) => {
      const surface = owner.surfaces.get(move.id);
      if (surface === undefined || surface.window.isMaximized()) return [];
      return [this.trackOf(surface, wholeRect(move.bounds))];
    });
    return this.glides.run(tracks, glide.durationMs);
  }

  trackOf(surface: Surface, to: ScreenRect): GlideTrack<Surface> {
    this.unveil(surface);
    this.place(surface, { ...to, ...originOf(surface.window.getBounds()) });
    surface.ledger.hostSends(to);
    return {
      key: surface,
      to: originOf(to),
      body: {
        position: () => originOf(surface.window.getBounds()),
        moveTo: (point) => this.slide(surface, { ...to, ...point }),
      },
    };
  }

  // A play is handed over whole. With the helper each pane reaches its new size as it travels,
  // on the helper's clock; without it each takes its size as it sets off, as a glide does.
  play(owner: Owner, play: Play): Promise<void> {
    const tracks = play.parts.flatMap((part) => {
      const surface = owner.surfaces.get(part.id);
      if (surface === undefined || surface.window.isMaximized()) return [];
      return [this.partOf(surface, part)];
    });
    return this.glides.play(tracks);
  }

  partOf(surface: Surface, part: PlayPart): PlayTrack<Surface> {
    const to = wholeRect(part.bounds);
    this.unveil(surface);
    surface.ledger.hostSends(to);
    return {
      key: surface,
      to,
      delayMs: Math.max(0, part.atMs),
      durationMs: Math.max(0, part.durationMs),
      body: {
        position: () => originOf(surface.window.getBounds()),
        moveTo: (point) => this.slide(surface, { ...to, ...point }),
        frame: () => surface.window.getBounds(),
        reshape: (frame) => this.place(surface, frame),
      },
    };
  }

  // An act is handed over whole. A mover that plays plans times every part of it; without one
  // each arrival stands in its seat at once, each leaving is over at once, and a pane already
  // out travels as in a play.
  enact(owner: Owner, act: Act): Promise<void> {
    const { mover } = this;
    const above = this.standsAbove(act);
    if (mover === undefined) return this.enactUnaided(owner, act, above);
    for (const part of act.parts) if (part.entering !== undefined) this.named(owner, part.id);
    const raising = above
      ? mover.craft().above === true
        ? "by-the-mover"
        : "by-the-host"
      : undefined;
    const parts = act.parts.flatMap((part) => this.stagedPartOf(owner, part, raising));
    const moves = act.moves.flatMap((move) => this.stagedMoveOf(owner, move));
    const console = act.console === undefined ? [] : this.consoleTrackOf(owner, act.console);
    return mover.stage([...parts, ...console], moves, raising === "by-the-mover");
  }

  standsAbove(act: Act): boolean {
    const { stance } = this.ports;
    if (stance === undefined) return false;
    return standsAbove(act, { inFront: stance.inFront(), keptFree: stance.keptFree() });
  }

  // Above every other window for its journey: the mover carries a marked act there itself and
  // puts each window back as it lands; without it the window is kept on top until it lands. Until
  // then nothing here changes the window's place in the order.
  raise(surface: Surface, raising: Raising): void {
    this.raised.add(surface);
    if (raising === "by-the-host") bestEffort(() => surface.window.setAlwaysOnTop(true));
  }

  lower(surface: Surface, raising: Raising): void {
    if (!this.raised.delete(surface) || surface.window.isDestroyed()) return;
    if (raising === "by-the-host") bestEffort(() => surface.window.setAlwaysOnTop(false));
  }

  // A mover that stopped in the middle of a marked act leaves the windows' order to the host.
  afterTheMover(surface: Surface, raising: Raising | undefined): void {
    if (raising !== "by-the-mover" || !this.raised.delete(surface)) return;
    if (!surface.window.isDestroyed()) bestEffort(() => surface.window.setAlwaysOnTop(false));
  }

  // The console steps aside within the act, on the mover's clock, as one more body of the plan.
  // Until it lands its moves are the act's, so nothing that follows it is carried and the desk is
  // told only once it stands.
  consoleTrackOf(owner: Owner, part: ConsolePart): StageTrack<Mobile>[] {
    const { console } = owner;
    if (console.nativeHandle === undefined) {
      void this.moveConsoleAlone(owner, part);
      return [];
    }
    this.landConsole(owner);
    owner.flight = { from: this.restoredStand(owner), settled: () => undefined, glide: undefined };
    const to = boundsShowing(console, this.ports.screen, wholeRect(part.to));
    this.watchDrawing(console, console.nativeHandle(), console.bounds(), to);
    return [
      {
        key: owner,
        to,
        delayMs: Math.max(0, part.atMs),
        spring: { durationMs: Math.max(0, part.spring.durationMs), bounce: part.spring.bounce },
        alwaysGrows: true,
        uncover: () => console.showWhole?.(),
        body: {
          position: () => originOf(console.bounds()),
          moveTo: (point) => console.setBounds({ ...to, ...point }),
          frame: () => console.bounds(),
          reshape: (frame) => console.setBounds(frame),
        },
        landed: () => this.consoleLanded(owner, part),
      },
    ];
  }

  consoleLanded(owner: Owner, part: ConsolePart): void {
    if (!this.attends(owner) || owner.flight?.glide !== undefined) return;
    if (part.maximized) owner.console.maximize();
    this.landConsole(owner);
  }

  moveConsoleAlone(owner: Owner, part: ConsolePart): Promise<ConsoleMoved> {
    const { to, maximized, spring } = part;
    return this.moveConsole(owner, { bounds: to, maximized, durationMs: spring.durationMs });
  }

  enactUnaided(owner: Owner, act: Act, above: boolean): Promise<void> {
    if (act.console !== undefined) void this.moveConsoleAlone(owner, act.console);
    const tracks = act.parts.flatMap((part) => {
      const { id, to, atMs, spring, via, entering, leaving } = part;
      if (entering !== undefined) this.showInItsSeat(owner, { ...entering.show, bounds: to });
      if (leaving !== undefined) this.hide(owner, id);
      const surface = owner.surfaces.get(id);
      const travels = entering === undefined && leaving === undefined && surface !== undefined;
      if (!travels || surface.window.isMaximized()) return [];
      const durationMs = via === undefined ? spring.durationMs : via.thenMs + via.finishMs;
      return [this.partOf(surface, { id, bounds: to, atMs, durationMs })];
    });
    const travelling = above ? tracks.map(({ key }) => key) : [];
    for (const surface of travelling) this.raise(surface, "by-the-host");
    return this.glides.play(tracks).finally(() => {
      for (const surface of travelling) this.lower(surface, "by-the-host");
    });
  }

  showInItsSeat(owner: Owner, show: SurfaceShow): void {
    this.show(owner, show);
    this.emit(owner, { kind: "shown", id: show.id });
  }

  stagedPartOf(owner: Owner, part: ActPart, raising?: Raising): StageTrack<Surface>[] {
    const { entering, leaving } = part;
    const surface = owner.surfaces.get(part.id);
    if (surface === undefined) return [];
    const to = wholeRect(part.to);
    if (surface.window.isMaximized()) return this.withoutTheMover(owner, part, to);
    const travels = entering === undefined && leaving === undefined;
    if (travels && surface.ledger.inTheKeepersHand()) return [];
    if (raising !== undefined) this.raise(surface, raising);
    if (travels)
      this.watchDrawing(
        surface.window,
        surface.window.nativeHandle(),
        surface.window.getBounds(),
        to,
      );
    if (entering !== undefined) this.showVeiled(surface, { ...entering.show, bounds: to });
    if (leaving !== undefined) surface.window.leaveThePointer?.();
    surface.ledger.hostSends(to);
    const stillComingUp = surface.veiled && entering === undefined && leaving === undefined;
    return [
      {
        key: surface,
        to,
        delayMs: Math.max(0, part.atMs),
        spring: { durationMs: Math.max(0, part.spring.durationMs), bounce: part.spring.bounce },
        arrive: surface.veiled ? entering?.how : undefined,
        leave: leaving,
        via: part.via === undefined ? undefined : { ...part.via, at: wholeRect(part.via.at) },
        fadeInMs: stillComingUp ? unveilFadeMs : undefined,
        uncover: () => {
          this.afterTheMover(surface, raising);
          if (leaving === undefined) surface.window.unveil?.();
        },
        body: {
          position: () => originOf(surface.window.getBounds()),
          moveTo: (point) => this.slide(surface, { ...to, ...point }),
          frame: () => surface.window.getBounds(),
          reshape: (frame) => this.place(surface, frame),
        },
        landed: () => {
          if (raising !== undefined) this.lower(surface, raising);
          this.landed(surface, part);
        },
      },
    ];
  }

  // A maximised window ignores every placement, so it is shown or hidden and never travels.
  withoutTheMover(owner: Owner, { id, entering, leaving }: ActPart, to: ScreenRect): [] {
    if (entering !== undefined) this.showInItsSeat(owner, { ...entering.show, bounds: to });
    if (leaving !== undefined) this.hide(owner, id);
    return [];
  }

  // The mover brings an arriving pane's opacity up itself, so the pane is put in its seat at its
  // size and shown without being seen. Where a window cannot be shown that way it is simply shown.
  showVeiled(surface: Surface, show: SurfaceShow): void {
    const { window, owner } = surface;
    if (!holdsAPane(show.bounds)) throw new Error("a pane outside needs a place to stand");
    if (window.showVeiled === undefined) {
      this.showInItsSeat(owner, show);
      return;
    }
    this.takeFromGlide(surface);
    this.backdrop = show.backdrop;
    window.setBackgroundColor(show.backdrop);
    window.setTitle(show.title);
    window.setZoomFactor(owner.console.zoomFactor());
    this.place(surface, show.bounds);
    surface.follows = show.follows;
    this.paint(surface, show.frame);
    surface.veiled = true;
    window.showVeiled(keeperWantsFocus(show));
    this.standInOrder(surface, show);
    this.watchFirstPaint(window, window.nativeHandle());
    if (keeperWantsFocus(show)) window.focus();
    this.emit(owner, { kind: "shown", id: surface.id });
  }

  landed(surface: Surface, part: ActPart): void {
    if (!this.keeps(surface)) return;
    if (part.leaving === undefined) this.unveil(surface);
    else this.hide(surface.owner, surface.id);
  }

  unveil(surface: Surface): void {
    if (!surface.veiled) return;
    surface.veiled = false;
    surface.window.unveil?.();
  }

  // A mover that draws a window travelling as its picture sizes the window along with the
  // picture, unseen, and shows the window's page only as far as it has drawn itself; it is told
  // each time the page has, until the window has stood still for a while.
  watchDrawing(window: DrawsItself, handle: string, from: ScreenRect, to: ScreenRect): void {
    const { helper } = this.ports;
    if (helper === undefined || !this.craft().scaled) return;
    if (from.width === to.width && from.height === to.height) return;
    if (window.drawnAfterResize === undefined || this.pagesWatched.has(handle)) return;
    this.pagesWatched.add(handle);
    const watch = async (): Promise<void> => {
      let since: PixelSize | undefined;
      for (let told = 0; told < drawingReportsAtMost; told += 1) {
        const drawn = await window.drawnAfterResize?.(since);
        if (drawn === undefined) return;
        helper.painted(handle, drawn);
        since = drawn;
      }
    };
    void watch().finally(() => this.pagesWatched.delete(handle));
  }

  // A mover that plays an arrival holds it until the window's page has drawn itself, so a pane
  // is never seen before it has anything to show.
  watchFirstPaint(window: DrawsItself, handle: string): void {
    const { helper } = this.ports;
    if (helper === undefined || !this.craft().scaled) return;
    void window.drawnAfterResize?.(notYetDrawn).then((drawn) => {
      if (drawn !== undefined) helper.painted(handle, drawn);
    });
  }

  // A small move is laid over a pane that is out and that the keeper does not have hold of.
  stagedMoveOf(owner: Owner, move: SmallMove): StageMove<Surface>[] {
    const surface = owner.surfaces.get(move.id);
    if (surface === undefined || surface.leaving || surface.ledger.inTheKeepersHand()) return [];
    if (!surface.window.isVisible() || surface.window.isMaximized()) return [];
    const { name, toward, strength, atMs } = move;
    return [{ key: surface, name, toward, strength, delayMs: atMs }];
  }

  moveConsole(owner: Owner, move: ConsoleMove): Promise<ConsoleMoved> {
    this.landConsole(owner);
    const { console } = owner;
    const from = this.restoredStand(owner);
    return new Promise((settled) => {
      const flight: ConsoleFlight = { from, settled, glide: undefined };
      owner.flight = flight;
      flight.glide = glideFrame(this.frames, {
        from: console.bounds(),
        to: boundsShowing(console, this.ports.screen, wholeRect(move.bounds)),
        durationMs: move.durationMs,
        place: (bounds) => console.setBounds(bounds),
        arrived: () => {
          if (move.maximized) console.maximize();
          this.landConsole(owner);
        },
      });
    });
  }

  restoredStand(owner: Owner): ConsoleStand {
    const maximized = owner.console.isMaximized();
    if (maximized) owner.console.unmaximize();
    return { bounds: consoleOutline(owner.console, this.ports.screen), maximized };
  }

  landConsole(owner: Owner): void {
    const { flight, console } = owner;
    if (flight === undefined) return;
    owner.flight = undefined;
    flight.glide?.halt();
    if (flight.glide === undefined) this.mover?.drop(owner);
    owner.frame = consoleOutline(console, this.ports.screen);
    this.deskChanged(owner);
    this.tellNews(owner);
    flight.settled({
      from: flight.from,
      to: { bounds: owner.frame, maximized: console.isMaximized() },
    });
  }

  // The desktop keeps a pane above the console that owns it. Panes that stand alone are chained
  // above the console only while it is the window in front, come to the top in their order while
  // one of them is, and otherwise keep their place among the keeper's other windows.
  stack(owner: Owner, { bottomToTop, onTop }: Restack): void {
    const named = [...new Set(bottomToTop)];
    const listed = this.showingIn(owner, named).filter((surface) => !this.raised.has(surface));
    owner.order = [...owner.order.filter((id) => !named.includes(id)), ...named];
    if (onTop === true || (this.ports.panesStandAlone === true && listed.some(holdsTheKeyboard))) {
      for (const surface of listed) surface.window.moveTop();
      return;
    }
    if (this.ports.panesStandAlone !== true || owner.console.isFocused()) {
      this.chainAbove(owner.console.sourceId(), listed);
    }
  }

  showingIn(owner: Owner, ids: readonly SurfaceId[]): Surface[] {
    return [...new Set(ids)].flatMap((id) => {
      const surface = owner.surfaces.get(id);
      return surface?.window.isVisible() === true ? [surface] : [];
    });
  }

  chainAbove(beneath: string, surfaces: readonly Surface[]): void {
    let below = beneath;
    for (const surface of surfaces) {
      surface.window.moveAbove(below);
      below = surface.window.sourceId();
    }
  }

  // A window shown without being activated stays where it stood in the order of windows, so a
  // pane that stands alone is given its place as it is shown.
  standInOrder(surface: Surface, show: SurfaceShow): void {
    const { owner } = surface;
    owner.order = [...owner.order.filter((id) => id !== surface.id), surface.id];
    if (this.raised.has(surface)) return;
    if (show.onTop === true) bestEffort(() => surface.window.moveTop());
    else if (this.ports.panesStandAlone === true && !keeperWantsFocus(show)) {
      bestEffort(() => this.joinTheOthers(surface));
    }
  }

  // Under the pane the keeper is typing in, else above the highest of the others, else just above
  // the console, which keeps it under his other work while the stead is behind.
  joinTheOthers(surface: Surface): void {
    const { owner, window } = surface;
    const others = this.showingIn(owner, owner.order).filter((other) => other !== surface);
    const typedIn = others.find(holdsTheKeyboard);
    if (typedIn === undefined) {
      window.moveAbove((others.at(-1)?.window ?? owner.console).sourceId());
      return;
    }
    window.moveTop();
    typedIn.window.moveTop();
  }

  consoleCameForward(owner: Owner): void {
    if (this.ports.panesStandAlone !== true || !this.attends(owner)) return;
    const showing = this.showingIn(owner, owner.order).filter((each) => !this.raised.has(each));
    bestEffort(() => this.chainAbove(owner.console.sourceId(), showing));
  }

  inFront(): boolean {
    return this.ports.stance?.inFront() ?? true;
  }

  reframe(owner: Owner, id: unknown, asked: unknown): void {
    if (typeof id !== "string") return;
    const surface = owner.surfaces.get(id);
    if (surface?.window.isVisible() === true) this.paint(surface, asked);
  }

  reback(owner: Owner, id: unknown, asked: unknown): void {
    if (typeof id !== "string" || typeof asked !== "string") return;
    if (frameColour(asked) !== undefined) owner.surfaces.get(id)?.window.setBackgroundColor(asked);
  }

  // A pane's own frame is the desktop's to draw. Asked for a colour it takes that colour, and
  // otherwise it draws none, so panes at rest meet edge to edge.
  paint(surface: Surface, asked: unknown): void {
    const { helper } = this.ports;
    if (helper === undefined || !helper.inUse()) return;
    const colour = frameColour(asked);
    helper.frame(surface.window.nativeHandle(), colour === undefined ? "none" : { colour });
    surface.framed = true;
  }

  unpaint(surface: Surface): void {
    const { helper } = this.ports;
    if (helper === undefined || !helper.inUse() || !surface.framed) return;
    helper.frame(surface.window.nativeHandle(), "system");
    surface.framed = false;
  }

  place(surface: Surface, bounds: ScreenRect): void {
    surface.placed = bounds;
    if (sameRect(surface.window.getBounds(), bounds)) return;
    surface.ledger.hostPlaces(bounds, () => surface.window.setBounds(bounds));
  }

  slide(surface: Surface, to: ScreenRect): void {
    surface.placed = to;
    surface.ledger.hostPlaces(to, () => surface.window.setPosition(to.x, to.y));
  }

  takeFromGlide(surface: Surface): void {
    surface.placed = undefined;
    this.glides.drop(surface);
  }

  holdPlace(surface: Surface): void {
    const { placed, window } = surface;
    if (this.keeps(surface) && !surface.leaving) this.unveil(surface);
    if (placed === undefined || !this.keeps(surface) || window.isMaximized()) return;
    this.place(surface, placed);
  }

  listenTo(surface: Surface): void {
    const { window } = surface;
    window.on("move", () => this.reshaped(surface));
    window.on("resize", () => this.reshaped(surface));
    window.on("grab", () => this.grabbed(surface));
    window.on("release", () => this.released(surface));
    window.on("maximize", () => this.keeperSized(surface));
    window.on("unmaximize", () => this.keeperSized(surface));
    window.on("focus", () => this.emit(surface.owner, { kind: "focused", id: surface.id }));
    window.on("blur", () => this.emit(surface.owner, { kind: "blurred", id: surface.id }));
    window.on("closed", () => this.lost(surface));
    window.onCloseRequested((request) => this.closeRequested(surface, request));
  }

  reshaped(surface: Surface): void {
    if (!this.keeps(surface)) return;
    const by = surface.ledger.moverOf(
      () => surface.window.getBounds(),
      () => this.glides.gliding(surface),
    );
    if (by === "keeper") this.keeperTook(surface);
    const { moved } = surface.owner;
    moved.set(surface, moved.get(surface) === "keeper" ? "keeper" : by);
    this.newsSoon(surface.owner);
  }

  keeperSized(surface: Surface): void {
    if (!this.keeps(surface)) return;
    this.keeperTook(surface);
    surface.owner.moved.set(surface, "keeper");
    this.newsSoon(surface.owner);
  }

  grabbed(surface: Surface): void {
    surface.ledger.grabbed();
    this.keeperTook(surface);
  }

  released(surface: Surface): void {
    surface.ledger.released();
    if (this.keeps(surface)) this.tellNews(surface.owner);
  }

  keeperTook(surface: Surface): void {
    surface.follows = false;
    this.takeFromGlide(surface);
  }

  closeRequested(surface: Surface, request: CloseRequest): void {
    if (this.disposed || !this.keeps(surface)) return;
    request.preventDefault();
    this.takeFromGlide(surface);
    this.unpaint(surface);
    surface.leaving = true;
    surface.window.hide();
    this.emit(surface.owner, { kind: "closed", id: surface.id });
  }

  broughtHome(sender: SenderLike, id: unknown): void {
    const surface = this.ownerOf(sender)?.surfaces.get(id as SurfaceId);
    if (surface?.leaving) this.discard(surface);
  }

  lost(surface: Surface): void {
    if (!this.keeps(surface)) return;
    this.release(surface);
    this.emit(surface.owner, { kind: "closed", id: surface.id });
  }

  discard(surface: Surface): void {
    this.release(surface);
    if (!surface.window.isDestroyed()) surface.window.destroy();
  }

  release(surface: Surface): void {
    const { owner } = surface;
    if (owner.surfaces.get(surface.id) === surface) {
      owner.surfaces.delete(surface.id);
      owner.order = owner.order.filter((id) => id !== surface.id);
    }
    owner.moved.delete(surface);
    this.takeFromGlide(surface);
  }

  keeps(surface: Surface): boolean {
    const { owner } = surface;
    return (
      this.owners.get(owner.console.id) === owner && owner.surfaces.get(surface.id) === surface
    );
  }

  attend(console: ConsoleWindowLike): Owner {
    const known = this.owners.get(console.id);
    if (known !== undefined) return known;
    const owner: Owner = {
      console,
      surfaces: new Map(),
      moved: new Map(),
      order: [],
      frame: consoleOutline(console, this.ports.screen),
      flight: undefined,
      deskStale: false,
      deskSaid: undefined,
      news: undefined,
    };
    this.owners.set(console.id, owner);
    console.on("reframed", () => this.consoleReframed(owner));
    console.on("grabbed", () => this.landConsole(owner));
    console.on("focused", () => this.consoleCameForward(owner));
    console.on("unloaded", () => this.discardAll(owner));
    console.on("closed", () => this.forget(owner));
    this.stopWatchingScreen ??= this.ports.screen.onChange(() => this.screenChanged());
    return owner;
  }

  consoleReframed(owner: Owner): void {
    if (!this.attends(owner) || owner.console.isMinimized()) return;
    const frame = consoleOutline(owner.console, this.ports.screen);
    const carried = translationBetween(owner.frame, frame);
    owner.frame = frame;
    if (owner.flight !== undefined) return;
    if (carried !== undefined) this.carryFollowers(owner, carried);
    this.deskChanged(owner);
  }

  carryFollowers(owner: Owner, by: ScreenPoint): void {
    if (this.ports.childrenRideWithParent) return;
    for (const surface of owner.surfaces.values()) {
      if (!surface.follows || !surface.window.isVisible()) continue;
      if (surface.window.isMaximized()) continue;
      const at = surface.window.getBounds();
      this.slide(surface, { ...at, ...shifted(at, by) });
    }
  }

  screenChanged(): void {
    for (const owner of this.owners.values()) this.deskChanged(owner);
  }

  deskChanged(owner: Owner): void {
    owner.deskStale = true;
    this.newsSoon(owner);
  }

  newsSoon(owner: Owner): void {
    owner.news ??= this.ports.clock.setTimeout(() => this.tellNews(owner), newsEveryMs);
  }

  tellNews(owner: Owner): void {
    this.ports.clock.clearTimeout(owner.news);
    owner.news = undefined;
    for (const [surface, by] of owner.moved) {
      this.emit(owner, { kind: "moved", id: surface.id, bounds: surface.window.getBounds(), by });
    }
    owner.moved.clear();
    if (owner.deskStale) this.tellDesk(owner);
  }

  tellDesk(owner: Owner): void {
    owner.deskStale = false;
    const desk = this.deskOf(owner);
    const said = deskLayoutKey(desk);
    if (said === owner.deskSaid) return;
    owner.deskSaid = said;
    owner.console.send(surfaceChannels.deskChanged, desk);
  }

  deskOf(owner: Owner): Desk {
    const desk = deskOf(owner.console, this.ports.screen);
    const { stance } = this.ports;
    if (stance === undefined || stance.inFront()) return desk;
    return { ...desk, behind: { keepFree: stance.keptFree().map(wholeRect) } };
  }

  discardAll(owner: Owner): void {
    for (const surface of [...owner.surfaces.values()]) this.discard(surface);
  }

  forget(owner: Owner): void {
    this.abandonFlight(owner);
    this.discardAll(owner);
    this.ports.clock.clearTimeout(owner.news);
    owner.news = undefined;
    this.owners.delete(owner.console.id);
  }

  abandonFlight(owner: Owner): void {
    const { flight } = owner;
    owner.flight = undefined;
    flight?.glide?.halt();
    flight?.settled({ from: flight.from, to: flight.from });
  }

  attends(owner: Owner): boolean {
    return this.owners.get(owner.console.id) === owner;
  }

  emit(owner: Owner, event: SurfaceEvent): void {
    if (!this.disposed && this.attends(owner)) owner.console.send(surfaceChannels.event, event);
  }

  named(owner: Owner, id: SurfaceId): Surface {
    const surface = owner.surfaces.get(id);
    if (surface === undefined || surface.leaving) {
      throw new Error(`no pane outside the window answers to "${id}"`);
    }
    return surface;
  }

  ownerOf(sender: SenderLike): Owner | undefined {
    const console = this.ports.consoles.of(sender);
    return console === undefined || this.disposed ? undefined : this.attend(console);
  }

  askedByConsole<Payload>(act: (owner: Owner, payload: Payload) => unknown) {
    return (sender: SenderLike, payload: unknown): unknown => {
      const owner = this.ownerOf(sender);
      if (owner === undefined) throw new Error("only a console window keeps panes outside itself");
      return act(owner, payload as Payload);
    };
  }

  everySurface(): Surface[] {
    return [...this.owners.values()].flatMap((owner) => [...owner.surfaces.values()]);
  }
}

type DrawsItself = Pick<SurfaceWindowLike, "drawnAfterResize">;

function isAConsole(body: Mobile): body is Owner {
  return "surfaces" in body;
}

function holdsAPane(bounds: ScreenRect): boolean {
  return bounds.width > 0 && bounds.height > 0;
}

function keeperWantsFocus(request: SurfaceShow): boolean {
  return request.origin === "keeper" && request.focus;
}

function holdsTheKeyboard(surface: Surface): boolean {
  return surface.window.isFocused();
}

function isARestack(asked: Restack | readonly SurfaceId[]): asked is Restack {
  return !Array.isArray(asked);
}

// The order of windows is the desktop's to keep. A window it would not place is left where it
// stands rather than turning back a pane that is otherwise out.
function bestEffort(place: () => void): void {
  try {
    place();
  } catch {}
}
