import { project } from "@keywork-app/habitat";
import {
  backdropOf,
  blockScene,
  drawList,
  firefliesOf,
  firstKit,
  identityCount,
  kits,
  lanternKit,
  levelEye,
  neonKit,
  type Picture,
  raisedEye,
  residentsOf,
  resolveBlockPalette,
  restCamera,
  systemColourNames,
  viewOf,
} from "@keywork-app/habitat/block";
import { noon, pageGround, sketchTown } from "@keywork-app/habitat/block/testing";
import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AppFault, createAppFault } from "../../../chrome/app-fault.tsx";
import { rampStops } from "../../../chrome/pane-frame.tsx";
import { feedItem } from "../../../feed/testing.ts";
import { TownMarks } from "../../../small-stead/marks.tsx";
import { coatOf } from "../herd.ts";
import { artPointOf, BlockWorld, type BlockWorldControls, deviceSizeOf } from "./block-world.tsx";
import { cameraAt, cornered, cornerMs, stillMotion, turned, turnMs } from "./motion.ts";
import { paintPicture, textureCache } from "./paint.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a creature's colour in the world", () => {
  it("is the same colour the console's chrome gives the creature, seeded or not", () => {
    const town = sketchTown(12);
    const mixed = {
      ...town,
      creatures: Object.fromEntries(
        Object.entries(town.creatures).map(([slug, creature], index) => [
          slug,
          { ...creature, seed: index % 3 === 0 ? undefined : 7919 * index + 3 },
        ]),
      ),
    };
    const ranks = Object.keys(mixed.creatures).sort();
    for (const kit of kits) {
      expect(identityCount(kit)).toBe(rampStops);
      for (const resident of residentsOf(mixed, kit)) {
        const chrome = coatOf(mixed.creatures[resident.slug], ranks.indexOf(resident.slug));
        expect(resident.identity + 1, resident.slug).toBe(chrome);
      }
    }
  });
});

describe("forced colours", () => {
  it("paints the world in system colours alone, outlining each face, when the system forces colours", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("forced-colors") || query.includes("reduce"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const painted = styledCanvas();
    render(() => <BlockWorld world={sketchTown(5)} focused={false} hidden={false} kit={neonKit} />);
    await vi.advanceTimersByTimeAsync(50);
    expect(painted.styles().size).toBeGreaterThan(0);
    expect([...painted.styles()].every((style) => systemNames.has(style))).toBe(true);
    expect(painted.styles()).toContain("CanvasText");
    vi.unstubAllGlobals();
  });
});

describe("fitting, ticks and motion", () => {
  it("measures the canvas in whole device pixels and maps the pointer to art pixels", () => {
    expect(deviceSizeOf(640.4, 480, 1.25)).toEqual({ width: 801, height: 600, dpr: 1.25 });
    const world = blockScene(sketchTown(5), { kit: neonKit, appearance: "night", now: noon }).world;
    const list = drawList(world, restCamera(0, raisedEye), viewOf(world, 1008, 580, raisedEye));
    const size = deviceSizeOf(1008, 580, 1);
    expect(artPointOf(list, size, 30, 60)).toEqual({
      x: 30 / list.view.scale,
      y: 60 / list.view.scale,
    });
  });
});

describe("painting a picture", () => {
  it("bounds texture and colour keys through a turn without rounding a resting corner", () => {
    const world = blockScene(sketchTown(5), {
      kit: firstKit,
      appearance: "night",
      now: noon,
    }).world;
    const view = viewOf(world, 1600, 900, levelEye);
    const palette = resolveBlockPalette(firstKit, "night");
    const colours = new Set<string>();
    const counted = {
      ...palette,
      colourOf: (...args: Parameters<typeof palette.colourOf>) => {
        colours.add(args.join("|"));
        return palette.colourOf(...args);
      },
    };
    const make = vi.fn(fakeCanvas);
    const cache = textureCache(() => counted, make);
    const turn = turned(stillMotion(0, levelEye), 1, 0, false);
    const haze = palette.colours.haze;
    const { context } = recordingContext();
    for (let step = 0; step <= 38; step++) {
      const list = drawList(world, cameraAt(turn, (step * turnMs) / 38), view, 0, haze);
      paintPicture(context, { list, backdrop: [], lights: [] }, counted, cache);
    }
    expect(make.mock.calls.length).toBeLessThan(1500);
    expect(colours.size).toBeLessThan(8192);
    const corner = restCamera(0, raisedEye, true);
    const list = drawList(world, corner, viewOf(world, 1600, 900, raisedEye), 0, haze);
    expect(list.quads.some((quad) => Math.abs(quad.haze - haze * Math.SQRT1_2) < 1e-12)).toBe(true);
  });

  it("paints the sky, every quad on whole pixels with smoothing off, and the drifting lights, from a cache kept per theme", () => {
    const world = blockScene(sketchTown(5), { kit: neonKit, appearance: "night", now: noon }).world;
    const view = viewOf(world, 1008, 580, raisedEye);
    const list = drawList(world, restCamera(1, raisedEye), view, 0, neonKit.colours.night.haze);
    const picture: Picture = {
      list,
      backdrop: backdropOf(neonKit.colours.night, view),
      lights: firefliesOf(neonKit.colours.night, view, list.pivot.y, 0),
    };
    const context = recordingContext();
    let kit = neonKit;
    const palette = () => resolveBlockPalette(kit, "night", pageGround.night);
    const made: number[] = [];
    const cache = textureCache(palette, (width, height) => {
      made.push(width * height);
      return fakeCanvas(width, height);
    });
    paintPicture(context.context, picture, palette(), cache);
    expect(context.smoothing()).toBe(false);
    expect(context.transforms.length).toBeGreaterThanOrEqual(list.quads.length);
    expect(context.transforms.every((matrix) => matrix.every(Number.isInteger))).toBe(true);
    expect(context.fills()).toBeGreaterThan(picture.backdrop.length);
    expect(context.alphas()).toContain(picture.lights[0]?.alpha);
    const first = made.length;
    paintPicture(context.context, picture, palette(), cache);
    expect(made.length).toBe(first);
    kit = lanternKit;
    paintPicture(context.context, picture, palette(), cache);
    expect(made.length).toBe(first * 2);
  });
});

describe("the block world on the stead", () => {
  it("keeps the last frame, tells the fault card once and retries a failed paint", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(noon);
    stubCanvas();
    const front = recordingContext().context;
    const back = recordingContext().context;
    const blit = vi.spyOn(front, "drawImage");
    const fill = vi.spyOn(front, "fillRect");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return (this.isConnected ? front : back) as unknown as RenderingContext;
    });
    const [kit, setKit] = createSignal(neonKit);
    let fault: AppFault | undefined;
    const world = sketchTown(1);
    const { container } = render(() => {
      fault = createAppFault({ writeClipboard: async () => {} });
      return <BlockWorld world={world} focused={true} hidden={false} kit={kit()} />;
    });
    await vi.advanceTimersByTimeAsync(50);
    const stage = container.querySelector(".kw-stead-block");
    expect(blit).toHaveBeenCalled();
    blit.mockClear();
    const failure = vi.spyOn(back, "fillRect").mockImplementation(() => {
      throw new Error("paint failed");
    });
    setKit(lanternKit);
    await vi.advanceTimersByTimeAsync(1100);
    expect(failure.mock.calls.length).toBeGreaterThan(1);
    expect(stage?.hasAttribute("data-stale")).toBe(true);
    expect(fault?.standing()).toMatchObject({ count: 1, message: "paint failed" });
    expect(blit).not.toHaveBeenCalled();
    expect(fill).not.toHaveBeenCalled();
    failure.mockRestore();
    await vi.advanceTimersByTimeAsync(1100);
    expect(blit).toHaveBeenCalled();
    expect(stage?.hasAttribute("data-stale")).toBe(false);
  });

  it("schedules nothing for a settled street and cancels every wake when hidden", async () => {
    vi.useFakeTimers();
    const now = noon + 100 * 86_400_000;
    vi.setSystemTime(now);
    stubCanvas();
    const [hidden, setHidden] = createSignal(false);
    const [world, setWorld] = createSignal({ ...sketchTown(1), threads: {}, mills: {} });
    render(() => <BlockWorld world={world()} focused={false} hidden={hidden()} kit={firstKit} />);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    setWorld(sketchTown(1, now));
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    setHidden(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the scene through a streamed reply and catches up when shown", () => {
    vi.useFakeTimers();
    vi.setSystemTime(noon);
    stubCanvas();
    const [controls, setControls] = createSignal<BlockWorldControls>();
    const [hidden, setHidden] = createSignal(false);
    const [world, setWorld] = createSignal(sketchTown(1));
    const kit = { ...neonKit, house: vi.fn(neonKit.house) };
    render(() => (
      <BlockWorld
        world={world()}
        focused={true}
        hidden={hidden()}
        kit={kit}
        onControls={setControls}
      />
    ));
    const scene = () => controls()?.look().world;
    const working = scene();
    expect(working).toBeDefined();
    kit.house.mockClear();
    for (let id = 1; id <= 100; id++) {
      setWorld((held) =>
        project(held, {
          id,
          ts: new Date(noon + id * 16).toISOString(),
          sessionId: "c00-now",
          type: "turn.delta",
          payload: { delta: { type: "text", text: "more" } },
        }),
      );
    }
    expect(world().threads["c00-now"]?.turn?.lastProgressAt).toBe(
      new Date(noon + 1600).toISOString(),
    );
    expect(scene()).toBe(working);
    expect(kit.house).not.toHaveBeenCalled();
    setHidden(true);
    const active = world();
    setWorld({ ...active, threads: {} });
    expect(kit.house).not.toHaveBeenCalled();
    expect(scene()).toBe(working);
    setHidden(false);
    const idle = scene();
    expect(idle).not.toBe(working);
    expect(kit.house).toHaveBeenLastCalledWith(expect.objectContaining({ lit: false }));
    setWorld(active);
    expect(scene()).not.toBe(idle);
    expect(kit.house).toHaveBeenLastCalledWith(expect.objectContaining({ lit: true }));
  });

  it("turns mid-preset and lands exactly on the requested face even when interrupted", () => {
    const diagonal = cornered(stillMotion(0, raisedEye), true, 0, false);
    const turn = turned(diagonal, 1, cornerMs / 2, false);
    expect(cameraAt(turn, cornerMs / 2)).toEqual(cameraAt(diagonal, cornerMs / 2));
    expect(turn.quarter).toBe(1);
    const at = (cornerMs + turnMs) / 2;
    const straight = cornered(turn, false, at, false);
    expect(cameraAt(straight, at)).toEqual(cameraAt(turn, at));
    expect(straight.turn?.to).toBe(restCamera(1, raisedEye).angle);
    expect(cameraAt(straight, at + cornerMs)).toEqual(restCamera(1, raisedEye));
  });

  it("names the figure on pointing, follows its changing work and clears the line on leaving", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(noon);
    stubCanvas();
    const [controls, setControls] = createSignal<BlockWorldControls>();
    const [world, setWorld] = createSignal(sketchTown(1));
    const pick = vi.fn();
    const hover = vi.fn();
    const { container } = render(() => (
      <BlockWorld
        world={world()}
        focused={true}
        hidden={false}
        kit={neonKit}
        onControls={setControls}
        onPick={pick}
        onHover={hover}
      />
    ));
    await vi.advanceTimersByTimeAsync(50);
    const canvas = container.querySelector("canvas");
    const figure = controls()?.figureOnStage("c00");
    if (!canvas || !figure) throw new Error("missing figure");
    canvas.dispatchEvent(
      new MouseEvent("pointermove", {
        bubbles: true,
        clientX: figure.x + figure.width / 2,
        clientY: figure.y + figure.height / 2,
      }),
    );
    expect(hover).toHaveBeenLastCalledWith(
      { target: { kind: "creature", creature: "c00" } },
      expect.stringContaining("c00 · working"),
    );
    const state = world();
    const threads = Object.fromEntries(
      Object.entries(state.threads).map(([id, thread]) => [
        id,
        { ...thread, title: "a new title" },
      ]),
    );
    setWorld({ ...state, threads });
    await vi.advanceTimersByTimeAsync(150);
    expect(hover.mock.lastCall?.[1]).toContain("a new title");
    expect(canvas.parentElement?.getAttribute("aria-label")).toBe("the stead seen from the front");
    const spoken = canvas.parentElement?.getAttribute("aria-description");
    expect(spoken).toContain("left and right arrows");
    expect(spoken).toContain(hover.mock.lastCall?.[1]);
    expect(spoken).toContain("porch bell");
    expect(spoken).toContain("lit window");
    canvas.parentElement?.dispatchEvent(new MouseEvent("pointerleave"));
    expect(hover).toHaveBeenLastCalledWith(undefined, undefined);
    expect(pick).not.toHaveBeenCalled();
  });

  it("explains an edge mark without pressing the street under its arrow", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(noon);
    stubCanvas();
    const [controls, setControls] = createSignal<BlockWorldControls>();
    const work = {
      items: () => [feedItem("work", 1, { creature: "c00", state: "working" })],
      since: () => 0,
    };
    const hover = vi.fn();
    const pick = vi.fn();
    const { container } = render(() => (
      <BlockWorld
        world={sketchTown(1)}
        focused={true}
        hidden={false}
        kit={neonKit}
        light="night"
        cardsWithin={{ x: 0, y: 0, width: 60, height: 400 }}
        onControls={setControls}
        onHover={hover}
        onPick={pick}
      >
        <TownMarks work={work} controls={controls()} />
      </BlockWorld>
    ));
    await vi.advanceTimersByTimeAsync(50);
    const stage = container.querySelector<HTMLElement>(".kw-stead-block");
    const arrow = container.querySelector('.kw-town-mark[data-edge="right"] .kw-town-mark-toward');
    const body = controls()?.figureOnStage("c00");
    if (!stage || !arrow || !body) throw new Error("missing edge mark");
    expect(stage.style.getPropertyValue("--kw-town-ink")).toBe(neonKit.colours.night.roles.ink);
    const at = {
      bubbles: true,
      clientX: body.x + body.width / 2,
      clientY: body.y + body.height / 2,
    };
    arrow.dispatchEvent(new MouseEvent("pointermove", at));
    expect(hover).toHaveBeenLastCalledWith(
      undefined,
      "three dots · working now · off the right edge",
    );
    arrow.dispatchEvent(new MouseEvent("click", at));
    expect(pick).not.toHaveBeenCalled();
  });

  it("anchors an attention mark above the middle of its own body", async () => {
    vi.useFakeTimers();
    stubCanvas();
    const [controls, setControls] = createSignal<BlockWorldControls>();
    const work = {
      items: () => [feedItem("need", 1, { creature: "c01", state: "needs-you" })],
      since: () => 0,
    };
    const { container } = render(() => (
      <BlockWorld
        world={sketchTown(4)}
        focused={false}
        hidden={false}
        kit={neonKit}
        onControls={setControls}
      >
        <TownMarks work={work} controls={controls()} />
      </BlockWorld>
    ));
    await vi.advanceTimersByTimeAsync(50);
    const figure = controls()?.figureOnStage("c01");
    const mark = container.querySelector<HTMLElement>(".kw-town-mark");
    if (!mark || !figure) throw new Error("missing creature or attention mark");
    expect(Number.parseFloat(mark.style.left) + 7).toBe(figure.x + figure.width / 2);
    expect(Number.parseFloat(mark.style.top) + 14).toBeLessThan(figure.y);
  });

  it("turns a quarter at a time on the pane's keys, rests on corners, and changes kit", () => {
    stubCanvas();
    let controls: BlockWorldControls | undefined;
    const [corners, setCorners] = createSignal(false);
    const [kit, setKit] = createSignal(neonKit);
    const { container } = render(() => (
      <BlockWorld
        world={sketchTown(2)}
        focused={true}
        hidden={false}
        kit={kit()}
        corners={corners()}
        onControls={(given) => {
          controls = given;
        }}
      />
    ));
    const stage = container.querySelector<HTMLElement>(".kw-stead-block");
    if (stage === null || controls === undefined) throw new Error("no block world");
    expect(stage.dataset.side).toBe("front");
    expect(stage.dataset.kit).toBe("neon");
    controls.turn(1);
    expect(stage.dataset.side).toBe("right");
    setCorners(true);
    expect(stage.dataset.side).toBe("corner");
    setKit(lanternKit);
    expect(stage.dataset.kit).toBe("lantern");
  });

  it.each([false, true])(
    "paints once and then sleeps under reduced motion, however lively the town (isometric %s)",
    async (isometric) => {
      vi.useFakeTimers();
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("reduce"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      const context = stubCanvas();
      let controls: BlockWorldControls | undefined;
      const [eye, setEye] = createSignal<number | undefined>(isometric ? raisedEye : undefined);
      const { container } = render(() => (
        <BlockWorld
          world={sketchTown(9)}
          focused={false}
          hidden={false}
          kit={neonKit}
          onControls={(stage) => {
            controls = stage;
          }}
          corners={isometric}
          eye={eye()}
        />
      ));
      expect(container.querySelector<HTMLElement>(".kw-stead-block")?.dataset.side).toBe(
        isometric ? "corner" : "front",
      );
      await vi.advanceTimersByTimeAsync(50);
      expect(controls?.look().motion.eye).toBe(isometric ? raisedEye : levelEye);
      const painted = context.clears();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(painted).toBeGreaterThan(0);
      expect(context.clears()).toBe(painted);
      setEye(isometric ? levelEye : raisedEye);
      await vi.advanceTimersByTimeAsync(50);
      expect(controls?.look().motion.eye).toBe(isometric ? levelEye : raisedEye);
      expect(context.clears()).toBeGreaterThan(painted);
      vi.unstubAllGlobals();
    },
  );
});

const systemNames = new Set(Object.values(systemColourNames));

function styledCanvas(): { styles(): ReadonlySet<string> } {
  const styles = new Set<string>();
  const context = {
    canvas: { width: 640, height: 400 },
    fillStyle: "" as unknown,
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    setTransform: () => undefined,
    fillRect() {
      if (typeof this.fillStyle === "string") styles.add(this.fillStyle);
    },
    clearRect: () => undefined,
    drawImage: () => undefined,
    createPattern: () => ({}),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as RenderingContext,
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  return { styles: () => styles };
}

function stubCanvas(): { clears(): number } {
  const recorded = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    recorded.context as unknown as RenderingContext,
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  return { clears: () => recorded.fills() };
}

function recordingContext() {
  const transforms: number[][] = [];
  const alphas: number[] = [];
  let smoothing = true;
  let fills = 0;
  let alpha = 1;
  const context = {
    canvas: { width: 640, height: 400 },
    fillStyle: "",
    set imageSmoothingEnabled(value: boolean) {
      smoothing = value;
    },
    get imageSmoothingEnabled() {
      return smoothing;
    },
    set globalAlpha(value: number) {
      alpha = value;
      alphas.push(value);
    },
    get globalAlpha() {
      return alpha;
    },
    setTransform: (...matrix: number[]) => transforms.push(matrix),
    fillRect: () => {
      fills += 1;
    },
    clearRect: () => undefined,
    drawImage: () => undefined,
    createPattern: () => ({}),
  };
  return {
    context: context as unknown as CanvasRenderingContext2D,
    transforms,
    smoothing: () => smoothing,
    fills: () => fills,
    alphas: () => alphas,
  };
}

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return {
    width,
    height,
    getContext: () => ({ fillStyle: "", fillRect: () => undefined }),
  } as unknown as HTMLCanvasElement;
}
