import type { BaseWindow, BrowserWindowConstructorOptions } from "electron";
import type { ScreenRect } from "./channels.ts";

export const surfaceMinimumSize = { width: 200, height: 120 } as const;

export interface SurfaceWindowSpec {
  parent: BaseWindow;
  backdrop: string;
  title: string;
}

export function surfaceWindowOptions(spec: SurfaceWindowSpec): BrowserWindowConstructorOptions {
  return {
    parent: spec.parent,
    modal: false,
    frame: false,
    transparent: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    minimizable: false,
    maximizable: true,
    fullscreenable: false,
    fullscreen: false,
    kiosk: false,
    resizable: true,
    minWidth: surfaceMinimumSize.width,
    minHeight: surfaceMinimumSize.height,
    backgroundColor: spec.backdrop,
    title: spec.title,
  };
}

export type SurfaceSignal =
  | "move"
  | "resize"
  | "grab"
  | "release"
  | "maximize"
  | "unmaximize"
  | "focus"
  | "blur"
  | "closed";

export interface CloseRequest {
  preventDefault(): void;
}

export interface SurfaceWindowLike {
  readonly id: number;
  readonly contentsId: number;
  nativeHandle(): string;
  sourceId(): string;
  moveAbove(sourceId: string): void;
  moveTop(): void;
  // In the band of windows kept above every other, or back at the top of the ordinary ones.
  setAlwaysOnTop(on: boolean): void;
  getBounds(): ScreenRect;
  setBounds(bounds: ScreenRect): void;
  setPosition(x: number, y: number): void;
  setBackgroundColor(color: string): void;
  setTitle(title: string): void;
  setZoomFactor(factor: number): void;
  show(): void;
  showInactive(): void;
  // Shown without being seen yet, for a mover that brings a window's opacity up itself; then
  // told once it stands opaque, and told when it should stop taking the pointer as it leaves.
  showVeiled?(active: boolean): void;
  unveil?(): void;
  leaveThePointer?(): void;
  // Once its page has drawn itself after the next change of the window's size (at once, when it
  // already stands at another size than `since`): the client size in pixels it drew itself at,
  // or nothing when no change comes soon.
  drawnAfterResize?(since?: PixelSize): Promise<PixelSize | undefined>;
  hide(): void;
  focus(): void;
  isFocused(): boolean;
  isVisible(): boolean;
  isMaximized(): boolean;
  isDestroyed(): boolean;
  destroy(): void;
  on(signal: SurfaceSignal, listener: () => void): void;
  onCloseRequested(listener: (request: CloseRequest) => void): void;
}

export type ConsoleSignal = "reframed" | "grabbed" | "focused" | "unloaded" | "closed";

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

export interface ConsoleWindowLike {
  readonly id: number;
  nativeHandle?(): string;
  sourceId(): string;
  bounds(): ScreenRect;
  contentBounds(): ScreenRect;
  isMaximized(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  isFocused(): boolean;
  setBounds(bounds: ScreenRect): void;
  maximize(): void;
  unmaximize(): void;
  zoomFactor(): number;
  focus(): void;
  send(channel: string, payload: unknown): void;
  // Once its page has drawn itself after the next change of the window's size (at once, when it
  // already stands at another size than `since`): the client size in pixels it drew itself at,
  // or nothing when no change comes soon.
  drawnAfterResize?(since?: PixelSize): Promise<PixelSize | undefined>;
  // Fully opaque again, after a mover that had hidden it under its picture stopped mid-move.
  showWhole?(): void;
  on(signal: ConsoleSignal, listener: () => void): void;
}

export const grabEvents = ["will-move", "will-resize"] as const;

// Electron emits `moved` once per finished drag only on Windows; on macOS it is an alias of
// `move`, and neither `moved` nor `resized` exists on Linux.
export function releaseEvents(platform: NodeJS.Platform): readonly ("moved" | "resized")[] {
  if (platform === "win32") return ["moved", "resized"];
  return platform === "darwin" ? ["resized"] : [];
}

export const reframeEvents = ["move", "resize", "maximize", "unmaximize", "restore"] as const;

export const unloadEvents = ["did-navigate", "render-process-gone"] as const;
