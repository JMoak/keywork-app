import type { ProductProfile } from "@keywork-app/product";

export {
  keyworkProfile,
  type ProductId,
  type ProductProfile,
  productProfiles,
  steadProfile,
} from "@keywork-app/product";

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type ConsoleClient, keyworkClient } from "@keywork-app/client";
import type { SessionRow } from "@keywork-app/protocol";
import { keyworkNight } from "@keywork-app/ui/theme";
import { app, BrowserWindow, dialog, globalShortcut, protocol } from "electron";
import { hostChannels } from "../shared/channels.ts";
import { inputHelperPathFor, moverPathFor } from "../shared/sidecar.ts";
import {
  type CompanionService,
  startElectronCompanion,
  startForegroundFeed,
} from "./companion/index.ts";
import { defaultShortcut } from "./companion/preferences.ts";
import {
  launchFrom,
  type OpenRequest,
  type ProtocolHandler,
  protocolHandlerFor,
  requestFromArgv,
  requestFromLaunch,
  requestFromUrl,
} from "./deep-link.ts";
import { answerForFaults, catchFaultsInThisProcess } from "./faults-electron.ts";
import { aboutInfo, createWorkspaces, pickFolder, registerHostHandlers } from "./host.ts";
import { type Chords, type MenuAction, menuModel } from "./menu.ts";
import { installApplicationMenu, trayMark } from "./native.ts";
import { guardEveryNavigation } from "./navigation-electron.ts";
import { prepareSharedRuntime } from "./node-consent-electron.ts";
import { appUserModelIdFor } from "./notify.ts";
import { watchPauses } from "./pauses-electron.ts";
import { aboutBox } from "./product.ts";
import { interruptWork, mayQuit, workAcross } from "./quit.ts";
import {
  inboundSignaling,
  prepareScreenBeforeReady,
  type ScreenWiring,
  signalingRoutes,
  themedIndicatorPalettes,
  wireScreen,
} from "./screen/index.ts";
import { type DesktopShell, desktopShell } from "./shell.ts";
import { type ElectronSmallStead, startElectronSmallStead } from "./small-stead/electron.ts";
import { type SharedKey, sharedKey } from "./small-stead/key.ts";
import { type StanceWatch, watchStance } from "./stance-electron.ts";
import { type ScreenRect, startElectronSurfaces } from "./surfaces/index.ts";
import { wireSurroundings } from "./surroundings-electron.ts";
import { fileSeams } from "./system.ts";
import { trayModel } from "./tray.ts";
import { startUpdater } from "./updater-electron.ts";
import { userDataDirFor, userDataSourcesOf } from "./user-data.ts";
import { firstWindowState, windowStateBook } from "./window-state.ts";
import { quitGate } from "./windows.ts";
import type { WorkspaceHost } from "./workspace.ts";

export function startDesktop(profile: ProductProfile): void {
  app.setName(profile.name);
  app.setPath("userData", userDataDirFor(userDataSourcesOf(app, process.env), profile));
  const faults = catchFaultsInThisProcess();
  const protocolScheme = profile.protocolScheme;

  const nativeChords: Chords = {
    "open-folder": "CmdOrCtrl+O",
    "close-window": "CmdOrCtrl+Shift+W",
    reload: "CmdOrCtrl+R",
    "toggle-devtools": "CmdOrCtrl+Shift+I",
    ...(profile.closing === "hides" && { quit: "CmdOrCtrl+Q" }),
  };

  const invocation = launchFrom(process.argv, process.defaultApp === true);

  if (app.requestSingleInstanceLock()) launch();
  else app.quit();

  function launch(): void {
    let stance: StanceWatch | undefined;
    let companion: CompanionService | undefined;
    let smallStead: ElectronSmallStead | undefined;
    const surfaces = startElectronSurfaces({
      platform: process.platform,
      sessionType: process.env.XDG_SESSION_TYPE,
      backdrop: keyworkNight.tokens.background,
      moverPath: moverPathFor({
        packaged: app.isPackaged,
        platform: process.platform,
        resourcesPath: process.resourcesPath,
        said: process.env.KEYWORK_PANES_MOVER,
        exists: (path) => {
          const found = existsSync(path);
          if (!found && process.arch === "x64") faults.log("panes mover", `missing: ${path}`);
          return found;
        },
      }),
      logMover: (reason) => faults.log("panes mover", reason),
      worksBehind: profile.worksBehind,
      stance: profile.worksBehind
        ? {
            inFront: () => stance?.now().stands !== "behind",
            keptFree: () => [...keptFreeBy(companion), ...(smallStead?.keptFree() ?? [])],
          }
        : undefined,
    });
    let leaving = false;
    guardEveryNavigation({
      leaving: () => leaving,
      surfaces: surfaces.door,
      get smallStead() {
        return smallStead?.door;
      },
    });
    nameTheAppForToasts();
    registerProtocolClient(protocolHandlerFor(invocation));
    prepareScreenBeforeReady({ commandLine: app.commandLine, protocol });
    const queued: OpenRequest[] = [];
    let deliver = (request: OpenRequest): void => {
      queued.push(request);
    };
    let reveal = (): void => undefined;
    app.on("open-url", (event, url) => {
      event.preventDefault();
      deliver(requestFromUrl(url, profile));
    });
    app.on("second-instance", (_event, argv) => {
      const request = requestFromArgv(argv, invocation.defaultApp, profile);
      if (request !== undefined) deliver(request);
      else reveal();
    });

    app.whenReady().then(async () => {
      if (app.isPackaged) await prepareSharedRuntime(profile);
      startUpdater(profile);
      const workspaces = createWorkspaces(profile);
      const userData = app.getPath("userData");
      const desktop = desktopShell({
        profile,
        faults,
        workspaces,
        states: windowStateBook(
          join(userData, "windows.json"),
          fileSeams,
          firstWindowState(profile),
        ),
        platform: process.platform,
        onLastWindowClosing: process.platform === "darwin" ? undefined : () => app.quit(),
      });
      const dev = !app.isPackaged;
      let key: SharedKey | undefined;
      if (profile.worksBehind) {
        smallStead = startElectronSmallStead({
          platform: process.platform,
          userData,
          backdrop: keyworkNight.tokens.background,
          consoles: desktop.consoles,
          showConsole: () => desktop.showConsole(),
        });
        key = sharedKey(globalShortcut, {
          chord: () => companion?.preferences().shortcut ?? defaultShortcut,
          heard: () => {
            if (smallStead?.heardTheKey() !== true) desktop.showConsole();
          },
          takenByThePanel: () => smallStead?.heardTheKey() === true,
          log: (line) => console.warn(line),
        });
        key.review();
      }
      const tray = trayMark(process.platform);
      const foreground = startForegroundFeed(process.platform, (reason) =>
        faults.log("foreground probe", reason),
      );
      const signaling = {
        nodeFile: () => fileSeams.readText(join(homedir(), ".keywork", "node.json")),
        houseFile: () =>
          fileSeams.readText(join(homedir(), ".keywork", "node", "mesh", "screen-house.json")),
        census: () => askAnyServer(workspaces, (client) => client.meshPeers()),
        pairs: () => askAnyServer(workspaces, (client) => client.meshPairs()),
      };
      const sharingChanged = (): void => {
        if (leaving) return;
        refreshTray();
        surroundings.changed();
      };
      const screen = await wireScreen({
        killChord: profile.screenKillChord,
        preload: join(import.meta.dirname, "../preload/index.js"),
        logPath: join(userData, "screen-sessions.jsonl"),
        endpointFor: signalingRoutes(signaling),
        inbound: inboundSignaling(signaling),
        onSharingChanged: sharingChanged,
        inputHelper: inputHelperPathFor({
          packaged: app.isPackaged,
          platform: process.platform,
          resourcesPath: process.resourcesPath,
          said: process.env.KEYWORK_INPUT_HELPER,
          exists: existsSync,
        }),
        audit: async (record) => {
          await askAnyServer(workspaces, (client) => client.recordScreenAudit(record));
        },
        palettes: themedIndicatorPalettes(keyworkNight),
      });
      const sharer = screen.host.sharer;
      const surroundings = wireSurroundings({
        foreground,
        sharedDisplays: () =>
          sharer
            .sessions()
            .filter((sessionId) => sharer.isCapturing(sessionId))
            .flatMap((sessionId) => sharer.captureTarget(sessionId)?.id ?? []),
      });
      const companionReady = startElectronCompanion({
        profile,
        desktop,
        platform: process.platform,
        dev,
        userData,
        preload: join(import.meta.dirname, "../preload/companion.js"),
        sessionType: process.env.XDG_SESSION_TYPE,
        foreground,
        shortcuts: key?.forTheCompanion,
      });
      void companionReady.then((service) => {
        companion = service;
        key?.review();
        service.onPresenceChanged(() => key?.review());
      });
      const standing = watchStance({
        foreground,
        consoles: desktop.consoles,
        onConsolesChanged: desktop.onConsolesChanged,
        holdsPane: (contents) => surfaces.door.holds(contents),
      });
      stance = standing;
      standing.onChange(() => surfaces.standingChanged());
      const pauses = watchPauses({ foreground, consoles: desktop.consoles });
      app.once("will-quit", () => pauses.dispose());

      const act = (action: MenuAction, payload?: string): void => {
        void perform(action, payload, desktop, screen);
      };
      const refreshMenu = async (): Promise<void> => {
        const recents = (await workspaces.recent()).map((entry) => entry.path);
        installApplicationMenu(
          menuModel({ platform: process.platform, dev, recents, chords: nativeChords, profile }),
          act,
        );
      };
      const refreshTray = (): void => {
        tray.update(
          trayModel(desktop.windows.list(), screen.host.sharer.sessions(), profile),
          act,
          () => desktop.showConsole(),
        );
      };
      const route = (request: OpenRequest): void => {
        if (request.ok) void desktop.openPath(request.path);
        else console.warn(`refused ${request.reason}: ${request.input}`);
      };

      const host = registerHostHandlers(workspaces, desktop, () => void refreshMenu(), profile);
      answerForFaults(faults);
      const stopFollowingWorkspaces = desktop.onOpenWorkspacesChanged(refreshTray);
      const stopFollowingShares = screen.host.sharer.onEnded(sharingChanged);
      await refreshMenu();
      refreshTray();

      const gate = quitGate({
        mayQuit: () => askBeforeStoppingWork(workspaces, desktop),
        stopEverything: async () => {
          leaving = true;
          stopFollowingWorkspaces();
          stopFollowingShares();
          await desktop.leave();
          await interruptWorkStoppingWithTheApp(workspaces);
          host.abortRelays();
          standing.dispose();
          smallStead?.dispose();
          key?.dispose();
          surfaces.dispose();
          (await companionReady).dispose();
          surroundings.dispose();
          foreground?.stop();
          await screen.dispose();
          tray.destroy();
          return workspaces.closeAll();
        },
      });
      app.on("before-quit", (event) => gate(event, () => app.quit()));
      app.on("activate", () => desktop.showConsole());

      const first = requestFromLaunch(invocation, profile);
      await Promise.all([desktop.openWindow(first?.ok ? first.path : undefined), companionReady]);
      if (first !== undefined && !first.ok) route(first);
      deliver = route;
      reveal = () => desktop.showConsole();
      for (const request of queued) route(request);
    });
  }

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  function nameTheAppForToasts(): void {
    const modelId = appUserModelIdFor(
      {
        platform: process.platform,
        packaged: app.isPackaged,
        execPath: process.execPath,
      },
      profile,
    );
    if (modelId !== undefined) app.setAppUserModelId(modelId);
  }

  function registerProtocolClient(handler: ProtocolHandler): void {
    if (handler.kind === "this-executable") app.setAsDefaultProtocolClient(protocolScheme);
    if (handler.kind === "dev-app") {
      app.setAsDefaultProtocolClient(protocolScheme, process.execPath, [resolve(handler.appPath)]);
    }
  }

  function askBeforeStoppingWork(
    workspaces: WorkspaceHost,
    desktop: DesktopShell,
  ): Promise<boolean> {
    return mayQuit(
      {
        work: () => workAcross(stoppingWithTheApp(workspaces), sessionsIn(workspaces)),
        ask: async (warning) => {
          const recent = desktop.windows.mostRecentlyActive();
          const parent = recent === undefined ? null : BrowserWindow.fromId(recent);
          if (parent === null) return (await dialog.showMessageBox(warning)).response;
          desktop.focusWindow(parent.id);
          return (await dialog.showMessageBox(parent, warning)).response;
        },
      },
      profile,
    );
  }

  function interruptWorkStoppingWithTheApp(workspaces: WorkspaceHost): Promise<void> {
    return interruptWork(stoppingWithTheApp(workspaces), {
      sessionsOf: sessionsIn(workspaces),
      abort: async (root, sessionId) => {
        const ticket = workspaces.ticketFor(root);
        if (ticket !== undefined) await keyworkClient(ticket).abort(sessionId);
      },
    });
  }

  function stoppingWithTheApp(workspaces: WorkspaceHost): string[] {
    return workspaces.openRoots().filter((root) => workspaces.stopsWithTheApp(root));
  }

  function sessionsIn(workspaces: WorkspaceHost) {
    return async (root: string): Promise<readonly SessionRow[]> => {
      const ticket = workspaces.ticketFor(root);
      return ticket === undefined ? [] : keyworkClient(ticket).sessions();
    };
  }

  async function askAnyServer<Answer>(
    workspaces: WorkspaceHost,
    ask: (client: ConsoleClient) => Promise<Answer>,
  ): Promise<Answer | undefined> {
    const ticket = workspaces
      .openRoots()
      .map((root) => workspaces.ticketFor(root))
      .find((found) => found !== undefined);
    return ticket === undefined ? undefined : ask(keyworkClient(ticket));
  }

  async function perform(
    action: MenuAction,
    payload: string | undefined,
    desktop: DesktopShell,
    screen: ScreenWiring,
  ) {
    const focused = BrowserWindow.getFocusedWindow();
    switch (action) {
      case "open-folder": {
        const path = await pickFolder();
        if (path !== undefined) await desktop.openPath(path);
        return;
      }
      case "open-recent":
        if (payload !== undefined) await desktop.openPath(payload);
        return;
      case "close-window":
        focused?.close();
        return;
      case "reload":
        consoleOf(focused, desktop)?.webContents.reload();
        return;
      case "toggle-devtools":
        consoleOf(focused, desktop)?.webContents.toggleDevTools();
        return;
      case "about":
        await dialog.showMessageBox(aboutBox(aboutInfo(), profile));
        return;
      case "screen-stop":
        await screen.host.sharer.endAll("local-user");
        return;
      case "top-bar":
        consoleOf(focused, desktop)?.webContents.send(hostChannels.topBarChosen, payload);
        return;
      case "show-console":
        desktop.showConsole();
        return;
      case "quit":
        app.quit();
    }
  }
}

// A pane outside is owned by its console, or by a window that is never shown and has no page;
// a key pressed in one of those reaches the console the keeper last used.
function consoleOf(focused: BrowserWindow | null, desktop: DesktopShell): BrowserWindow | null {
  const owner: unknown = focused?.getParentWindow();
  if (owner === null || owner === undefined) return focused;
  if (owner instanceof BrowserWindow) return owner;
  const recent = desktop.windows.mostRecentlyActive();
  return recent === undefined ? null : BrowserWindow.fromId(recent);
}

function keptFreeBy(companion: CompanionService | undefined): readonly ScreenRect[] {
  const window = companion?.window();
  if (window === undefined || window.isDestroyed() || !window.isVisible()) return [];
  return [window.getBounds()];
}
