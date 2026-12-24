import { keyworkProfile, steadProfile } from "@keywork-app/product";
import { describe, expect, it } from "vitest";
import { runsToItsEnd } from "./engine-forward.ts";
import {
  type ConsentCard,
  consumerInstallationId,
  type FailureCard,
  type NodeConsentSeams,
  nodeConsumerArgs,
  nodeStatusArgs,
  offerNodeAtFirstRun,
  type SidecarRun,
} from "./node-consent.ts";
import { expectedContract } from "./serve-process.ts";

const older = {
  kind: "needed",
  from: { version: "0.16.1", contract: "1.42" },
  to: { version: "0.22.0", contract: "1.47" },
  open: [] as string[],
  working: [] as string[],
  serves: 2,
};
const inTheWay = refusal("consumer-conflict", "The shared engine is still required by keywork.");

describe("an older engine in the way", () => {
  it("is brought forward after one yes, and the app is set up then", async () => {
    const world = opening({ outlook: older, answer: { kind: "brought-forward", left: [] } });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
    const installation = consumerInstallationId(world.seams);
    const upgrade = [
      ...["--product", "stead", "--installation", installation],
      ...["--contract", expectedContract, "--json"],
    ];
    expect(world.runs).toEqual([
      [...nodeStatusArgs],
      [...nodeConsumerArgs("install", steadProfile, installation)],
      ["node", "upgrade", "--check", ...upgrade],
      ["node", "upgrade", ...upgrade],
    ]);
    expect(world.asked.slice(1)).toEqual([
      {
        title: "Stead: engine update",
        message: "Update the engine on keeper-pc?",
        detail: [
          "This Stead needs engine 0.22.0. Engine 0.16.1 is on this computer now.",
          "Nothing is being worked on right now.",
          "Everything saved is copied first. If the new engine does not come up, the old one goes back to work with everything as it was.",
        ].join("\n\n"),
        install: "Update",
        decline: "Not now",
      },
    ]);
    expect(world.told).toEqual([]);
    expect(world.saved()).toBe(true);
  });

  it("names the folders whose work would stop", async () => {
    const working = ["C:\\work\\garden", "C:\\work\\booking-api"];
    const world = opening({ outlook: { ...older, working }, says: [true, false] });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "kept-older" });
    expect(world.asked[1]?.detail).toContain(
      "Work is under way in garden and booking-api. It stops there, and you can ask for it again afterwards.",
    );
  });

  it("stays when he says not now, and nothing is recorded as set up", async () => {
    const world = opening({ outlook: older, says: [true, false] });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "kept-older" });
    expect(world.runs).toHaveLength(3);
    expect(world.told).toEqual([]);
    expect(world.saved()).toBe(false);
  });

  it("asks for another app's window to be closed before it offers anything", async () => {
    const world = opening({ outlook: { ...older, open: ["keywork"] } });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "kept-older" });
    expect(world.asked).toHaveLength(1);
    expect(world.told).toMatchObject([{ message: "Close Keywork first." }]);
    expect(world.runs).toHaveLength(3);
  });

  it("says that the old engine is back when the new one did not take over", async () => {
    const line =
      "The newer engine did not take over, so 0.16.1 runs again with everything as it was.";
    const world = opening({ outlook: older, answer: refusal("went-back", line) });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({
      kind: "failed",
      code: 3,
      detail: line,
    });
    expect(world.told).toEqual([
      {
        title: "Stead: engine update",
        message: "The engine on keeper-pc was not updated.",
        detail: line,
      },
    ]);
    expect(world.saved()).toBe(false);
  });

  it("says which app needs an update of its own afterwards", async () => {
    const left = [{ product: "keywork", version: "0.16.1" }];
    const world = opening({ outlook: older, answer: { kind: "brought-forward", left } });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
    expect(world.told).toMatchObject([{ message: "Keywork needs an update too." }]);
  });

  it("keeps the words of the refusal when the engine has no such step or is the newer one", async () => {
    for (const outlook of [refusal("usage", "unknown command"), { kind: "not-needed" }]) {
      const world = opening({ outlook });
      expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({ kind: "failed", code: 3 });
      expect(world.asked).toHaveLength(1);
      expect(world.told).toMatchObject([
        { detail: expect.stringContaining("still required by keywork") },
      ]);
    }
  });

  it("is looked for only when the refusal is about it", async () => {
    const world = opening({ outlook: older, install: refusal("runtime-unavailable", "Broken.") });
    expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({ kind: "failed" });
    expect(world.runs).toHaveLength(2);
  });

  it("is never cut short once it began, while everything else is", () => {
    const args = ["node", "upgrade", "--product", "stead"];
    expect(runsToItsEnd(args)).toBe(true);
    expect(runsToItsEnd([...args, "--check"])).toBe(false);
    expect(runsToItsEnd(nodeConsumerArgs("install", keyworkProfile, "id"))).toBe(false);
  });
});

interface Opening {
  readonly outlook: object;
  readonly answer?: object;
  readonly install?: SidecarRun;
  readonly says?: readonly boolean[];
}

function opening({ outlook, answer = {}, install = inTheWay, says = [] }: Opening) {
  const files = new Map<string, string>();
  const world = {
    asked: [] as ConsentCard[],
    told: [] as FailureCard[],
    runs: [] as (readonly string[])[],
    saved: () => [...files.keys()].some((path) => path.endsWith("node-installed.json")),
  };
  const answers = [...says];
  const seams: NodeConsentSeams = {
    profile: steadProfile,
    platform: "win32",
    machine: "keeper-pc",
    account: "keeper",
    userData: "C:/Users/keeper/AppData/Roaming/stead",
    sidecar: "C:/Programs/stead/resources/sidecar/keywork.exe",
    folder: undefined,
    exists: async () => true,
    modifiedAt: async () => undefined,
    readText: async (path) => files.get(path),
    writeText: async (path, text) => void files.set(path, text),
    ask: async (card) => {
      world.asked.push(card);
      return answers.shift() ?? true;
    },
    tell: async (card) => void world.told.push(card),
    run: async (_binary, args) => {
      world.runs.push(args);
      if (args[1] === "status") return ran({ runtimeCompatibility: 1, ...standing });
      if (args[1] === "consumer") return install;
      return ran(args.includes("--check") ? outlook : answer);
    },
    now: () => new Date("2026-12-22T12:00:00Z"),
  };
  return { ...world, seams };
}

const standing = { registration: null, liveness: "running", node: null };

function ran(answer: object): SidecarRun {
  return "output" in answer ? (answer as SidecarRun) : { code: 0, output: JSON.stringify(answer) };
}

function refusal(code: string, message: string): SidecarRun {
  return { code: 3, output: JSON.stringify({ kind: "refused", code, message }) };
}
