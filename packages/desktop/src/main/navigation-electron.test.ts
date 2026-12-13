import { EventEmitter } from "node:events";
import { app, type WindowOpenHandlerResponse } from "electron";
import { expect, it, vi } from "vitest";
import { appPage } from "./app-page.ts";
import { guardEveryNavigation } from "./navigation-electron.ts";
import { smallSteadFrame } from "./small-stead/channels.ts";

vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  return { app: new EventEmitter(), ipcMain: {}, shell: {} };
});

type Open = (request: { url: string; frameName: string }) => WindowOpenHandlerResponse;

it("refuses replacement panels and panes when their pagehide races app shutdown", () => {
  let leaving = false;
  const door = () => ({ holds: () => false, windowOptions: vi.fn(() => ({})), adopt: vi.fn() });
  const surfaces = door();
  const smallStead = door();
  guardEveryNavigation({ leaving: () => leaving, surfaces, smallStead });
  let open: Open | undefined;
  const opener = Object.assign(new EventEmitter(), {
    getURL: appPage,
    setWindowOpenHandler: (handler: Open) => {
      open = handler;
    },
  });
  app.emit("web-contents-created", {}, opener);

  const frames = [smallSteadFrame, "kw-surface:1"];
  for (const frameName of frames) {
    expect(open?.({ url: "about:blank", frameName })).toMatchObject({ action: "allow" });
  }

  leaving = true;
  for (const frameName of frames) {
    const child = { destroy: vi.fn(), isDestroyed: () => false };
    opener.emit("did-create-window", child, { frameName });
    expect(child.destroy).toHaveBeenCalledOnce();
    expect(open?.({ url: "about:blank", frameName })).toEqual({ action: "deny" });
  }
  for (const target of [smallStead, surfaces]) {
    expect(target.adopt).not.toHaveBeenCalled();
    expect(target.windowOptions).toHaveBeenCalledOnce();
  }
});
