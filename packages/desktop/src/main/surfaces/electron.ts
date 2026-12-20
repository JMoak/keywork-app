import { win32 } from "node:path";
import {
  app,
  BaseWindow,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  type Display,
  ipcMain,
  screen,
  type WebContents,
  webContents,
} from "electron";
import { trustedIpc } from "../app-page.ts";
import { displaySessionOf, floatsNatively } from "../companion/session.ts";
import { installTextMenu } from "../text-menu.ts";
import { type DeskDisplay, type ScreenPoint, surfaceChannels } from "./channels.ts";
import {
  type HelperPipes,
  helperPipes,
  type PanesHelper,
  panesHelper,
  plansArguments,
} from "./helper.ts";
import { framePacer, glideFrameMs, timerLatenessOn } from "./pacer.ts";
import {
  type IpcPort,
  type ScreenPort,
  type StanceSense,
  type SurfaceService,
  startSurfaces,
} from "./surfaces.ts";
import {
  type ConsoleWindowLike,
  grabEvents,
  type PixelSize,
  reframeEvents,
  releaseEvents,
  type SurfaceWindowLike,
  surfaceWindowOptions,
  unloadEvents,
} from "./window.ts";

export interface ElectronSurfaceSeams {
  platform: NodeJS.Platform;
  sessionType: string | undefined;
  backdrop: string;
  waylandDisplay?: string | undefined;
  ozonePlatform?: string | undefined;
  moverPath?: string | undefined;
  logMover?(reason: string): void;
  openMover?: ((path: string, withArguments?: readonly string[]) => HelperPipes) | undefined;
  worksBehind?: boolean | undefined;
  stance?: StanceSense | undefined;
}

export interface SurfaceDoor {
  windowOptions(opener: WebContents): BrowserWindowConstructorOptions | undefined;
  adopt(opener: WebContents, child: BrowserWindow, frameName: string): void;
  holds(contents: WebContents): boolean;
}

export interface ElectronSurfaces {
  door: SurfaceDoor;
  standingChanged(): void;
  dispose(): void;
}

export function startElectronSurfaces(seams: ElectronSurfaceSeams): ElectronSurfaces {
  const helper = moverHelper(seams);
  const owner = panesOwner(seams);
  const service = startSurfaces({
    childrenRideWithParent: seams.platform === "darwin",
    panesStandAlone: owner.standsAlone,
    stance: seams.stance,
    screen: electronScreen(),
    consoles: { of: (sender) => consoleShowing(webContents.fromId(sender.id)) },
    ipc: electronIpc(),
    clock: {
      now: () => performance.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
    },
    everyFrame: framePacer(
      {
        now: () => performance.now(),
        defer: (run) => void setImmediate(run),
        sleep: (run, ms) => void setTimeout(run, ms),
      },
      { frameMs: glideFrameMs, timerLatenessMs: timerLatenessOn(seams.platform) },
    ),
    helper,
  });
  return {
    door: surfaceDoor(seams, service, owner),
    standingChanged: () => service.standingChanged(),
    dispose: () => {
      service.dispose();
      helper?.close();
      owner.dispose();
    },
  };
}

interface PanesOwner {
  readonly standsAlone: boolean;
  of(console: BrowserWindow): BaseWindow;
  dispose(): void;
}

// On Windows a window owned by another hides when its owner is minimised and is destroyed with
// it, so where the app works behind other work its panes are owned by a window that is never
// shown, which also keeps them off the taskbar. Elsewhere they stay the console's: an X11 window
// manager may stack a window transient for an unmapped one anywhere, and macOS orders a child
// window out with a parent that is not on screen.
function panesOwner(seams: ElectronSurfaceSeams): PanesOwner {
  const standsAlone = seams.worksBehind === true && seams.platform === "win32";
  let hidden: BaseWindow | undefined;
  return {
    standsAlone,
    of: (console) => {
      if (!standsAlone) return console;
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

export function placesWindows(seams: ElectronSurfaceSeams): boolean {
  return floatsNatively(
    displaySessionOf({
      platform: seams.platform,
      sessionType: seams.sessionType,
      waylandDisplay: seams.waylandDisplay ?? process.env.WAYLAND_DISPLAY,
      ozonePlatform: seams.ozonePlatform ?? app.commandLine.getSwitchValue("ozone-platform"),
    }),
  );
}

// The helper is a Win32 program, named by an absolute path so that nothing on the search path
// can stand in for it. One that is lost later is started again the way it was started here.
function moverHelper(seams: ElectronSurfaceSeams): PanesHelper | undefined {
  const path = seams.moverPath;
  if (seams.platform !== "win32" || path === undefined) return undefined;
  if (!win32.isAbsolute(path)) {
    seams.logMover?.(`not an absolute path: ${path}`);
    return undefined;
  }
  try {
    const open = seams.openMover ?? helperPipes;
    return panesHelper(
      open(path, plansArguments),
      process.pid,
      (news, kind) => {
        console.warn(news);
        if (kind !== "motion") seams.logMover?.(news);
      },
      () => open(path),
      () => open(path, plansArguments),
    );
  } catch (cause) {
    seams.logMover?.(`could not start ${path}: ${cause}`);
    return undefined;
  }
}

function surfaceDoor(
  seams: ElectronSurfaceSeams,
  service: SurfaceService,
  owner: PanesOwner,
): SurfaceDoor {
  return {
    windowOptions: (opener) => {
      const console = BrowserWindow.fromWebContents(opener);
      if (console === null || !placesWindows(seams)) return undefined;
      return {
        ...surfaceWindowOptions({
          parent: owner.of(console),
          backdrop: service.backdrop() ?? seams.backdrop,
          title: app.getName(),
        }),
        ...(seams.platform === "win32" ? { opacity: 0, focusable: false } : {}),
      };
    },
    adopt: (opener, child, frameName) => {
      const parent = BrowserWindow.fromWebContents(opener);
      if (parent === null) return child.destroy();
      installTextMenu(child);
      allowOneMoreChild(opener, child);
      service.adopt(consoleLike(parent), surfaceLike(child, seams.platform), frameName);
    },
    holds: (contents) => service.holds(contents.id),
  };
}

// Electron listens on the opener once for every window it opens, and Node warns past ten.
function allowOneMoreChild(opener: WebContents, child: BrowserWindow): void {
  opener.setMaxListeners(opener.getMaxListeners() + 1);
  child.once("closed", () => {
    if (!opener.isDestroyed()) opener.setMaxListeners(opener.getMaxListeners() - 1);
  });
}

function consoleShowing(contents: WebContents | undefined): ConsoleWindowLike | undefined {
  const window = contents === undefined ? null : BrowserWindow.fromWebContents(contents);
  return window === null ? undefined : consoleLike(window);
}

function consoleLike(window: BrowserWindow): ConsoleWindowLike {
  const contents = window.webContents;
  return {
    id: window.id,
    nativeHandle: () => handleOf(window),
    sourceId: () => window.getMediaSourceId(),
    bounds: () => window.getBounds(),
    contentBounds: () => window.getContentBounds(),
    isMaximized: () => window.isMaximized(),
    isMinimized: () => window.isMinimized(),
    isVisible: () => window.isVisible(),
    isFocused: () => window.isFocused(),
    setBounds: (bounds) => window.setBounds(bounds),
    maximize: () => window.maximize(),
    unmaximize: () => window.unmaximize(),
    zoomFactor: () => contents.getZoomFactor(),
    focus: () => window.focus(),
    send: (channel, payload) => {
      if (!window.isDestroyed() && !contents.isDestroyed()) contents.send(channel, payload);
    },
    drawnAfterResize: (since) => drawnAfterResize(contents, since),
    showWhole: () => {
      if (!window.isDestroyed()) window.setOpacity(1);
    },
    on: (signal, listener) => {
      if (signal === "reframed") onEach(window, reframeEvents, listener);
      else if (signal === "grabbed") onEach(window, grabEvents, listener);
      else if (signal === "focused") onEach(window, ["focus"], listener);
      else if (signal === "unloaded") onEach(contents, unloadEvents, listener);
      else window.on("closed", listener);
    },
  };
}

function surfaceLike(window: BrowserWindow, platform: NodeJS.Platform): SurfaceWindowLike {
  const contents = window.webContents;
  return {
    id: window.id,
    contentsId: contents.id,
    nativeHandle: () => handleOf(window),
    sourceId: () => window.getMediaSourceId(),
    moveAbove: (sourceId) => window.moveAbove(sourceId),
    moveTop: () => window.moveTop(),
    setAlwaysOnTop: (on) => window.setAlwaysOnTop(on),
    getBounds: () => window.getBounds(),
    setBounds: (bounds) => window.setBounds(bounds),
    setPosition: (x, y) => window.setPosition(x, y),
    setBackgroundColor: (color) => window.setBackgroundColor(color),
    setTitle: (title) => window.setTitle(title),
    setZoomFactor: (factor) => contents.setZoomFactor(factor),
    ...surfaceVisibility(window, platform),
    drawnAfterResize: (since) => drawnAfterResize(contents, since),
    focus: () => window.focus(),
    isFocused: () => window.isFocused(),
    isVisible: () => window.isVisible(),
    isMaximized: () => window.isMaximized(),
    isDestroyed: () => window.isDestroyed(),
    destroy: () => window.destroy(),
    on: (signal, listener) => {
      if (signal === "grab") onEach(window, grabEvents, listener);
      else if (signal === "release") onEach(window, releaseEvents(platform), listener);
      else onEach(window, [signal], listener);
    },
    onCloseRequested: (listener) => void window.on("close", listener),
  };
}

function surfaceVisibility(
  window: BrowserWindow,
  platform: NodeJS.Platform,
): Pick<
  SurfaceWindowLike,
  "show" | "showInactive" | "hide" | "showVeiled" | "unveil" | "leaveThePointer"
> {
  if (platform !== "win32") {
    return {
      show: () => window.show(),
      showInactive: () => window.showInactive(),
      hide: () => window.hide(),
    };
  }
  let showing = false;
  const park = (): void => {
    window.setOpacity(0);
    window.setIgnoreMouseEvents(true);
    window.setFocusable(false);
  };
  const hide = (): void => {
    showing = false;
    park();
    window.hide();
  };
  const showVeiled = (active: boolean): void => {
    showing = true;
    window.setFocusable(true);
    window.setSkipTaskbar(true);
    window.setIgnoreMouseEvents(false);
    if (active) window.show();
    else window.showInactive();
  };
  const unveil = (): void => {
    if (showing) window.setOpacity(1);
  };
  const show = (active: boolean): void => {
    showVeiled(active);
    unveil();
  };
  park();
  window.on("show", () => {
    if (!showing) hide();
  });
  return {
    show: () => show(true),
    showInactive: () => show(false),
    showVeiled,
    unveil,
    leaveThePointer: () => window.setIgnoreMouseEvents(true),
    hide,
  };
}

// A page has drawn itself at its new size once two frames have begun since it saw the change.
const drawnPatienceMs = 1500;

// Answers at once (after two frames) when the page is already at another size than `since`, so a
// change that came between two asks is not missed.
const pageDrawnAfterResize = (since: PixelSize | undefined): string => `new Promise((drawn) => {
  const size = () => [Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio)];
  const report = () => requestAnimationFrame(() => requestAnimationFrame(() => drawn(size())));
  const [width, height] = size();
  if (${since === undefined ? "false" : `width !== ${since.width} || height !== ${since.height}`}) return report();
  addEventListener("resize", report, { once: true });
  setTimeout(() => drawn(null), ${drawnPatienceMs});
})`;

function drawnAfterResize(
  contents: WebContents,
  since?: PixelSize,
): Promise<PixelSize | undefined> {
  if (contents.isDestroyed()) return Promise.resolve(undefined);
  return contents
    .executeJavaScript(pageDrawnAfterResize(since), true)
    .then((drawn: unknown) => {
      if (!Array.isArray(drawn)) return undefined;
      const [width, height] = drawn as number[];
      return width !== undefined && height !== undefined ? { width, height } : undefined;
    })
    .catch(() => undefined);
}

// The helper names a window by its handle in hexadecimal; Electron hands the handle over as the
// bytes of a pointer, least significant first.
function handleOf(window: BrowserWindow): string {
  const pointer = Buffer.from(window.getNativeWindowHandle()).reverse().toString("hex");
  return BigInt(`0x${pointer}`).toString(16);
}

function onEach(
  emitter: NodeJS.EventEmitter,
  events: readonly string[],
  listener: () => void,
): void {
  for (const event of events) emitter.on(event, () => listener());
}

function electronScreen(): ScreenPort {
  return {
    displays: () => screen.getAllDisplays().map(deskDisplay),
    displayMatching: (rect) => deskDisplay(screen.getDisplayMatching(rect)),
    cursor: cursorPoint,
    pixelsOf: (point) => screen.dipToScreenPoint(point),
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
  };
}

function electronIpc(): IpcPort {
  const ipc = trustedIpc();
  return {
    handle: (channel, handler) =>
      ipc.handle(channel, (event, payload: unknown) => handler({ id: event.sender.id }, payload)),
    on: (channel, listener) =>
      ipc.on(channel, (event, payload: unknown) => listener({ id: event.sender.id }, payload)),
    release: () => {
      for (const channel of Object.values(surfaceChannels)) {
        ipcMain.removeHandler(channel);
        ipcMain.removeAllListeners(channel);
      }
    },
  };
}

function deskDisplay(display: Display): DeskDisplay {
  return { bounds: display.bounds, workArea: display.workArea, scaleFactor: display.scaleFactor };
}

function cursorPoint(): ScreenPoint | undefined {
  try {
    return screen.getCursorScreenPoint();
  } catch {
    return undefined;
  }
}
