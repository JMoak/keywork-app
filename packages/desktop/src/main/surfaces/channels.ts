export const surfaceChannels = {
  desk: "surfaces:desk",
  watchDesk: "surfaces:watch-desk",
  deskChanged: "surfaces:desk-changed",
  show: "surfaces:show",
  hide: "surfaces:hide",
  close: "surfaces:close",
  glide: "surfaces:glide",
  play: "surfaces:play",
  enact: "surfaces:enact",
  craft: "surfaces:craft",
  craftChanged: "surfaces:craft-changed",
  focus: "surfaces:focus",
  focusConsole: "surfaces:focus-console",
  stack: "surfaces:stack",
  frame: "surfaces:frame",
  backdrop: "surfaces:backdrop",
  moveConsole: "surfaces:move-console",
  event: "surfaces:event",
  broughtHome: "surfaces:brought-home",
  leaving: "surfaces:leaving",
} as const;

export const surfaceFramePrefix = "kw-surface:";
export const surfacePageUrl = "about:blank";

export type SurfaceId = string;

export type SurfaceOrigin = "keeper" | "creature";

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface ScreenRect extends ScreenPoint {
  readonly width: number;
  readonly height: number;
}

export interface DeskDisplay {
  readonly bounds: ScreenRect;
  readonly workArea: ScreenRect;
  readonly scaleFactor: number;
}

// While the stead stands behind the keeper's other work. The rectangles kept free are what stands
// for the app there, the companion or the small stead, and no pane is seated over them.
export interface Behind {
  readonly keepFree: readonly ScreenRect[];
}

// While the console is the ground of the screen, panes stand over its own window. The page lays
// this over the desk it is told; the host never sends it.
export interface OverTheGround {
  readonly window: ScreenRect;
  readonly keepFree: readonly ScreenRect[];
  readonly sizedBy: ScreenRect;
  readonly foot?: TownFoot | undefined;
}

export interface TownFoot {
  readonly town: ScreenRect;
  readonly over: ScreenRect;
}

export interface Desk {
  readonly console: ScreenRect;
  readonly consoleMaximized: boolean;
  readonly workArea: ScreenRect;
  readonly displays: readonly DeskDisplay[];
  readonly cursor: ScreenPoint;
  readonly behind?: Behind | undefined;
  readonly ground?: OverTheGround | undefined;
}

export interface SurfaceShow {
  readonly id: SurfaceId;
  readonly bounds: ScreenRect;
  readonly origin: SurfaceOrigin;
  readonly focus: boolean;
  readonly follows: boolean;
  readonly backdrop: string;
  readonly title: string;
  // The colour of the window's own frame as #rrggbb, where the desktop draws one; none when absent.
  readonly frame?: string | undefined;
  // Above every other window, other apps' included, without taking the keyboard.
  readonly onTop?: boolean | undefined;
}

export interface SurfaceMove {
  readonly id: SurfaceId;
  readonly bounds: ScreenRect;
}

// A restacking: the panes bottom to top, and whether they go above every other window.
export interface Restack {
  readonly bottomToTop: readonly SurfaceId[];
  readonly onTop?: boolean | undefined;
}

export interface Glide {
  readonly moves: readonly SurfaceMove[];
  readonly durationMs: number;
}

// One pane's part in a play: where it goes, how long after the play starts it sets off, and how
// long it takes. A play is handed over whole, so its timing does not ride on the page's timers.
export interface PlayPart {
  readonly id: SurfaceId;
  readonly bounds: ScreenRect;
  readonly atMs: number;
  readonly durationMs: number;
}

export interface Play {
  readonly parts: readonly PlayPart[];
}

export interface Spring {
  readonly durationMs: number;
  readonly bounce: number;
}

// How a pane's first showing looks. A glide starts whole at a rect and travels; a lift fades in
// a short step below its seat; a pop and an unfold are drawn scaled, in its seat or out of a rect.
export type Arriving =
  | { readonly style: "glide"; readonly from: ScreenRect; readonly fadeMs: number }
  | { readonly style: "lift"; readonly byPx: number; readonly fadeMs: number }
  | {
      readonly style: "pop";
      readonly fromScale: number;
      readonly fadeMs: number;
      readonly bounce: number;
    }
  | {
      readonly style: "unfold";
      readonly from: ScreenRect;
      readonly fadeMs: number;
      readonly bounce: number;
    };

export interface Entering {
  readonly show: SurfaceShow;
  readonly how: Arriving;
}

export type LeavingStyle = "glide" | "sink" | "fold";

export interface Leaving {
  readonly style: LeavingStyle;
  readonly fadeMs: number;
}

// A stop on the way: the pane travels to this rect first, and `thenMs` after setting off goes on
// to where its part ends, over `finishMs`, keeping the speed it has.
export interface Via {
  readonly at: ScreenRect;
  readonly thenMs: number;
  readonly finishMs: number;
}

// One pane's part in an act, in screen coordinates: where it ends at its real size, when it sets
// off after the act begins, and the spring it travels on. With `entering` it is shown as part of
// the act; with `leaving` it is hidden when its part ends; `via` is only for a pane already out.
export interface ActPart {
  readonly id: SurfaceId;
  readonly to: ScreenRect;
  readonly atMs: number;
  readonly spring: Spring;
  readonly entering?: Entering | undefined;
  readonly leaving?: Leaving | undefined;
  readonly via?: Via | undefined;
}

export const smallMoves = [
  "nudge",
  "nod",
  "shake",
  "hop",
  "lean",
  "settle",
  "breathe",
  "recoil",
] as const;

export type SmallMoveName = (typeof smallMoves)[number];

export interface SmallMove {
  readonly id: SurfaceId;
  readonly name: SmallMoveName;
  readonly toward?: ScreenPoint | undefined;
  readonly atMs?: number | undefined;
  readonly strength?: number | undefined;
}

// A whole act, handed over at once so that none of its timing rides on the page's timers.
export interface ConsolePart {
  readonly to: ScreenRect;
  readonly atMs: number;
  readonly spring: Spring;
  readonly maximized: boolean;
}

export interface Act {
  readonly parts: readonly ActPart[];
  readonly moves: readonly SmallMove[];
  readonly console?: ConsolePart | undefined;
}

// What the host can do with an act: play it whole on its own clock, draw a pane scaled, and
// carry an act's windows above every other window for the journey.
export interface Stagecraft {
  readonly wholeActs: boolean;
  readonly scaled: boolean;
  readonly above?: boolean | undefined;
}

export const noStagecraft: Stagecraft = { wholeActs: false, scaled: false };

export interface ConsoleStand {
  readonly bounds: ScreenRect;
  readonly maximized: boolean;
}

export interface ConsoleMove extends ConsoleStand {
  readonly durationMs: number;
}

export interface ConsoleMoved {
  readonly from: ConsoleStand;
  readonly to: ConsoleStand;
}

export type SurfaceMover = "keeper" | "host";

export type SurfaceEvent =
  | { readonly kind: "ready"; readonly id: SurfaceId }
  | {
      readonly kind: "moved";
      readonly id: SurfaceId;
      readonly bounds: ScreenRect;
      readonly by: SurfaceMover;
    }
  | { readonly kind: "shown"; readonly id: SurfaceId }
  | { readonly kind: "focused"; readonly id: SurfaceId }
  | { readonly kind: "blurred"; readonly id: SurfaceId }
  | { readonly kind: "closed"; readonly id: SurfaceId };

export interface SurfacesPort {
  desk(): Promise<Desk>;
  onDeskChanged(listener: (desk: Desk) => void): () => void;
  show(request: SurfaceShow): Promise<void>;
  hide(id: SurfaceId): Promise<void>;
  close(id: SurfaceId): Promise<void>;
  glide(glide: Glide): Promise<void>;
  play?(play: Play): Promise<void>;
  enact?(act: Act): Promise<void>;
  craft?(): Promise<Stagecraft>;
  onCraftChanged?(listener: (craft: Stagecraft) => void): () => void;
  focus(id: SurfaceId): Promise<void>;
  focusConsole(): Promise<void>;
  stack?(bottomToTop: readonly SurfaceId[], onTop?: boolean): Promise<void>;
  frame?(id: SurfaceId, frame: string | undefined): Promise<void>;
  // The colour a window shows before its page has painted, as when it grows.
  backdrop?(id: SurfaceId, backdrop: string): Promise<void>;
  moveConsole?(move: ConsoleMove): Promise<ConsoleMoved>;
  onLeaving?(listener: () => void): () => void;
  onEvent(listener: (event: SurfaceEvent) => void): () => void;
}

export function isSurfaceFrame(frameName: string): boolean {
  return frameName.startsWith(surfaceFramePrefix);
}
