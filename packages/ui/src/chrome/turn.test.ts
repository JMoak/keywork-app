import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { faceAt, rippleStep, turnLook, turnOver, turnShows } from "./turn.ts";

interface Played {
  readonly frames: Keyframe[];
  readonly timing: KeyframeAnimationOptions;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function faceOnScreen(left = 0): { face: HTMLElement; played: Played[] } {
  const face = document.createElement("section");
  const played: Played[] = [];
  face.getBoundingClientRect = () => new DOMRect(left, 0, 600, 400);
  face.animate = ((frames: Keyframe[], timing: KeyframeAnimationOptions) => {
    const cancel = vi.fn();
    played.push({ frames, timing, cancel });
    return { cancel } as unknown as Animation;
  }) as HTMLElement["animate"];
  document.body.append(face);
  return { face, played };
}

const half = turnLook.ms / 2;

describe("a face turning over", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("changes edge on at the middle and comes round where it stood", async () => {
    const { face, played } = faceOnScreen();
    const swapped = vi.fn();
    const turn = turnOver({ face, swap: swapped });
    await Promise.resolve();
    expect(played[0]?.frames.at(0)?.transform).toBe(faceAt(0, 600));
    expect(played[0]?.frames.at(-1)?.transform).toBe(faceAt(90, 600));
    expect(played[0]?.timing).toMatchObject({ duration: half, fill: "both" });
    vi.advanceTimersByTime(half - 1);
    expect(swapped).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(swapped).toHaveBeenCalledTimes(1);
    expect(played[1]?.frames.at(0)?.transform).toBe(faceAt(-90, 600));
    expect(played[1]?.frames.at(-1)?.transform).toBe(faceAt(0, 600));
    vi.advanceTimersByTime(half);
    await turn.done;
    expect(played.every(({ cancel }) => cancel.mock.calls.length === 1)).toBe(true);
    expect(swapped).toHaveBeenCalledTimes(1);
  });

  it("stays inside its bounds: the near edge on the page, the far edge behind it", () => {
    expect(faceAt(0, 600)).toBe("perspective(1800px) translateZ(0px) rotateY(0deg)");
    expect(faceAt(90, 600)).toBe("perspective(1800px) translateZ(-300px) rotateY(90deg)");
    expect(faceAt(-90, 200)).toBe("perspective(1200px) translateZ(-100px) rotateY(-90deg)");
  });

  it("carries the ground's colour over while the face turns", async () => {
    const { face, played } = faceOnScreen();
    const ground = document.createElement("div");
    const carried: Keyframe[][] = [];
    ground.style.backgroundColor = "rgb(26, 27, 38)";
    ground.animate = ((frames: Keyframe[]) => {
      carried.push(frames);
      return { cancel: vi.fn() } as unknown as Animation;
    }) as HTMLElement["animate"];
    document.body.append(ground);
    turnOver({ face, ground: { element: ground, to: "#e6e7ed" }, swap: () => undefined });
    await Promise.resolve();
    expect(played).toHaveLength(1);
    expect(carried).toEqual([
      [{ backgroundColor: "rgb(26, 27, 38)" }, { backgroundColor: "#e6e7ed" }],
    ]);
  });

  it("turns several in one act as a short ripple across the screen", async () => {
    const order: string[] = [];
    const faces = { right: faceOnScreen(1200), left: faceOnScreen(0), middle: faceOnScreen(600) };
    for (const [name, { face }] of Object.entries(faces))
      turnOver({ face, swap: () => order.push(name) });
    await Promise.resolve();
    expect(rippleStep(3)).toBe(turnLook.rippleMs);
    vi.advanceTimersByTime(half);
    expect(order).toEqual(["left"]);
    vi.advanceTimersByTime(turnLook.rippleMs * 2);
    expect(order).toEqual(["left", "middle", "right"]);
    expect(rippleStep(9) * 8).toBe(turnLook.rippleAtMostMs);
    expect(rippleStep(1)).toBe(0);
  });

  it("finishes at once when another change comes, with the first change made", async () => {
    const { face } = faceOnScreen();
    const changes: string[] = [];
    const first = turnOver({ face, swap: () => changes.push("first") });
    await Promise.resolve();
    turnOver({ face, swap: () => changes.push("second") });
    await first.done;
    expect(changes).toEqual(["first"]);
    await Promise.resolve();
    vi.advanceTimersByTime(turnLook.ms);
    expect(changes).toEqual(["first", "second"]);
  });

  it("is not played for a face out of sight", () => {
    const { face } = faceOnScreen();
    expect(turnShows(face)).toBe(true);
    face.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    expect(turnShows(face)).toBe(false);
    face.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    face.remove();
    expect(turnShows(face)).toBe(false);
  });
});
