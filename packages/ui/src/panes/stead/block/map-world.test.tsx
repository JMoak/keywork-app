import * as habitat from "@keywork-app/habitat/block";
import { journeyFrame, journeyMs, levelEye } from "@keywork-app/habitat/block";
import type { CreatureSummary, FeedItem, MeshCensus } from "@keywork-app/protocol";
import { cleanup, fireEvent, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { feedItem } from "../../../feed/testing.ts";
import { keymapFromConfig } from "../../../keys/index.ts";
import { definitionOf } from "../../index.ts";
import { mountPane, overviewShell } from "../../overview/testing.tsx";
import type { ShellSeams } from "../../registry.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const steadPane = definitionOf("stead");

describe("stepping back to the map", () => {
  function home(): ShellSeams {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const base = overviewShell().shell;
    const shell: ShellSeams = {
      ...base,
      store: {
        ...base.store,
        surfaces: { state: { bots: [], ordinals: {} } },
      } as unknown as ShellSeams["store"],
      client: {
        ...base.client,
        creatures: async () => [ada],
        routines: async () => [],
        creatureHandoffs: async () => [],
        creatureWorksites: async () => [],
        meshPeers: async () => census,
      } as unknown as ShellSeams["client"],
    };
    return shell;
  }

  it("points to the name of each painted creature even when the roster is shuffled", async () => {
    const residents = [
      { ...ada, slug: "third", name: "Osk", skin: "folio" },
      { ...ada, slug: "first", name: "Pip", skin: "newfie" },
      { ...ada, slug: "second", name: "Moss", skin: "beaver" },
    ];
    const base = home();
    const figures = vi.spyOn(habitat, "figureRectsOf");
    const { container } = mountPane(
      steadPane.component,
      { kind: "stead" },
      {
        ...base,
        client: { ...base.client, creatures: async () => residents } as ShellSeams["client"],
      },
    );
    const canvas = container.querySelector(".kw-stead-block canvas");
    if (!canvas) throw new Error("missing town");
    await waitFor(() => expect(figures.mock.results.at(-1)?.value.size).toBe(3));
    const list = figures.mock.lastCall?.[0];
    if (!list) throw new Error("missing picture");
    const bodies = habitat.figureRectsOf(list, "body");
    for (const { slug, name } of residents) {
      const body = bodies.get(slug);
      if (!body) throw new Error("missing body");
      const clientX = (body.x + body.width / 2) * list.view.scale;
      const clientY = (body.y + body.height / 2) * list.view.scale;
      canvas.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX, clientY }));
      const plate = container.querySelector<HTMLElement>(".kw-stead-figure-name");
      expect(plate?.textContent).toBe(name);
      expect(Number.parseFloat(plate?.style.left ?? "")).toBeCloseTo(clientX, 0);
    }
  });

  it("lights work known only to the feed and keeps the scene through line updates", async () => {
    const now = Date.now();
    const active = feedItem("work", 1, {
      creature: "ada",
      state: "working",
      stateAt: new Date(now - habitat.smokeAfterMs - 1000).toISOString(),
    });
    const [items, setItems] = createSignal<FeedItem[]>([active]);
    const scenes = vi.spyOn(habitat, "blockScene");
    const { container } = mountPane(
      steadPane.component,
      { kind: "stead" },
      {
        ...home(),
        feedItems: {
          view: () => ({ items, onEnter: () => () => {} }),
          store: { standing: () => "ready" },
        } as unknown as ShellSeams["feedItems"],
      },
    );
    const spoken = () =>
      container.querySelector(".kw-stead-block")?.getAttribute("aria-description");
    await waitFor(() => expect(spoken()).toContain("ada · lit window"));
    expect(spoken()).toContain("ada · smoke");
    scenes.mockClear();
    setItems([
      {
        ...active,
        line: { by: "creature", at: active.at, since: active.stateAt, text: "another line" },
      },
    ]);
    expect(scenes).not.toHaveBeenCalled();
    setItems([{ ...active, stale: true }]);
    await waitFor(() => expect(spoken()).not.toContain("ada · lit window"));
    expect(spoken()).not.toContain("ada · smoke");
    expect(spoken()).not.toContain("ada · working now");
  });

  it("keeps the longest wait in view and counts what falls beyond the pan", async () => {
    const residents = Array.from({ length: 16 }, (_, i) => ({
      ...ada,
      slug: `resident-${i}`,
      name: `Resident ${i}`,
      conversation: `chat-${i}`,
    }));
    const [items, setItems] = createSignal<FeedItem[]>([]);
    const base = home();
    const figures = vi.spyOn(habitat, "figureRectsOf");
    const width = 180;
    const { container, act } = mountPane(
      steadPane.component,
      { kind: "stead" },
      {
        ...base,
        client: { ...base.client, creatures: async () => residents } as ShellSeams["client"],
        ground: () => ({ room: { x: 0, y: 0, width, height: 350 } }),
        feedItems: {
          view: () => ({ items, onEnter: () => () => {} }),
          store: { standing: () => "ready" },
        } as unknown as ShellSeams["feedItems"],
      },
    );
    const town = container.querySelector(".kw-stead-block");
    const painted = () => {
      const list = figures.mock.lastCall?.[0];
      if (!list) throw new Error("missing town");
      const { scale, pan } = list.view;
      expect(pan?.x).toBeGreaterThan(0);
      const bounds = (rect: habitat.ArtRect) => ({
        left: rect.x * scale,
        right: (rect.x + rect.width) * scale,
      });
      const bodies = Array.from(habitat.figureRectsOf(list, "body"), ([slug, rect]) => ({
        slug,
        ...bounds(rect),
      })).sort((a, b) => a.left - b.left);
      const places = Array.from(habitat.placeRectsOf(list).values(), bounds);
      return { bodies, places };
    };
    await waitFor(() => expect(figures.mock.results.at(-1)?.value.size).toBe(residents.length));
    const { bodies } = painted();
    const left = bodies.at(0);
    const right = bodies.at(-1);
    const middle = bodies[Math.floor(bodies.length / 2)];
    if (!left || !right || !middle) throw new Error("missing residents");
    expect(left.right).toBeLessThan(0);
    expect(right.left).toBeGreaterThan(width);
    const need = (creature: string, age: number) =>
      feedItem(creature, age, {
        creature,
        state: "needs-you",
        stateAt: new Date(Date.now() - age * 60000).toISOString(),
      });
    for (const [oldest, recent] of [
      [right, left],
      [left, right],
    ] as const) {
      setItems([need(recent.slug, 1), need(middle.slug, 10), need(oldest.slug, 20)]);
      await waitFor(() => {
        const { bodies, places } = painted();
        const held = bodies.find((b) => b.slug === oldest.slug);
        if (!held) throw new Error("missing waiter");
        expect(held.left).toBeGreaterThanOrEqual(0);
        expect(held.right).toBeLessThanOrEqual(width);
        const outside = (r: { left: number; right: number }) => r.right <= 0 || r.left >= width;
        expect(bodies.some((b) => b.slug === recent.slug && outside(b))).toBe(true);
        const spoken = town?.getAttribute("aria-label");
        expect(spoken).toContain(`${bodies.filter(outside).length} creatures offscreen`);
        expect(spoken).toContain(`${places.filter(outside).length} places offscreen`);
        const name = (slug: string) => residents.find((r) => r.slug === slug)?.name;
        expect(spoken).toContain(
          `${name(oldest.slug)}, ${name(middle.slug)}, and ${name(recent.slug)} need you`,
        );
        expect(spoken).not.toMatch(/mark|lamp|window|bell/);
        const detail = town?.getAttribute("aria-description");
        expect(detail).not.toContain("exclamation mark");
        expect(detail).toContain(
          `${name(recent.slug)} · needs you · off the ${oldest === right ? "left" : "right"} edge`,
        );
      });
    }
    for (let stop = 0; stop < residents.length + 2; stop++) {
      act("stead.down");
      await waitFor(() => {
        const cursor = town?.querySelector<HTMLElement>(".kw-stead-cursor");
        if (!cursor) throw new Error("no cursor");
        const x = Number.parseFloat(cursor.style.left);
        const y = Number.parseFloat(cursor.style.top);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + Number.parseFloat(cursor.style.width)).toBeLessThanOrEqual(width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y + Number.parseFloat(cursor.style.height)).toBeLessThanOrEqual(350);
      });
    }
  });

  it("opens Straight with one row of picture controls and cycles all four views in place", () => {
    const base = home();
    const keys = keymapFromConfig();
    const rebind = vi.fn();
    const { container, act } = mountPane(
      steadPane.component,
      { kind: "stead" },
      {
        ...base,
        rebind,
        keys: { ...base.keys, chord: (action) => keys.describe(action) ?? "" },
        ground: () => ({
          room: { x: 0, y: 0, width: 560, height: 310 },
        }),
      },
    );
    expect(container.querySelectorAll(".kw-town-hand-row")).toHaveLength(1);
    const buttons = [...container.querySelectorAll<HTMLButtonElement>(".kw-town-hand button")];
    const label = (index: number) => buttons[index]?.querySelector("span")?.textContent;
    expect(buttons.map((_, i) => label(i))).toEqual([
      "‹",
      "›",
      "Straight",
      "Deco Silver",
      "With the app",
      "Map",
    ]);
    expect(buttons.map((button) => button.querySelector("kbd")?.textContent)).toEqual([
      "←",
      "→",
      "v",
      "t",
      "l",
      "m",
    ]);
    expect(buttons.map((button) => button.getAttribute("aria-keyshortcuts"))).toEqual([
      "ArrowLeft",
      "ArrowRight",
      "v",
      "t",
      "l",
      "m",
    ]);
    expect(buttons.every((button) => button.querySelector(".kw-key-hint"))).toBe(true);
    expect(buttons[2]?.title).toContain("(v)");
    const view = buttons[2];
    if (!view) throw new Error("missing view button");
    const town = container.querySelector<HTMLElement>(".kw-stead-block");
    act("stead.turn-right");
    view.focus();
    for (const [name, eye, corners] of [
      ["Corner", "level", true],
      ["Raised", "raised", false],
      ["Isometric", "raised", true],
      ["Straight", "level", false],
    ] as const) {
      if (name === "Corner") fireEvent.click(view);
      else act("stead.view");
      expect(label(2)).toBe(name);
      expect(rebind).toHaveBeenLastCalledWith("p1", expect.objectContaining({ eye, corners }));
      expect(town?.dataset.side).toBe(corners ? "corner" : "right");
      expect(document.activeElement).toBe(view);
    }
    act("stead.eye");
    expect(label(2)).toBe("Raised");
    act("stead.eye");
    expect(label(2)).toBe("Straight");
    for (const light of ["Night", "Day", "Clock", "With the app"]) {
      act("stead.light");
      expect(label(4)).toBe(light);
    }
    for (const kit of ["Deco Rose", "Neon", "Lantern", "Terrace", "Deco Silver"]) {
      act("stead.style");
      expect(label(3)).toBe(kit);
    }
  });

  it("keeps the chosen side and restores the custom camera when leaving isometric", async () => {
    const rebind = vi.fn();
    const { container, act } = mountPane(
      steadPane.component,
      { kind: "stead", eye: "level" },
      {
        ...home(),
        rebind,
        ground: () => ({
          room: { x: 0, y: 0, width: 560, height: 310 },
        }),
      },
    );
    const button = container.querySelector<HTMLButtonElement>(
      ".kw-town-hand-row button:nth-child(3)",
    );
    const town = container.querySelector<HTMLElement>(".kw-stead-block");
    if (!button || !town) throw new Error("missing town camera");
    act("stead.turn-right");
    button.focus();
    act("stead.isometric");
    expect(button.querySelector("span")?.textContent).toBe("Isometric");
    expect(rebind).toHaveBeenLastCalledWith(
      "p1",
      expect.objectContaining({ eye: "raised", corners: true }),
    );
    expect(town.dataset.side).toBe("corner");
    expect(document.activeElement).toBe(button);
    act("stead.isometric");
    expect(button.querySelector("span")?.textContent).toBe("Straight");
    expect(rebind).toHaveBeenLastCalledWith(
      "p1",
      expect.objectContaining({ eye: "level", corners: undefined }),
    );
    expect(town.dataset.side).toBe("right");
    act("stead.map");
    await waitFor(() =>
      expect(container.querySelector<HTMLElement>(".kw-stead-map")?.dataset.lands).toBe("2"),
    );
    act("stead.isometric");
    expect(town.hidden).toBe(false);
    expect(button.querySelector("span")?.textContent).toBe("Isometric");
    act("stead.corners");
    expect(button.querySelector("span")?.textContent).toBe("Raised");
    act("stead.isometric");
    act("stead.isometric");
    expect(rebind).toHaveBeenLastCalledWith(
      "p1",
      expect.objectContaining({ eye: "raised", corners: false }),
    );
  });

  it("returns to the same town view, by key and by press, through whole camera steps", async () => {
    const { container, act } = mountPane(steadPane.component, { kind: "stead" }, home());
    const town = container.querySelector<HTMLElement>(".kw-stead-block");
    const map = (): HTMLElement | null => container.querySelector(".kw-stead-map");
    if (town === null) throw new Error("no town");
    await waitFor(() =>
      expect(container.querySelector(".kw-ov-head-lead")?.textContent).toMatch(/1 creature/),
    );

    act("stead.turn-right");
    expect(town.dataset.side).toBe("right");

    act("stead.map");
    await waitFor(() => expect(map()?.dataset.lands).toBe("2"));
    await waitFor(() =>
      expect(map()?.getAttribute("aria-description")).toContain(
        "bridge to spark-ad4d · direct connection",
      ),
    );
    expect(map()?.getAttribute("aria-description")).toContain("moak-main · home");
    expect(town.hidden).toBe(true);
    expect(map()?.dataset.side).toBe("right");
    act("stead.map");
    expect(map()).toBeNull();
    expect(container.querySelector(".kw-stead-block")).toBe(town);
    expect(town.hidden).toBe(false);
    expect(town.dataset.side).toBe("right");

    const button = [
      ...container.querySelectorAll<HTMLButtonElement>(".kw-town-hand-row button"),
    ].find((each) => each.querySelector("span")?.textContent === "Map");
    if (button === undefined) throw new Error("no way to the map by pointer");
    fireEvent.click(button);
    await waitFor(() => expect(map()?.dataset.lands).toBe("2"));
    act("stead.down");
    const cursor = await waitFor(() => {
      const held = map()?.querySelector<HTMLElement>(".kw-stead-cursor");
      if (held === null || held === undefined) throw new Error("no cursor on the map");
      return held;
    });
    expect(cursor.dataset.land).toBe("home-machine");
    const canvas = map()?.querySelector("canvas");
    if (canvas === null || canvas === undefined) throw new Error("no map canvas");
    fireEvent.click(canvas, {
      clientX: Number.parseFloat(cursor.style.left) + Number.parseFloat(cursor.style.width) / 2,
      clientY: Number.parseFloat(cursor.style.top) + Number.parseFloat(cursor.style.height) / 2,
    });
    await waitFor(() => expect(map()).toBeNull());
    expect(container.querySelector(".kw-stead-block")).toBe(town);
    expect(town.hidden).toBe(false);
    expect(town.dataset.side).toBe("right");

    act("stead.map");
    await waitFor(() => expect(map()?.dataset.lands).toBe("2"));
    act("stead.back");
    expect(map()).toBeNull();
    expect(town.dataset.side).toBe("right");

    const back = { way: "back", townScale: 4, mapScale: 2, townEye: levelEye } as const;
    const frames = [0, 0.25, 0.5, 0.75, 1].map((share) => journeyFrame(back, share * journeyMs));
    expect(frames[0]).toEqual({ scale: 4, eye: levelEye, shift: 0, over: false });
    expect(frames.every((frame) => Number.isInteger(frame.scale))).toBe(true);
    expect(frames.at(-1)).toMatchObject({ scale: 2, shift: 1, over: true });
    expect(journeyFrame({ ...back, way: "in" }, journeyMs)).toEqual({
      scale: 4,
      eye: levelEye,
      shift: 0,
      over: true,
    });
  });
});

const at = new Date(Date.now() - 60_000).toISOString();

const ada: CreatureSummary = {
  slug: "ada",
  name: "ada",
  sigil: "◆",
  created: at,
  skin: "kid",
  seed: 3,
  workshop: "host",
  models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
  conversation: "talk",
  threads: 1,
};

const peer = (stableId: string, machine: string, path: { kind: string; endpoint?: string }) => ({
  stableId,
  machine,
  dnsName: `${machine}.example.ts.net.`,
  os: "linux",
  addresses: ["100.64.0.9"],
  tags: [],
  user: null,
  online: true,
  active: true,
  candidate: true,
  path,
  node: null,
});

const census: MeshCensus = {
  self: peer("home-machine", "moak-main", { kind: "unknown" }),
  peers: [peer("spark", "spark-ad4d", { kind: "direct", endpoint: "192.168.4.58:41641" })],
};
