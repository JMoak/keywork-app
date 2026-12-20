import { contextBridge, ipcRenderer } from "electron";
import {
  type EditorOpened,
  type EditorTarget,
  type ForegroundMoved,
  hostChannels,
  type KeybindingsReading,
  type KeybindingsWatch,
  type MainFault,
  type PtyExit,
  type PtyOpened,
  ptyChannels,
  type RelayEnd,
  type RelayHead,
  type Stance,
  type Surroundings,
} from "../shared/channels.ts";
import { type ChunkQueue, chunkQueue } from "../shared/chunk-queue.ts";
import { servesRendererPage } from "../shared/renderer-page.ts";
import { companionHostPort } from "./companion-host.ts";
import { isScreenSenderWindow, screenPort, startScreenSender } from "./screen.ts";
import { smallSteadPort } from "./small-stead.ts";
import { surfacesPort } from "./surfaces.ts";
import { pushWornTheme } from "./worn-theme.ts";

const streams = new Map<number, ChunkQueue>();
let nextRequestId = 1;

ipcRenderer.on(hostChannels.serverChunk, (_event, requestId: number, bytes: Uint8Array) => {
  streams.get(requestId)?.push(bytes);
});
ipcRenderer.on(hostChannels.serverEnd, (_event, end: RelayEnd) => {
  streams.get(end.requestId)?.end(end.error);
  streams.delete(end.requestId);
});

const ptyStreams = new Map<number, ChunkQueue>();
const ptyExits = new Map<number, PtyExit>();
const ptyExitListeners = new Map<number, Set<(exit: PtyExit) => void>>();

function ptyStream(id: number): ChunkQueue {
  const existing = ptyStreams.get(id);
  if (existing !== undefined) return existing;
  const created = chunkQueue();
  ptyStreams.set(id, created);
  return created;
}

ipcRenderer.on(ptyChannels.data, (_event, id: number, bytes: Uint8Array) => {
  ptyStream(id).push(bytes);
});
ipcRenderer.on(ptyChannels.exit, (_event, exit: PtyExit) => {
  ptyStream(exit.id).end();
  ptyExits.set(exit.id, exit);
  for (const listener of ptyExitListeners.get(exit.id) ?? []) listener(exit);
});

const pty = {
  open: (request: unknown) => ipcRenderer.invoke(ptyChannels.open, request) as Promise<PtyOpened>,
  write: (id: number, data: string) => ipcRenderer.send(ptyChannels.write, id, data),
  resize: (id: number, cols: number, rows: number) =>
    ipcRenderer.send(ptyChannels.resize, id, cols, rows),
  close: (id: number) => {
    ipcRenderer.send(ptyChannels.close, id);
    ptyStreams.get(id)?.end();
  },
  running: (id: number) => ipcRenderer.invoke("pty:running", id) as Promise<readonly string[]>,
  onData: (id: number, listener: (bytes: Uint8Array) => void) => {
    let live = true;
    const pump = async (): Promise<void> => {
      const queue = ptyStream(id);
      while (live) {
        const bytes = await queue.read().catch(() => undefined);
        if (bytes === undefined) break;
        if (live) listener(bytes);
      }
      ptyStreams.delete(id);
    };
    void pump();
    return () => {
      live = false;
    };
  },
  onExit: (id: number, listener: (exit: PtyExit) => void) => {
    const known = ptyExits.get(id);
    if (known !== undefined) {
      listener(known);
      return () => {};
    }
    const listeners = ptyExitListeners.get(id) ?? new Set();
    listeners.add(listener);
    ptyExitListeners.set(id, listeners);
    return () => {
      listeners.delete(listener);
    };
  },
};

function subscribe<Payload>(channel: string): (listener: (payload: Payload) => void) => () => void {
  return (listener) => {
    const relay = (_event: unknown, payload: Payload): void => listener(payload);
    ipcRenderer.on(channel, relay);
    return () => ipcRenderer.removeListener(channel, relay);
  };
}

let nextKeybindingsWatch = 1;

function watchKeybindings(
  scope: { workspace?: string | undefined; projectTrusted: boolean },
  listener: (reading: KeybindingsReading) => void,
): () => void {
  const id = nextKeybindingsWatch++;
  const relay = (_event: unknown, watchId: number, reading: KeybindingsReading): void => {
    if (watchId === id) listener(reading);
  };
  ipcRenderer.on(hostChannels.keybindingsRead, relay);
  const watch: KeybindingsWatch = {
    id,
    workspace: scope.workspace,
    projectTrusted: scope.projectTrusted,
  };
  ipcRenderer.send(hostChannels.watchKeybindings, watch);
  return () => {
    ipcRenderer.removeListener(hostChannels.keybindingsRead, relay);
    ipcRenderer.send(hostChannels.unwatchKeybindings, id);
  };
}

function consoleHost() {
  return {
    about: () => ipcRenderer.invoke(hostChannels.about),
    pickFolder: () => ipcRenderer.invoke(hostChannels.pickFolder),
    recentWorkspaces: () => ipcRenderer.invoke(hostChannels.recentWorkspaces),
    openWorkspace: (path: string) => ipcRenderer.invoke(hostChannels.openWorkspace, path),
    openHome: () => ipcRenderer.invoke(hostChannels.openHome),
    enableRuntime: () => ipcRenderer.invoke(hostChannels.enableRuntime),
    restartServer: (path: string) => ipcRenderer.invoke(hostChannels.restartServer, path),
    servingOf: (path: string) => ipcRenderer.invoke(hostChannels.servingOf, path),
    stopServing: (path: string) => ipcRenderer.invoke(hostChannels.stopServing, path),
    closeWorkspace: (path: string) => ipcRenderer.invoke(hostChannels.closeWorkspace, path),
    visitWorkspace: (path: string) => ipcRenderer.invoke(hostChannels.visitWorkspace, path),
    leaveWorkspace: (path: string) => ipcRenderer.invoke(hostChannels.leaveWorkspace, path),
    listOpenWorkspaces: () => ipcRenderer.invoke(hostChannels.listOpenWorkspaces),
    switchWorkspace: (path: string) => ipcRenderer.invoke(hostChannels.switchWorkspace, path),
    onOpenWorkspacesChanged: subscribe(hostChannels.openWorkspacesChanged),
    onOpenRequested: subscribe<string>(hostChannels.openRequested),
    openExternal: (url: string) => ipcRenderer.invoke(hostChannels.openExternal, url),
    openInEditor: (target: EditorTarget) =>
      ipcRenderer.invoke(hostChannels.openInEditor, target) as Promise<EditorOpened>,
    writeClipboard: (text: string) => ipcRenderer.invoke(hostChannels.writeClipboard, text),
    trackedFiles: (directory: string) =>
      ipcRenderer.invoke(hostChannels.trackedFiles, directory) as Promise<number | undefined>,
    watchKeybindings,
    notify: (notice: unknown) => ipcRenderer.invoke(hostChannels.notify, notice),
    onNotificationActivated: subscribe(hostChannels.notificationActivated),
    setNeedsYou: (count: number) => ipcRenderer.invoke(hostChannels.setNeedsYou, count),
    saveAs: (suggestedName: string, text: string) =>
      ipcRenderer.invoke(hostChannels.saveAs, { suggestedName, text }),
    onServerLost: subscribe(hostChannels.serverLost),
    onServerRegained: subscribe(hostChannels.serverRegained),
    pty,
    onUpdateReady: subscribe(hostChannels.updateReady),
    acceptUpdate: () => ipcRenderer.invoke(hostChannels.acceptUpdate),
    onMainFault: subscribe<MainFault>(hostChannels.mainFault),
    standingMainFault: () =>
      ipcRenderer.invoke(hostChannels.standingMainFault) as Promise<MainFault | undefined>,
    putMainFaultAway: () => ipcRenderer.invoke(hostChannels.putMainFaultAway) as Promise<void>,
    onTopBarChosen: subscribe<string>(hostChannels.topBarChosen),
    surroundings: {
      read: () => ipcRenderer.invoke(hostChannels.surroundings) as Promise<Surroundings>,
      onChange: subscribe<Surroundings>(hostChannels.surroundingsChanged),
    },
    stance: {
      read: () => ipcRenderer.invoke(hostChannels.stance) as Promise<Stance>,
      onChange: subscribe<Stance>(hostChannels.stanceChanged),
    },
    pauses: {
      idleSeconds: () => ipcRenderer.invoke(hostChannels.idleSeconds) as Promise<number>,
      onForegroundMoved: subscribe<ForegroundMoved>(hostChannels.foregroundMoved),
    },
    serverFetch: async (
      workspace: string,
      path: string,
      init: { method?: string; headers?: Record<string, string>; body?: string },
    ) => {
      const requestId = nextRequestId++;
      const queue = chunkQueue();
      streams.set(requestId, queue);
      let head: RelayHead;
      try {
        head = await ipcRenderer.invoke(hostChannels.serverFetch, {
          requestId,
          workspace,
          path,
          method: init.method ?? "GET",
          headers: init.headers ?? {},
          body: init.body,
        });
      } catch (cause) {
        streams.delete(requestId);
        throw cause;
      }
      return {
        ...head,
        read: () => queue.read(),
        cancel: () => {
          ipcRenderer.send(hostChannels.serverAbort, requestId);
          queue.end("cancelled");
          streams.delete(requestId);
        },
      };
    },
  };
}

if (isScreenSenderWindow(process.argv)) startScreenSender(ipcRenderer);
else if (servesRendererPage(process.argv, location.href)) {
  contextBridge.exposeInMainWorld("keyworkHost", {
    productId: process.argv.includes("--keywork-product=stead") ? "stead" : "keywork",
    ...consoleHost(),
    companion: companionHostPort(ipcRenderer),
    screen: screenPort(ipcRenderer),
    surfaces: surfacesPort(ipcRenderer),
    smallStead: smallSteadPort(ipcRenderer),
  });
  pushWornTheme(ipcRenderer);
}
