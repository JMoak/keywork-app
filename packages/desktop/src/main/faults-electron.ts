import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, BrowserWindow } from "electron";
import { hostChannels } from "../shared/channels.ts";
import { trustedIpc } from "./app-page.ts";
import { catchMainFaults, faultLogName, type MainFault, type MainFaults } from "./faults.ts";

export function catchFaultsInThisProcess(): MainFaults {
  return catchMainFaults({
    on: (event, listener) => process.on(event, listener),
    logPath: () => join(app.getPath("userData"), faultLogName),
    append: (path, text) => {
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, text, "utf8");
    },
    tell: tellEveryWindow,
    now: Date.now,
  });
}

export function answerForFaults(faults: MainFaults): void {
  const ipc = trustedIpc();
  ipc.handle(hostChannels.standingMainFault, () => faults.standing());
  ipc.handle(hostChannels.putMainFaultAway, () => faults.putAway());
}

function tellEveryWindow(fault: MainFault): void {
  console.error(`${fault.message} · the detail is in ${fault.logPath}`);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isCrashed()) {
      window.webContents.send(hostChannels.mainFault, fault);
    }
  }
}
