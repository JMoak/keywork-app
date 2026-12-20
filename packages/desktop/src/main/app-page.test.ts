import { afterEach, expect, it, vi } from "vitest";
import { appPage, isAppPage, rendererDevServer } from "./app-page.ts";

const app = vi.hoisted(() => ({ isPackaged: true }));
vi.mock("electron", () => ({ app, ipcMain: {} }));

afterEach(() => vi.unstubAllEnvs());

it("only loads and trusts a renderer server in development", () => {
  const server = "https://example.com/";
  vi.stubEnv("ELECTRON_RENDERER_URL", server);
  expect(rendererDevServer()).toBeUndefined();
  expect(appPage()).toMatch(/^file:.*\/renderer\/index\.html$/);
  expect(isAppPage(server)).toBe(false);
  expect(isAppPage(`${appPage()}?companion=1`)).toBe(true);

  app.isPackaged = false;
  expect(appPage()).toBe(server);
  expect(isAppPage(server)).toBe(true);
});
