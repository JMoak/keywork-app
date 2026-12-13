// The small stead: a panel the console's page draws in a window of its own, on top of other apps.
// It is its own kind of window, never a pane outside: never seated, never arranged, never taken
// in with a set. The page decides when it stands and what size it wants; main places it,
// remembers where the keeper left it and keeps windows from being seated over it.

export const smallSteadFrame = "kw-small-stead";

export const smallSteadChannels = {
  stand: "small-stead:stand",
  drag: "small-stead:drag",
  dragEnd: "small-stead:drag-end",
  forward: "small-stead:forward",
  keyboard: "small-stead:keyboard",
  placed: "small-stead:placed",
  key: "small-stead:key",
  menu: "small-stead:menu",
  previewFeed: "small-stead:preview-feed",
  previewPress: "small-stead:preview-press",
  previewResult: "small-stead:preview-result",
  resultPress: "small-stead:result-press",
  menuChose: "small-stead:menu-chose",
} as const;

export interface PanelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// What the page asks for: whether the panel stands, the size it wants in the app's units, and the
// colour to show before the page has drawn; when the companion turns into it, the companion's place
// to take; and, when it comes or goes as a turn between the two, how long it fades.
export interface SmallSteadStand {
  readonly shown: boolean;
  readonly width: number;
  readonly height: number;
  readonly backdrop?: string | undefined;
  readonly inThePlaceOf?: PanelRect | undefined;
  readonly fadeMs?: number | undefined;
}

// The panel's own menu, opened at a point of the panel: whether the companion can take its place,
// and whether the panel stands at its larger size.
export interface PanelMenuAsk {
  readonly x: number;
  readonly y: number;
  readonly companion: boolean;
  readonly large: boolean;
}

export type PanelMenuAction =
  | "preview"
  | "previewExplorer"
  | "previewWorkspace"
  | "resultClosed"
  | "resultFailed"
  | "previewClosed"
  | "previewFailed"
  | "forward"
  | "companion"
  | "size"
  | "off";

export interface SmallSteadPlaced {
  readonly shown: boolean;
  readonly bounds: PanelRect | undefined;
  readonly holdsKeyboard: boolean;
}

export interface PreviewPress {
  readonly revision: number;
  readonly token: number;
}

export interface PanelDrag {
  readonly dx: number;
  readonly dy: number;
}

// The page's side of the panel, as the preload hands it over.
export interface SmallSteadPort {
  stand(stand: SmallSteadStand): Promise<SmallSteadPlaced>;
  drag(delta: PanelDrag): void;
  dragEnd(): void;
  forward(): Promise<void>;
  keyboard(hold: boolean): Promise<SmallSteadPlaced>;
  onPlaced(listener: (placed: SmallSteadPlaced) => void): () => void;
  onKey(listener: () => void): () => void;
  previewFeed?(scene: string | null, revision?: number): void;
  onPreviewPress?(receive: (press: PreviewPress) => void): () => void;
  previewResult?(scene: string | null, revision?: number): void;
  onResultPress?(receive: (press: PreviewPress) => void): () => void;
  openMenu(ask: PanelMenuAsk): void;
  onMenu(listener: (action: PanelMenuAction) => void): () => void;
}

export function isSmallSteadFrame(frameName: string): boolean {
  return frameName === smallSteadFrame;
}
