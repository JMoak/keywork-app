import { app, shell, type WebContents, type WindowOpenHandlerResponse } from "electron";
import { isAppPage } from "./app-page.ts";
import {
  leavingSurfaceVerdict,
  type NavigationVerdict,
  navigationVerdict,
  redirectVerdict,
  type WindowOpenVerdict,
  windowOpenVerdict,
} from "./navigation.ts";
import { externalVerdict } from "./open-external.ts";
import { isSmallSteadFrame } from "./small-stead/channels.ts";
import type { SmallSteadDoor } from "./small-stead/electron.ts";
import type { SurfaceDoor } from "./surfaces/electron.ts";

// The console's page opens two kinds of window of its own: panes outside, and the small stead.
export interface PageWindows {
  leaving(): boolean;
  readonly surfaces: SurfaceDoor;
  readonly smallStead?: SmallSteadDoor | undefined;
}

export function guardEveryNavigation(windows: PageWindows): void {
  const surfaces = everyPageWindow(windows);
  app.on("web-contents-created", (_event, contents) =>
    guardNavigation(contents, surfaces, windows),
  );
}

function everyPageWindow(windows: PageWindows): SurfaceDoor {
  return {
    ...windows.surfaces,
    holds: (contents) =>
      windows.surfaces.holds(contents) || windows.smallStead?.holds(contents) === true,
  };
}

function guardNavigation(contents: WebContents, surfaces: SurfaceDoor, windows: PageWindows): void {
  contents.on("will-navigate", (event) => {
    if (!obeyed(navigationFrom(contents, event.url, surfaces))) event.preventDefault();
  });
  contents.on("will-redirect", (event) => {
    if (!obeyed(redirectVerdict(event.url, isAppPage))) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url, frameName }) =>
    windows.leaving()
      ? { action: "deny" }
      : answered(windowOpenedFrom(contents, url, frameName, surfaces), contents, windows),
  );
  contents.on("did-create-window", (child, { frameName }) => {
    if (windows.leaving()) {
      if (!child.isDestroyed()) child.destroy();
      return;
    }
    if (isSmallSteadFrame(frameName)) windows.smallStead?.adopt(contents, child);
    else windows.surfaces.adopt(contents, child, frameName);
  });
}

function navigationFrom(
  contents: WebContents,
  target: string,
  surfaces: SurfaceDoor,
): NavigationVerdict {
  if (surfaces.holds(contents)) return leavingSurfaceVerdict(target);
  return navigationVerdict(target, contents.getURL(), isAppPage);
}

function windowOpenedFrom(
  contents: WebContents,
  target: string,
  frameName: string,
  surfaces: SurfaceDoor,
): WindowOpenVerdict {
  if (surfaces.holds(contents)) return leavingSurfaceVerdict(target);
  return windowOpenVerdict(target, contents.getURL(), isAppPage, frameName);
}

function answered(
  verdict: WindowOpenVerdict,
  opener: WebContents,
  windows: PageWindows,
): WindowOpenHandlerResponse {
  if (verdict.kind !== "surface" && verdict.kind !== "small-stead") {
    obeyed(verdict);
    return { action: "deny" };
  }
  const options =
    verdict.kind === "surface"
      ? windows.surfaces.windowOptions(opener)
      : windows.smallStead?.windowOptions(opener);
  if (options === undefined) return { action: "deny" };
  return { action: "allow", overrideBrowserWindowOptions: options };
}

function obeyed(verdict: NavigationVerdict): boolean {
  if (verdict.kind === "hand-off") openInBrowser(verdict.url);
  return verdict.kind === "follow";
}

function openInBrowser(url: string): void {
  const verdict = externalVerdict(url, []);
  if (verdict.ok) void shell.openExternal(verdict.url).catch(() => undefined);
}
