import { app, BrowserWindow, ipcMain, powerMonitor } from "electron";
import { type ForegroundMoved, hostChannels } from "../shared/channels.ts";
import { trustedIpc } from "./app-page.ts";
import { type ForegroundFeed, handleOf } from "./companion/foreground.ts";

export interface PauseSeams {
  readonly foreground: ForegroundFeed | undefined;
  consoles(): readonly BrowserWindow[];
}

export interface PauseWatch {
  dispose(): void;
}

// The least the feed needs to find the keeper's pauses and where he has been: how many seconds
// the system has gone without input, and that the foreground window changed, saying only whether
// it is one of this app's windows. Nothing says what he typed, pressed or moved to.
export function watchPauses(seams: PauseSeams): PauseWatch {
  trustedIpc().handle(hostChannels.idleSeconds, () => powerMonitor.getSystemIdleTime());
  let foreground = seams.foreground?.window();
  const tellTheConsoles = (moved: ForegroundMoved): void => {
    for (const console of seams.consoles()) {
      if (!console.webContents.isDestroyed()) {
        console.webContents.send(hostChannels.foregroundMoved, moved);
      }
    }
  };
  const unfollow = seams.foreground?.onChange(() => {
    const now = seams.foreground?.window();
    if (now === foreground) return;
    foreground = now;
    tellTheConsoles({ ours: now !== undefined && oneOfOurs(now) });
  });
  const leftTheApp = (): void => {
    setImmediate(() => {
      if (BrowserWindow.getFocusedWindow() === null) tellTheConsoles({ ours: false });
    });
  };
  app.on("browser-window-blur", leftTheApp);
  return {
    dispose: () => {
      ipcMain.removeHandler(hostChannels.idleSeconds);
      app.off("browser-window-blur", leftTheApp);
      unfollow?.();
    },
  };
}

function oneOfOurs(handle: string): boolean {
  return BrowserWindow.getAllWindows().some(
    (window) => !window.isDestroyed() && handleOf(window.getNativeWindowHandle()) === handle,
  );
}
