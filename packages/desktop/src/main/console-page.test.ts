import { EventEmitter } from "node:events";
import type { BrowserWindow, MessageBoxOptions } from "electron";
import { beforeEach, expect, it, vi } from "vitest";
import { hostChannels } from "../shared/channels.ts";
import { openConsolePage } from "./console-page.ts";
import { catchMainFaults } from "./faults.ts";

const dialog = vi.hoisted(() => ({
  showMessageBox:
    vi.fn<(_: unknown, options: MessageBoxOptions) => Promise<{ response: number }>>(),
}));
const peers = vi.hoisted(() => vi.fn((): { getProcessId(): number }[] => []));
vi.mock("electron", () => ({ dialog, webContents: { getAllWebContents: peers } }));

beforeEach(() => {
  dialog.showMessageBox.mockReset().mockResolvedValue({ response: 0 });
  peers.mockReset();
});

it("keeps the crash on the fault card, restores the workspace and breaks a crash loop", async () => {
  const { contents, faults, crash, workspace, log } = await consoleWindow();
  workspace.mockReturnValue("C:/second");
  crash();
  expect(log()).toContain("oom (7)");
  expect(faults.standing()?.count).toBe(1);
  expect(contents.reload).toHaveBeenCalledOnce();
  contents.emit("did-finish-load");
  expect(contents.send).toHaveBeenLastCalledWith(hostChannels.openRequested, "C:/second");
  expect(contents.send).toHaveBeenCalledTimes(2);
  dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
  crash();
  expect(contents.reload).toHaveBeenCalledOnce();
  expect(dialog.showMessageBox.mock.calls[0]?.[1].buttons).toContain("Open again");
  await Promise.resolve();
  expect(contents.reload).toHaveBeenCalledTimes(2);
});

it("does not act on a stale reload choice after the page recovers", async () => {
  const { contents, faults } = await consoleWindow();
  dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
  contents.emit("unresponsive");
  contents.emit("unresponsive");
  expect(faults.standing()?.count).toBe(1);
  expect(dialog.showMessageBox).toHaveBeenCalledOnce();
  const options = dialog.showMessageBox.mock.calls[0]?.[1];
  expect(options?.buttons).toEqual(["Wait", "Reload"]);
  expect(options?.defaultId).toBe(0);
  contents.emit("responsive");
  await Promise.resolve();
  expect(options?.signal?.aborted).toBe(true);
  expect(contents.reload).not.toHaveBeenCalled();
});

it("waits for a hidden console to return and reloads a hung page only once", async () => {
  const { window, contents, faults } = await consoleWindow();
  window.isVisible.mockReturnValue(false);
  contents.emit("unresponsive");
  expect(dialog.showMessageBox).not.toHaveBeenCalled();
  dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
  window.isVisible.mockReturnValue(true);
  window.emit("show");
  await Promise.resolve();
  expect(contents.forcefullyCrashRenderer).toHaveBeenCalledOnce();
  expect(contents.reload).toHaveBeenCalledOnce();
  expect(faults.standing()?.count).toBe(1);
});

it("never kills another page sharing the process or retries during shutdown", async () => {
  const { contents, leaving, crash } = await consoleWindow();
  peers.mockReturnValue([{ getProcessId: contents.getProcessId }]);
  dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
  contents.emit("unresponsive");
  await Promise.resolve();
  expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled();
  expect(contents.reload).toHaveBeenCalledOnce();
  leaving.mockReturnValue(true);
  crash();
  expect(contents.reload).toHaveBeenCalledOnce();
});

async function consoleWindow() {
  let log = "";
  const faults = catchMainFaults({
    on: vi.fn(),
    tell: vi.fn(),
    append: (_, line) => {
      log += line;
    },
    logPath: () => "errors.log",
    now: Date.now,
  });
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getProcessId: () => 123,
    getURL: () => "file:///app/index.html",
    reload: vi.fn(),
    send: vi.fn(),
    forcefullyCrashRenderer: vi.fn(() => crash("killed")),
  });
  function crash(reason = "oom"): void {
    contents.emit("render-process-gone", {}, { reason, exitCode: 7 });
  }
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isVisible: vi.fn(() => true),
    isMinimized: () => false,
    isDestroyed: () => false,
  });
  const workspace = vi.fn(() => "C:/first");
  const leaving = vi.fn(() => false);
  await openConsolePage(window as unknown as BrowserWindow, {
    faults,
    workspace,
    leaving,
    load: async () => {
      contents.emit("did-finish-load");
    },
  });
  return { window, contents, crash, faults, workspace, leaving, log: () => log };
}
