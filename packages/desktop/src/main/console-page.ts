import { type BrowserWindow, dialog, webContents } from "electron";
import { hostChannels } from "../shared/channels.ts";
import type { MainFaults } from "./faults.ts";

interface ConsolePage {
  faults: MainFaults;
  leaving(): boolean;
  load(): Promise<void>;
  workspace(): string | undefined;
}

export async function openConsolePage(window: BrowserWindow, page: ConsolePage): Promise<void> {
  const contents = window.webContents;
  let lastCrash = -Infinity;
  let opening = true;
  let shown = window.isVisible();
  let restarting = false;
  let problem: "hung" | "gone" | undefined;
  let prompt: AbortController | undefined;
  const closed = () => page.leaving() || window.isDestroyed() || contents.isDestroyed();

  const clear = (): void => {
    prompt?.abort();
    prompt = undefined;
    problem = undefined;
  };
  const reload = (): void => {
    const hung = problem === "hung";
    clear();
    opening = true;
    if (hung && !sharesProcess(contents)) {
      restarting = true;
      contents.forcefullyCrashRenderer();
    }
    if (contents.getURL()) contents.reload();
    else void load();
  };
  const offer = async (): Promise<void> => {
    if (!problem || prompt || closed()) return;
    if (shown && (!window.isVisible() || window.isMinimized())) return;
    const hung = problem === "hung";
    prompt = new AbortController();
    const { signal } = prompt;
    const { response } = await dialog.showMessageBox(window, {
      message: "the app hit an error and kept running",
      buttons: hung ? ["Wait", "Reload"] : ["Cancel", "Open again"],
      defaultId: hung ? 0 : 1,
      cancelId: 0,
      noLink: true,
      signal,
    });
    if (signal.aborted || closed()) return;
    prompt = undefined;
    if (response === 1) reload();
  };
  const load = async (): Promise<void> => {
    const previous = lastCrash;
    try {
      await page.load();
    } catch (cause) {
      if (!closed() && lastCrash === previous) throw cause;
    }
  };

  contents.on("render-process-gone", (_event, { reason, exitCode }) => {
    if (closed() || reason === "clean-exit") return;
    if (restarting) {
      restarting = false;
      return;
    }
    clear();
    problem = "gone";
    page.faults.report("render-process-gone", `console page: ${reason} (${exitCode})`);
    const now = Date.now();
    const repeated = now - lastCrash < 60_000;
    lastCrash = now;
    if (repeated) void offer();
    else reload();
  });
  contents.on("unresponsive", () => {
    if (closed() || problem) return;
    problem = "hung";
    page.faults.report("unresponsive", "the console page stopped responding");
    void offer();
  });
  contents.on("responsive", () => {
    if (problem === "hung") clear();
  });
  contents.on("did-finish-load", () => {
    clear();
    restarting = false;
    if (!opening || closed()) return;
    opening = false;
    const path = page.workspace();
    if (path !== undefined) contents.send(hostChannels.openRequested, path);
  });
  window.on("show", () => {
    shown = true;
    void offer();
  });
  window.on("restore", () => void offer());
  window.once("closed", clear);
  await load();
}

function sharesProcess(contents: Electron.WebContents): boolean {
  const pid = contents.getProcessId();
  return webContents
    .getAllWebContents()
    .some((other) => other !== contents && other.getProcessId() === pid);
}
