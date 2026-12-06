import type { StreamNotice } from "@keywork-app/client";
import { describe, expect, it, vi } from "vitest";
import {
  createCreatureThemes,
  createHandTeller,
  creatureThemesStorageKey,
  tellTheEngineWhetherThemesShow,
} from "./window-themes.ts";

describe("telling the engine the keeper chose a window's theme", () => {
  it("tells once for an act, again for the next, and not once the engine's row says so", async () => {
    const heard: Array<(told: boolean) => void> = [];
    const clearTheme = vi.fn(() => new Promise<boolean>((resolve) => heard.push(resolve)));
    const tell = createHandTeller(clearTheme);
    tell({ id: "set-1", themeBy: "creature" });
    tell({ id: "set-1", themeBy: "creature" });
    expect(clearTheme).toHaveBeenCalledTimes(1);
    heard[0]?.(true);
    await Promise.resolve();
    tell({ id: "set-1", themeBy: "keeper" });
    expect(clearTheme).toHaveBeenCalledTimes(1);
    tell({ id: "set-1" });
    expect(clearTheme).toHaveBeenCalledTimes(2);
    tell(undefined);
    expect(clearTheme).toHaveBeenCalledTimes(2);
  });
});

describe("telling the engine whether a creature's theme shows", () => {
  it("says so on attach, on a change and when the stream comes back, and remembers it", async () => {
    const items: Record<string, string> = {};
    const themes = createCreatureThemes({
      getItem: (key) => items[key] ?? null,
      setItem: (key, value) => {
        items[key] = value;
      },
    });
    const notices = new Set<(notice: StreamNotice) => void>();
    const reportTheme = vi.fn(async () => undefined);
    const stop = tellTheEngineWhetherThemesShow(
      themes,
      { reportTheme },
      {
        onNotice: (listener) => {
          notices.add(listener);
          return () => notices.delete(listener);
        },
      },
    );
    const connected = (): void => {
      for (const notice of notices) notice({ kind: "connected" });
    };
    await Promise.resolve();
    themes.allow(false);
    connected();
    connected();
    await Promise.resolve();
    expect(reportTheme.mock.calls).toEqual([[true], [false], [false]]);
    expect(items[creatureThemesStorageKey]).toBe("off");
    stop();
    themes.allow(true);
    await Promise.resolve();
    expect(reportTheme).toHaveBeenCalledTimes(3);
  });
});
