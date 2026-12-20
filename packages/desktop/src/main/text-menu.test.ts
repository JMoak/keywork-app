import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { expect, it, vi } from "vitest";
import { installTextMenu } from "./text-menu.ts";

const menu = vi.hoisted(() => {
  const popup = vi.fn();
  return { popup, buildFromTemplate: vi.fn(() => ({ popup })) };
});

vi.mock("electron", () => ({ Menu: menu }));

it("offers only native text acts on the window that received the request", () => {
  const webContents = new EventEmitter();
  const window = { webContents } as BrowserWindow;
  installTextMenu(window);
  const request = (isEditable: boolean, selectionText: string) => {
    webContents.emit(
      "context-menu",
      {},
      {
        isEditable,
        selectionText,
        editFlags: {
          canCut: isEditable && !!selectionText,
          canCopy: !!selectionText,
          canPaste: isEditable,
          canSelectAll: true,
        },
      },
    );
  };

  request(false, "");
  expect(menu.buildFromTemplate).not.toHaveBeenCalled();
  request(false, "a reply");
  expect(menu.buildFromTemplate).toHaveBeenLastCalledWith([
    { role: "copy", enabled: true },
    { role: "selectAll", enabled: true },
  ]);
  request(true, "");
  expect(menu.buildFromTemplate).toHaveBeenLastCalledWith([
    { role: "cut", enabled: false },
    { role: "copy", enabled: false },
    { role: "paste", enabled: true },
    { role: "selectAll", enabled: true },
  ]);
  request(true, "a draft");
  expect(menu.buildFromTemplate).toHaveBeenLastCalledWith([
    { role: "cut", enabled: true },
    { role: "copy", enabled: true },
    { role: "paste", enabled: true },
    { role: "selectAll", enabled: true },
  ]);
  expect(menu.popup).toHaveBeenCalledTimes(3);
  expect(menu.popup).toHaveBeenCalledWith({ window });
});
