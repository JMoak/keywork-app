import type { ConsoleClient } from "@keywork-app/client";
import { steadProfile } from "@keywork-app/product";
import type { BusEnvelope, Setting } from "@keywork-app/protocol";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../app.tsx";
import { browserHost } from "../host/browser.ts";
import type { HostPort } from "../host/port.ts";
import type { Desk, ScreenRect, SurfaceShow, SurfacesPort } from "../surfaces/port.ts";
import type { Realm } from "../surfaces/runtime/realm.ts";
import { fakeDesktop } from "../surfaces/runtime/testing.ts";
import { themeNamed } from "../theme/themes.ts";
import { conversation, conversationId, homePath, reading, wren } from "../yard/app-testing.tsx";
import { aSetting, eventFeed, proposed } from "../yard/testing.ts";
import { fakeClient, noServerAnswers } from "./client-testing.ts";
import { frontStorageKey } from "./front.ts";

const restores: Array<() => void> = [];

beforeEach(() => localStorage.setItem(frontStorageKey(steadProfile), "tiles"));

afterEach(() => {
  cleanup();
  for (const restore of restores.splice(0)) restore();
  localStorage.clear();
});

const laptop: ScreenRect = { x: 0, y: 0, width: 1920, height: 1040 };

const desk: Desk = {
  console: { x: 560, y: 100, width: 761, height: 800 },
  consoleMaximized: false,
  workArea: laptop,
  displays: [{ bounds: { ...laptop, height: 1080 }, workArea: laptop, scaleFactor: 1 }],
  cursor: { x: 640, y: 480 },
};

function standingDesktop() {
  const fake = fakeDesktop({ announces: false });
  const shows: SurfaceShow[] = [];
  const windows: Realm[] = [];
  const open = window.open;
  window.open = ((url?: string | URL, frame?: string) => {
    const child = open.call(window, url, frame) as Realm;
    windows.push(child);
    queueMicrotask(() => fake.announce(String(frame)));
    return child;
  }) as typeof window.open;
  restores.push(() => {
    window.open = open;
    for (const child of windows) if (!child.closed) child.close();
  });
  const port: SurfacesPort = {
    ...fake.port,
    desk: async () => desk,
    show: (request) => {
      shows.push(request);
      return fake.port.show(request);
    },
  };
  const frameNamed = (title: string): HTMLElement | undefined =>
    windows
      .flatMap((child) => (child.closed ? [] : [...child.document.querySelectorAll(".kw-frame")]))
      .find((frame) => frame.querySelector(".kw-frame-name")?.textContent === title) as
      | HTMLElement
      | undefined;
  return { port, shows, frameNamed };
}

async function steadWith(surfaces: SurfacesPort) {
  const feed = eventFeed();
  const clearTheme = vi.fn(async () => undefined);
  const reportTheme = vi.fn(async () => undefined);
  const client = fakeClient({
    workspace: async () => reading(),
    sessions: async () => [conversation],
    session: async (id) =>
      id === conversationId
        ? { ...conversation, cwd: homePath, asOf: 0, live: true, messages: [] }
        : undefined,
    creatures: async () => [wren],
    routines: async () => [],
    listCreatureProjects: async () => ({ projects: [] }),
    bots: async () => [{ name: "wren", sigil: "W", source: "project", sessions: 1 }],
    settings: async () => [],
    events: feed.events,
    clearTheme,
    reportTheme,
  } as Partial<ConsoleClient>);
  const host: HostPort = {
    ...browserHost({
      server: { url: "http://127.0.0.1:4770", token: "t" },
      fetch: noServerAnswers,
    }),
    surfaces,
    openHome: async () => ({
      ok: true,
      opened: {
        workspace: homePath,
        serverLabel: "localhost",
        attached: true,
        version: "test",
        binary: undefined,
      },
    }),
  };
  render(() => <App profile={steadProfile} host={host} connect={() => client} />);
  await screen.findByText("Wren at home", { selector: ".kw-frame-name" });
  return { feed, clearTheme, reportTheme };
}

const note = (id: string, title: string, more: Partial<Setting> = {}): Setting =>
  aSetting({
    id,
    sessionId: conversationId,
    what: { kind: "note", ref: `${title} in a few lines`, title },
    where: "outside",
    ...more,
  });

const changed = (id: number, setting: Setting): BusEnvelope => ({
  id,
  ts: setting.at,
  sessionId: setting.sessionId,
  type: "show.changed",
  payload: { setting },
});

describe("three things a creature sets out, one in the twin of his theme", () => {
  it("stands apart in the twin, goes back to his own at one press, and stays his after", async () => {
    const desktop = standingDesktop();
    const { feed, clearTheme, reportTheme } = await steadWith(desktop.port);
    const worn = themeNamed(document.documentElement.dataset.theme ?? "");
    const twin = themeNamed(worn?.pair ?? "");
    const read = note("set-2", "Read me", { theme: "twin", themeBy: "creature" });
    feed.emit([
      proposed(1, note("set-1", "Plan")),
      proposed(2, read),
      proposed(3, note("set-3", "Parts")),
    ]);
    await waitFor(() => expect(desktop.shows).toHaveLength(3), { timeout: 4000 });

    const backdropOf = (title: string): string | undefined =>
      desktop.shows.find((show) => show.title === title)?.backdrop;
    expect(backdropOf("Read me")).toBe(twin?.tokens.background);
    expect(backdropOf("Plan")).toBe(worn?.tokens.background);
    const frame = desktop.frameNamed("Read me") as HTMLElement;
    expect(frame.dataset.attire).toBe("creature");
    expect(frame.dataset.theme).toBe(twin?.name);
    expect(frame.closest<HTMLElement>(".kw-outside")?.dataset.theme).toBe(twin?.name);
    expect(desktop.frameNamed("Plan")?.hasAttribute("data-theme")).toBe(false);
    const control = frame.querySelector<HTMLButtonElement>(".kw-frame-turnover");
    expect(control?.title).toBe("Wren chose this theme. Turn over for your own · ctrl+k shift+q");

    control?.click();
    expect(frame.hasAttribute("data-theme")).toBe(false);
    expect(frame.closest<HTMLElement>(".kw-outside")?.hasAttribute("data-theme")).toBe(false);
    expect(clearTheme.mock.calls).toEqual([["set-2"]]);
    feed.emit([changed(4, { ...read, theme: "nord" })]);
    await waitFor(() => expect(control?.title).toMatch(/^Turn over to its/));
    expect(frame.hasAttribute("data-theme")).toBe(false);
    expect(reportTheme.mock.calls).toEqual([[true]]);
  });
});
