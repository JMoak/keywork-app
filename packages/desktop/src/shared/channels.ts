export const hostChannels = {
  about: "host:about",
  pickFolder: "host:pick-folder",
  recentWorkspaces: "host:recent-workspaces",
  openWorkspace: "host:open-workspace",
  openHome: "host:open-home",
  enableRuntime: "host:enable-runtime",
  restartServer: "host:restart-server",
  servingOf: "host:serving-of",
  stopServing: "host:stop-serving",
  closeWorkspace: "host:close-workspace",
  visitWorkspace: "host:visit-workspace",
  leaveWorkspace: "host:leave-workspace",
  listOpenWorkspaces: "host:list-open-workspaces",
  switchWorkspace: "host:switch-workspace",
  openWorkspacesChanged: "host:open-workspaces-changed",
  openRequested: "host:open-requested",
  setNeedsYou: "host:set-needs-you",
  notificationActivated: "host:notification-activated",
  openExternal: "host:open-external",
  openInEditor: "host:open-in-editor",
  writeClipboard: "host:write-clipboard",
  trackedFiles: "host:tracked-files",
  watchKeybindings: "host:watch-keybindings",
  unwatchKeybindings: "host:unwatch-keybindings",
  keybindingsRead: "host:keybindings-read",
  notify: "host:notify",
  serverLost: "host:server-lost",
  serverRegained: "host:server-regained",
  serverFetch: "host:server-fetch",
  serverAbort: "host:server-abort",
  serverChunk: "host:server-chunk",
  serverEnd: "host:server-end",
  updateReady: "host:update-ready",
  acceptUpdate: "host:accept-update",
  saveAs: "host:save-as",
  surroundings: "host:surroundings",
  surroundingsChanged: "host:surroundings-changed",
  stance: "host:stance",
  stanceChanged: "host:stance-changed",
  idleSeconds: "host:idle-seconds",
  foregroundMoved: "host:foreground-moved",
  mainFault: "host:main-fault",
  standingMainFault: "host:standing-main-fault",
  putMainFaultAway: "host:put-main-fault-away",
  topBarChosen: "host:top-bar-chosen",
} as const;

export interface MainFault {
  at: string;
  message: string;
  logPath: string;
  count: number;
}

export interface Surroundings {
  fullscreen: boolean;
  fullscreenElsewhere: boolean;
  displayShared: boolean;
}

export type SteadStands = "in-front" | "behind";

// The system's foreground window changed; `ours` says only whether it is one of this app's.
export interface ForegroundMoved {
  readonly ours: boolean;
}

// Whether the stead is in front of the keeper or behind his other work, and whether a console
// window is shown at all: a page that is never throttled always reports itself visible.
export interface Stance {
  readonly stands: SteadStands;
  readonly consoleShown: boolean;
}

export interface KeybindingsWatch {
  id: number;
  workspace?: string | undefined;
  projectTrusted: boolean;
}

export type KeybindingsReading =
  | { kind: "read"; layers: readonly { file: string; keybindings: unknown }[] }
  | { kind: "unreadable"; problem: string };

export interface EditorTarget {
  path: string;
  line?: number | undefined;
}

export type EditorOpened =
  | { via: "editor"; editor: string }
  | { via: "revealed"; because: string; shownIn: string };

export interface RelayRequest {
  requestId: number;
  workspace: string;
  path: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

export interface RelayHead {
  status: number;
  statusText: string;
  headers: [string, string][];
}

export type RelayEnd = { requestId: number; error?: string };

export const ptyChannels = {
  open: "pty:open",
  write: "pty:write",
  resize: "pty:resize",
  close: "pty:close",
  data: "pty:data",
  exit: "pty:exit",
} as const;

export type PtyProgram = "shell" | "keywork";

export interface PtyOpenRequest {
  workspace: string;
  program: PtyProgram;
  args: readonly string[];
  cols: number;
  rows: number;
}

export interface PtyOpened {
  id: number;
  title: string;
}

export interface PtyExit {
  id: number;
  exitCode: number;
  signal: number | undefined;
}
