import { app, BrowserWindow, ipcMain, type WebContents } from "electron";
import { hostChannels } from "../shared/channels.ts";
import { trustedIpc } from "./app-page.ts";
import { type ForegroundFeed, handleOf } from "./companion/foreground.ts";
import { type Stance, type StanceFacts, stanceRelay } from "./stance.ts";

export interface StanceSeams {
  readonly foreground: ForegroundFeed | undefined;
  consoles(): readonly BrowserWindow[];
  onConsolesChanged(listener: () => void): () => void;
  holdsPane(contents: WebContents): boolean;
}

export interface StanceWatch {
  now(): Stance;
  onChange(listener: (stance: Stance) => void): () => void;
  dispose(): void;
}

export function watchStance(seams: StanceSeams): StanceWatch {
  const relay = stanceRelay(() => factsOf(seams));
  let due: NodeJS.Immediate | undefined;
  const soon = (): void => {
    due ??= setImmediate(() => {
      due = undefined;
      relay.changed();
    });
  };
  const tellTheConsoles = relay.onChange((stance) => {
    for (const console of seams.consoles()) {
      if (!console.webContents.isDestroyed()) {
        console.webContents.send(hostChannels.stanceChanged, stance);
      }
    }
  });
  trustedIpc().handle(hostChannels.stance, () => relay.now());
  app.on("browser-window-focus", soon);
  app.on("browser-window-blur", soon);
  const unfollowConsoles = seams.onConsolesChanged(soon);
  const unfollowForeground = seams.foreground?.onChange(soon);
  return {
    now: () => relay.now(),
    onChange: (listener) => relay.onChange(listener),
    dispose: () => {
      if (due !== undefined) clearImmediate(due);
      tellTheConsoles();
      ipcMain.removeHandler(hostChannels.stance);
      app.off("browser-window-focus", soon);
      app.off("browser-window-blur", soon);
      unfollowConsoles();
      unfollowForeground?.();
    },
  };
}

function factsOf(seams: StanceSeams): StanceFacts {
  const live = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
  const focused = BrowserWindow.getFocusedWindow();
  return {
    consoles: seams
      .consoles()
      .filter((console) => !console.isDestroyed())
      .map((console) => ({
        handle: nativeHandleOf(console),
        visible: console.isVisible(),
        minimized: console.isMinimized(),
      })),
    panes: live
      .filter((window) => window.isVisible() && seams.holdsPane(window.webContents))
      .map(nativeHandleOf),
    focused: focused === null || focused.isDestroyed() ? undefined : nativeHandleOf(focused),
    foreground: seams.foreground?.window(),
  };
}

function nativeHandleOf(window: BrowserWindow): string {
  return handleOf(window.getNativeWindowHandle());
}
