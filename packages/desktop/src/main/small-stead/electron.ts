import { join } from "node:path";
import {
  app,
  BaseWindow,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  type Display,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  screen,
  systemPreferences,
  type WebContents,
} from "electron";
import { trustedIpc } from "../app-page.ts";
import type { DisplayLike, Point } from "../companion/placement.ts";
import { fileSeams } from "../system.ts";
import { smallSteadChannels } from "./channels.ts";
import { nativeFeedHost, nativeFeedMode, previewFeed } from "./native-feed.ts";
import { nativeFeedBounds, nativeResultBounds } from "./placement.ts";
import { positionBook } from "./positions.ts";
import {
  type PlacePreview,
  type SenderLike,
  type SmallSteadIpc,
  startSmallStead,
} from "./service.ts";
import { type PanelMenuItem, type PanelWindowLike, panelWindowOptions } from "./window.ts";

export interface ElectronSmallSteadSeams {
  readonly platform: NodeJS.Platform;
  readonly userData: string;
  readonly backdrop: string;
  consoles(): readonly BrowserWindow[];
  showConsole(): void;
}

export interface SmallSteadDoor {
  windowOptions(opener: WebContents): BrowserWindowConstructorOptions | undefined;
  adopt(opener: WebContents, child: BrowserWindow): void;
  holds(contents: WebContents): boolean;
}

export interface ElectronSmallStead {
  readonly door: SmallSteadDoor;
  keptFree(): readonly { x: number; y: number; width: number; height: number }[];
  heardTheKey(): boolean;
  dispose(): void;
}

export function startElectronSmallStead(seams: ElectronSmallSteadSeams): ElectronSmallStead {
  const isConsole = (sender: SenderLike): boolean =>
    seams
      .consoles()
      .some((console) => !console.isDestroyed() && console.webContents.id === sender.id);
  const owner = hiddenOwner(seams.platform);
  const host = nativeFeedHost(seams.platform, app.isPackaged, process.resourcesPath, process.env);
  const { workspace, explorer, previewOnShow } = nativeFeedMode(app.isPackaged, process.env);
  const service = startSmallStead({
    ...(host !== undefined && {
      previewOnShow,
      preview: (ended, pressed, panel) => {
        const { id, workArea, scaleFactor } = screen.getDisplayMatching(panel);
        const area = screen.dipToScreenRect(null, workArea);
        const bounds = nativeFeedBounds(screen.dipToScreenRect(null, panel), area, scaleFactor);
        if (!bounds) return;
        const reserved = screen.screenToDipRect(null, bounds);
        if (screen.getDisplayMatching(reserved).id !== id) return;
        const reduced = () => systemPreferences.getAnimationSettings().prefersReducedMotion;
        const result: PlacePreview = (done, act, currentPanel) => {
          if (screen.getDisplayMatching(currentPanel).id !== id) return;
          const slot = nativeResultBounds(screen.dipToScreenRect(null, currentPanel), bounds, area);
          if (!slot) return;
          const resultRect = screen.screenToDipRect(null, slot);
          if (screen.getDisplayMatching(resultRect).id !== id) return;
          return {
            ...previewFeed(host, done, act, reduced(), slot, true),
            reserved: resultRect,
          };
        };
        return {
          ...previewFeed(host, ended, pressed, reduced(), bounds, explorer),
          reserved,
          explorer,
          ...(workspace && { result }),
        };
      },
    }),
    screen: {
      displays: () => screen.getAllDisplays().map(displayLike),
      cursor: cursorPoint,
      onChange: (listener) => {
        screen.on("display-added", listener);
        screen.on("display-removed", listener);
        screen.on("display-metrics-changed", listener);
        return () => {
          screen.off("display-added", listener);
          screen.off("display-removed", listener);
          screen.off("display-metrics-changed", listener);
        };
      },
    },
    book: positionBook(join(seams.userData, "small-stead.json"), fileSeams),
    ipc: electronIpc(),
    isConsole,
    showConsole: seams.showConsole,
    log: (line) => console.warn(line),
  });
  return {
    door: {
      windowOptions: (opener) =>
        isConsole(opener)
          ? panelWindowOptions({
              platform: seams.platform,
              owner: owner.window(),
              backdrop: seams.backdrop,
              title: app.getName(),
            })
          : undefined,
      adopt: (opener, child) => {
        if (!isConsole(opener)) return child.destroy();
        service.adopt(openerLike(opener), panelLike(child, seams.platform));
      },
      holds: (contents) => service.holds(contents.id),
    },
    keptFree: service.keptFree,
    heardTheKey: service.heardTheKey,
    dispose: () => {
      service.dispose();
      owner.dispose();
    },
  };
}

// Only Windows needs an owner: there an owned window is left off the taskbar and out of the task
// switcher, and one owned by a window never shown is never hidden with a minimised console.
function hiddenOwner(platform: NodeJS.Platform) {
  let hidden: BaseWindow | undefined;
  return {
    window: (): BaseWindow | undefined => {
      if (platform !== "win32") return undefined;
      if (hidden === undefined || hidden.isDestroyed()) hidden = new BaseWindow(neverShown);
      return hidden;
    },
    dispose: () => {
      if (hidden !== undefined && !hidden.isDestroyed()) hidden.destroy();
    },
  };
}

const neverShown = {
  show: false,
  frame: false,
  skipTaskbar: true,
  focusable: false,
  width: 1,
  height: 1,
} as const;

function openerLike(contents: WebContents) {
  return {
    id: contents.id,
    send: (channel: string, payload: unknown) => {
      if (!contents.isDestroyed()) contents.send(channel, payload);
    },
    isDestroyed: () => contents.isDestroyed(),
  };
}

// Windows activates a window on any click unless it cannot take focus, so there the panel can
// take the keyboard only when he asks for it, and gives it up as soon as he leaves it.
function panelLike(window: BrowserWindow, platform: NodeJS.Platform): PanelWindowLike {
  const focusOnlyWhenAsked = platform === "win32";
  return {
    contentsId: window.webContents.id,
    getBounds: () => window.getBounds(),
    setBounds: (bounds) => window.setBounds(bounds),
    setBackgroundColor: (color) => window.setBackgroundColor(color),
    floatAbove: () => window.setAlwaysOnTop(true, "floating"),
    fadeTo: fadingOf(window),
    showInactive: () => window.showInactive(),
    hide: () => window.hide(),
    isVisible: () => window.isVisible(),
    takeKeyboard: () => {
      if (focusOnlyWhenAsked) {
        window.setFocusable(true);
        window.setSkipTaskbar(true);
      }
      window.focus();
    },
    yieldKeyboard: () => {
      if (window.isFocused()) window.blur();
      if (focusOnlyWhenAsked) window.setFocusable(false);
    },
    isFocused: () => window.isFocused(),
    isDestroyed: () => window.isDestroyed(),
    destroy: () => window.destroy(),
    on: (event, listener) => void window.on(event as "closed", listener),
    popup: (items, at, chose) =>
      Menu.buildFromTemplate(menuTemplate(items, chose)).popup({ window, x: at.x, y: at.y }),
  };
}

const fadeStepMs = 16;

// Opacity brought along in steps of a frame; a fade asked for while another runs takes over from
// where that one stands. Where the system cannot fade a window, it simply stands at the end.
function fadingOf(window: BrowserWindow): PanelWindowLike["fadeTo"] {
  let running: { readonly timer: ReturnType<typeof setInterval>; done(): void } | undefined;
  const stop = (): void => {
    if (running === undefined) return;
    clearInterval(running.timer);
    running.done();
    running = undefined;
  };
  return (opacity, ms) => {
    stop();
    if (window.isDestroyed()) return Promise.resolve();
    const from = window.getOpacity();
    if (ms <= 0 || from === opacity) {
      window.setOpacity(opacity);
      return Promise.resolve();
    }
    const startedAt = Date.now();
    return new Promise((done) => {
      const timer = setInterval(() => {
        if (window.isDestroyed()) return stop();
        const along = Math.min(1, (Date.now() - startedAt) / ms);
        window.setOpacity(from + (opacity - from) * along);
        if (along >= 1) stop();
      }, fadeStepMs);
      running = { timer, done };
    });
  };
}

function menuTemplate(
  items: readonly PanelMenuItem[],
  chose: (action: PanelMenuItem["action"]) => void,
): MenuItemConstructorOptions[] {
  return items.flatMap((item): MenuItemConstructorOptions[] => [
    ...(item.separatedAbove === true ? [{ type: "separator" as const }] : []),
    { label: item.label, enabled: item.enabled, click: () => chose(item.action) },
  ]);
}

function electronIpc(): SmallSteadIpc {
  const ipc = trustedIpc();
  return {
    handle: (channel, handler) =>
      ipc.handle(channel, (event, payload: unknown) => handler({ id: event.sender.id }, payload)),
    on: (channel, listener) =>
      ipc.on(channel, (event, payload: unknown) => listener({ id: event.sender.id }, payload)),
    release: () => {
      for (const channel of Object.values(smallSteadChannels)) {
        ipcMain.removeHandler(channel);
        ipcMain.removeAllListeners(channel);
      }
    },
  };
}

function displayLike(display: Display): DisplayLike {
  return {
    id: display.id,
    bounds: display.bounds,
    workArea: display.workArea,
    scaleFactor: display.scaleFactor,
  };
}

function cursorPoint(): Point | undefined {
  try {
    return screen.getCursorScreenPoint();
  } catch {
    return undefined;
  }
}
