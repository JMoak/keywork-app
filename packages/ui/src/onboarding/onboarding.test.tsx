import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostPort } from "../host/port.ts";
import type { ShellSeams } from "../panes/registry.ts";
import { reducedMotionQuery } from "../panes/stead/painter.ts";
import { inertFeed, inertTrust } from "../shell/trust-testing.ts";
import { createOnboardingController } from "./controller.ts";
import { nextCoat, nextLook } from "./copy.ts";
import { at, creatureMade, creatureOpened, localModels, noWorkshops } from "./fixtures.ts";
import { OnboardingOnTheStead } from "./index.tsx";
import { proposeNames } from "./names.ts";
import { freeCoat, type OnboardingSeams, proposedTemperament, seedForCoat } from "./onboarding.ts";
import type { CreatureRequest, OnboardingClient } from "./requests.ts";
import { offeredSkins } from "./skins.ts";
import type { ServerReading } from "./workshop.ts";

const workspace = "C:/src/stead";
const proposedName = proposeNames(workspace)[0] ?? "";
const lastOffered = offeredSkins().at(-1) ?? "";
const hatchFrames = ["crack", "split", "glow", "open"];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the hatching stage", () => {
  it("on a fresh stage, hatching and then enter makes exactly one creature with the proposed name, the hatched look, the coat, and the proposed workshop and model policy", async () => {
    const stage = await staged();
    press(stage.root, "Enter");
    await settle();
    const name = nameFieldOf(stage.root);
    expect(name.value).toBe(proposedName);
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, proposedName.length]);
    press(name, "Enter");
    await settle();
    expect(stage.created).toEqual([
      {
        name: proposedName,
        skin: lastOffered,
        temperament: proposedTemperament(workspace, 0, lastOffered),
        substrate: "host",
      },
    ]);
    expect(stage.patched).toEqual([[proposedName.toLowerCase(), seedForCoat(freeCoat([]))]]);
  });

  it("enter pressed before the proposals are ready makes nothing until they are, and exactly one creature after", async () => {
    const models = deferred<ServerReading>();
    const stage = await staged({ models: models.promise });
    press(stage.root, "Enter");
    press(stage.root, "Enter");
    await settle();
    expect(frameOf(stage.root)).toBe("glow");
    expect(stage.created).toEqual([]);
    models.resolve(localModels);
    await settle();
    expect(showsOf(stage.root)).toBe("creature");
    expect(stage.created).toEqual([]);
    press(nameFieldOf(stage.root), "Enter");
    press(nameFieldOf(stage.root), "Enter");
    await settle();
    expect(stage.created).toHaveLength(1);
  });

  it("with reduced motion goes from the egg to the creature without the crack frames", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === reducedMotionQuery,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const stage = await staged({ after: undefined });
    const frames = framesSeenOn(stage.root);
    expect(showsOf(stage.root)).toBe("egg");
    press(stage.root, "Enter");
    await settle();
    expect(showsOf(stage.root)).toBe("creature");
    expect(nameFieldOf(stage.root).value).toBe(proposedName);
    expect(frames().filter((frame) => hatchFrames.includes(frame))).toEqual([]);
  });

  it("by pointer alone, hatching, changing who and the colour, and keeping asks for the same creature the keys would", async () => {
    const byKeys = await staged();
    press(byKeys.root, "Enter");
    await settle();
    for (const key of ["ArrowRight", "ArrowUp", "Enter"]) press(nameFieldOf(byKeys.root), key);
    await settle();
    cleanup();

    const byPointer = await staged();
    fireEvent.click(byPointer.root.querySelector(".kw-hatch-egg") as Element);
    await settle();
    for (const control of [nextLook, nextCoat, "enter keeps"]) pressOn(byPointer.root, control);
    await settle();

    expect(byPointer.created).toEqual(byKeys.created);
    expect(byPointer.patched).toEqual(byKeys.patched);
    expect(byPointer.created).toHaveLength(1);
    expect(byPointer.created[0]?.skin).not.toBe(lastOffered);
    expect(byPointer.patched[0]?.[1]).not.toBe(seedForCoat(freeCoat([])));
  });

  it("hatches it bare and says why when the node offers sealing and the engine then refuses it", async () => {
    const stage = await staged({
      substrates: {
        status: 200,
        body: {
          substrates: [
            { kind: "sbx", supported: true, version: "0.45.1", reason: null, limitations: [] },
            { kind: "host", supported: true, version: null, reason: null, limitations: [] },
          ],
          preferred: "sbx",
        },
      },
      sealingRefused:
        "the sbx CLI is not installed on this node; on Windows enable the Windows Hypervisor Platform first, then install sbx 0.45.1",
    });
    press(stage.root, "Enter");
    await settle();
    press(nameFieldOf(stage.root), "Enter");
    await settle();
    expect(stage.created.map((request) => request.substrate)).toEqual(["sbx", "host"]);
    expect(stage.root.textContent).toContain(
      "no sandbox was set up (Docker Sandboxes is not installed on this computer; on Windows, turn on Windows Hypervisor Platform before installing it) · its commands run directly on this computer",
    );
  });

  it("says each stage of a sealed workshop's raise under the name, and stops following once it is made", async () => {
    type OnStage = Parameters<NonNullable<OnboardingSeams["raising"]>>[1];
    const followed: { creature: string; onStage: OnStage }[] = [];
    let stopped = false;
    const made = deferred<ServerReading>();
    const stage = await staged({
      substrates: {
        status: 200,
        body: {
          substrates: [
            { kind: "sbx", supported: true, version: "0.54.1", reason: null, code: null },
            { kind: "host", supported: true, version: null, reason: null, code: null },
          ],
          preferred: "sbx",
        },
      },
      sealedCreation: made.promise,
      raising: (creature, onStage) => {
        followed.push({ creature, onStage });
        return () => {
          stopped = true;
        };
      },
    });
    const raisingLine = () =>
      stage.root.querySelector('.kw-hatch-line[data-tone="raising"]')?.textContent;
    press(stage.root, "Enter");
    await settle();
    const name = nameFieldOf(stage.root).value;
    press(nameFieldOf(stage.root), "Enter");
    await settle();
    expect(followed.map((each) => each.creature)).toEqual([name.toLowerCase()]);
    const say = followed[0]?.onStage;
    say?.("qualifying");
    await settle();
    expect(raisingLine()).toBe("checking the seal, this once");
    say?.("downloading");
    await settle();
    expect(raisingLine()).toBe("downloading its workshop, this once");
    say?.("building");
    await settle();
    expect(raisingLine()).toBe("building its workshop");
    say?.("sealing");
    await settle();
    expect(raisingLine()).toBe("sealing it");
    say?.("waking");
    await settle();
    expect(raisingLine()).toBe("waking it");
    expect(stopped).toBe(false);
    made.resolve(creatureMade(name, name.toLowerCase()));
    await settle();
    await settle();
    expect(stopped).toBe(true);
    expect(raisingLine()).toBeUndefined();
    expect(stage.created.map((request) => request.substrate)).toEqual(["sbx"]);
  });
});

describe("what the hatch says a sealed workshop holds", () => {
  const sealable: ServerReading = {
    status: 200,
    body: {
      substrates: [
        { kind: "sbx", supported: true, version: "0.54.1", reason: null, code: null },
        { kind: "host", supported: true, version: null, reason: null, code: null },
      ],
      preferred: "sbx",
    },
  };
  const holding = (workspace: object): ServerReading => ({
    status: 200,
    body: { id: "wren-5ea1ed", substrate: "sbx", workspace },
  });

  it("reads the new workshop and says it works on the folder in place, or why it starts empty", async () => {
    const shared = await staged({
      substrates: sealable,
      workshopRead: holding({
        access: "shared",
        path: "C:\\work\\app",
        returns: "in place: the workspace is shared into the microVM",
        unshared: null,
      }),
    });
    press(shared.root, "Enter");
    await settle();
    press(nameFieldOf(shared.root), "Enter");
    await settle();
    await settle();
    expect(shared.workshopsRead).toEqual(["wren-5ea1ed"]);
    expect(shared.root.textContent).toContain(
      "it works in a sealed sandbox, on the files in app in place; nothing else on this computer is in its reach",
    );
    cleanup();
    const unshared = await staged({
      substrates: sealable,
      workshopRead: holding({
        access: "working-copy",
        path: "C:\\Users\\keeper\\.keywork\\home",
        returns: "through the creature's own file tools",
        unshared: { code: "share-state", words: "the engine's own words" },
      }),
    });
    press(unshared.root, "Enter");
    await settle();
    press(nameFieldOf(unshared.root), "Enter");
    await settle();
    await settle();
    expect(unshared.root.textContent).toContain(
      "it works in a sealed sandbox of its own; a project you give it is shared in",
    );
    expect(unshared.root.textContent).not.toContain("the engine's own words");
  });
});

interface Answers {
  readonly models?: Promise<ServerReading>;
  readonly substrates?: ServerReading;
  readonly sealingRefused?: string;
  readonly sealedCreation?: Promise<ServerReading>;
  readonly raising?: OnboardingSeams["raising"];
  readonly workshopRead?: ServerReading;
  readonly after?: OnboardingSeams["after"];
}

interface Staged {
  readonly root: HTMLElement;
  readonly created: CreatureRequest[];
  readonly patched: [string, number][];
  readonly workshopsRead: string[];
}

async function staged(answers: Answers = {}): Promise<Staged> {
  const created: CreatureRequest[] = [];
  const patched: [string, number][] = [];
  const workshopsRead: string[] = [];
  const client: OnboardingClient = {
    workshops: async () => noWorkshops,
    models: () => answers.models ?? Promise.resolve(localModels),
    creatures: async () => ({ status: 200, body: { creatures: [] } }),
    ...(answers.substrates !== undefined && {
      substrates: async () => answers.substrates as ServerReading,
    }),
    createCreature: async (request) => {
      created.push(request);
      if (request.substrate === "sbx" && answers.sealingRefused !== undefined) {
        return {
          status: 503,
          body: { refused: "unavailable", code: "sbx-missing", error: answers.sealingRefused },
        };
      }
      if (request.substrate === "sbx" && answers.sealedCreation !== undefined) {
        return answers.sealedCreation;
      }
      return creatureMade(request.name, request.name.toLowerCase());
    },
    patchCreature: async (slug, patch) => {
      patched.push([slug, patch.body.seed]);
      return creatureMade(slug, slug);
    },
    createWorkshop: async () => {
      throw new Error("the stage raises the workshop through POST /creatures, never apart");
    },
    readCreature: async (slug) => {
      const opened = creatureOpened("s-conv", slug);
      return answers.workshopRead === undefined
        ? opened
        : { ...opened, body: { ...(opened.body as object), workshop: "wren-5ea1ed" } };
    },
    ...(answers.workshopRead !== undefined && {
      readWorkshop: async (id: string) => {
        workshopsRead.push(id);
        return answers.workshopRead as ServerReading;
      },
    }),
  };
  const seams: Partial<OnboardingSeams> = {
    client,
    workspace,
    cloud: () => ({ kind: "unknown" }),
    seat: async () => undefined,
    inject: async () => "started",
    openThread: () => undefined,
    openConnect: () => undefined,
    now: () => Date.parse(at),
    random: () => 0.99,
    after: "after" in answers ? answers.after : atOnce,
    ...(answers.raising !== undefined && { raising: answers.raising }),
  };
  const { container } = render(() => (
    <OnboardingOnTheStead automatic shell={emptyStead()} storage={memoryStorage()} seams={seams} />
  ));
  await settle();
  const root = container.querySelector<HTMLElement>(".kw-hatch");
  if (root === null) throw new Error("the stage did not open on an empty stead");
  return { root, created, patched, workshopsRead };
}

function atOnce(_ms: number, run: () => void): () => void {
  run();
  return () => undefined;
}

function emptyStead(): ShellSeams {
  return {
    onboarding: createOnboardingController(),
    trust: inertTrust(),
    feed: inertFeed(),
    store: {
      state: { summaries: [] },
      surfaces: { state: { bots: [], loaded: { bots: true } }, refetch: async () => undefined },
    },
    workspace,
    host: {} as HostPort,
    client: { creatures: async () => [] },
    sessions: { openSession: () => undefined },
    openPane: () => undefined,
  } as unknown as ShellSeams;
}

function memoryStorage(): NonNullable<OnboardingSeams["storage"]> {
  const held = new Map<string, string>();
  return {
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
  };
}

function deferred<Value>(): { promise: Promise<Value>; resolve(value: Value): void } {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function press(target: Element, key: string): void {
  fireEvent.keyDown(target, { key });
}

function pressOn(root: HTMLElement, named: string): void {
  const control = [...root.querySelectorAll("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === named,
  );
  if (control === undefined) throw new Error(`nothing to press on the stage: ${named}`);
  fireEvent.click(control);
}

function nameFieldOf(root: HTMLElement): HTMLInputElement {
  const field = root.querySelector<HTMLInputElement>(".kw-hatch-name-field");
  if (field === null) throw new Error("no name field on the stage");
  return field;
}

function canvasOf(root: HTMLElement): HTMLCanvasElement {
  const canvas = root.querySelector("canvas");
  if (canvas === null) throw new Error("no picture on the stage");
  return canvas;
}

function showsOf(root: HTMLElement): string | undefined {
  return canvasOf(root).dataset.shows;
}

function frameOf(root: HTMLElement): string | undefined {
  return canvasOf(root).dataset.frame;
}

function framesSeenOn(root: HTMLElement): () => string[] {
  const canvas = canvasOf(root);
  const before: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) before.push(record.oldValue ?? "");
  });
  observer.observe(canvas, {
    attributes: true,
    attributeFilter: ["data-frame"],
    attributeOldValue: true,
  });
  return () => [...before, canvas.dataset.frame ?? ""];
}
