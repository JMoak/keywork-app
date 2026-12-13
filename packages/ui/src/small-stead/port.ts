// The host's side of the small stead, as the desktop's preload hands it to the console's page.
// The page draws the panel in a window it opens itself (`smallSteadFrame`); the host places that
// window, remembers where he left it and keeps other windows from being seated over it.

export const smallSteadFrame = "kw-small-stead";

export const smallSteadPageUrl = "about:blank";

export interface PanelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SmallSteadStand {
  readonly shown: boolean;
  readonly width: number;
  readonly height: number;
  readonly backdrop?: string | undefined;
  readonly inThePlaceOf?: PanelRect | undefined;
  readonly fadeMs?: number | undefined;
}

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
