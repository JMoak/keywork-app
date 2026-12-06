import type { BaseWindow, BrowserWindowConstructorOptions } from "electron";
import type { PanelMenuAction, PanelRect } from "./channels.ts";

export const panelFirstSize = { width: 360, height: 260 } as const;

export interface PanelWindowSpec {
  readonly platform: NodeJS.Platform;
  readonly owner: BaseWindow | undefined;
  readonly backdrop: string;
  readonly title: string;
}

// No frame, on top of other apps, off the taskbar. On Windows it is owned by a window that is
// never shown, which keeps it out of the task switcher and apart from the console's minimising,
// and it cannot be activated by a click, so pressing it leaves the keyboard where it was.
export function panelWindowOptions(spec: PanelWindowSpec): BrowserWindowConstructorOptions {
  return {
    ...panelFirstSize,
    ...(spec.owner !== undefined && { parent: spec.owner }),
    modal: false,
    frame: false,
    transparent: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    acceptFirstMouse: true,
    backgroundColor: spec.backdrop,
    title: spec.title,
    ...(spec.platform === "darwin" ? { type: "panel", hiddenInMissionControl: true } : {}),
    ...(spec.platform === "win32" ? { focusable: false } : {}),
  };
}

export type PanelEvent = "closed" | "blur" | "focus";

export interface PanelMenuItem {
  readonly label: string;
  readonly action: PanelMenuAction;
  readonly enabled: boolean;
  readonly separatedAbove?: boolean | undefined;
}

export interface PanelWindowLike {
  readonly contentsId: number;
  getBounds(): PanelRect;
  setBounds(bounds: PanelRect): void;
  setBackgroundColor(color: string): void;
  floatAbove(): void;
  // Brought to this opacity over `ms`, from where it stands now.
  fadeTo(opacity: number, ms: number): Promise<void>;
  showInactive(): void;
  hide(): void;
  isVisible(): boolean;
  takeKeyboard(): void;
  yieldKeyboard(): void;
  isFocused(): boolean;
  isDestroyed(): boolean;
  destroy(): void;
  on(event: PanelEvent, listener: () => void): void;
  popup(
    items: readonly PanelMenuItem[],
    at: { readonly x: number; readonly y: number },
    chose: (action: PanelMenuAction) => void,
  ): void;
}
