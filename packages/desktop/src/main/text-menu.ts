import { type BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";

export function installTextMenu(window: BrowserWindow): void {
  window.webContents.on("context-menu", (_event, { isEditable, selectionText, editFlags }) => {
    if (!isEditable && !selectionText) return;
    const items: MenuItemConstructorOptions[] = [];
    if (isEditable) items.push({ role: "cut", enabled: editFlags.canCut });
    items.push({ role: "copy", enabled: editFlags.canCopy });
    if (isEditable) items.push({ role: "paste", enabled: editFlags.canPaste });
    items.push({ role: "selectAll", enabled: editFlags.canSelectAll });
    Menu.buildFromTemplate(items).popup({ window });
  });
}
