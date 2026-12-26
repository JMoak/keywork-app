import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keyworkProfile, steadProfile } from "@keywork-app/product";
import { describe, expect, it } from "vitest";
import {
  answerNodeRefusal,
  type ConsentCard,
  consumerInstallationId,
  type FailureCard,
  type NodeConsentSeams,
  nodeAnswerFiles,
  nodeConsentCard,
  nodeConsumerArgs,
  nodeStatusArgs,
  offerNodeAtFirstRun,
  restartAnOlderNode,
  runtimeConsumerFile,
  type SidecarRun,
  sidecarNodeServing,
} from "./node-consent.ts";
import { bundledEngineVersion, type ContractMismatch, expectedContract } from "./serve-process.ts";

const userData = "C:/Users/keeper/AppData/Roaming/stead";
const sidecar = "C:/Programs/stead/resources/sidecar/keywork.exe";
const ticket = { url: "http://127.0.0.1:53111", token: "node-token" };

describe("product consent and durable runtime registration", () => {
  it("reconsiders a declined answer only when the keeper explicitly retries setup", async () => {
    const world = fakeWorld(false);
    await offerNodeAtFirstRun(world.seams);
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({
      kind: "answered",
      answer: "declined",
    });
    expect(world.asked).toHaveLength(1);
    world.seams.ask = async (card) => {
      world.asked.push(card);
      return true;
    };
    expect(await offerNodeAtFirstRun(world.seams, { reconsiderDecline: true })).toEqual({
      kind: "installed",
    });
    expect(world.asked).toHaveLength(2);
    expect(world.runs).toHaveLength(2);
  });
  it("records a declined answer without running an engine command", async () => {
    const world = fakeWorld(false);
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "declined" });
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({
      kind: "answered",
      answer: "declined",
    });
    expect(world.asked).toHaveLength(1);
    expect(world.runs).toEqual([]);
    expect(world.record("declined")).toMatchObject({ schema: 1, answer: "declined" });
    expect(world.files.has(join(userData, runtimeConsumerFile))).toBe(false);
  });

  it("registers the stable product consumer after consent without adding a project", async () => {
    const world = fakeWorld(true);
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
    const id = consumerInstallationId(world.seams);
    expect(world.runs).toEqual([
      { args: nodeStatusArgs, cwd: undefined },
      { args: nodeConsumerArgs("install", keyworkProfile, id), cwd: undefined },
    ]);
    expect(world.files.get(join(userData, runtimeConsumerFile))).toBe(`${id}\n`);
    expect(world.record("installed")).toMatchObject({ answer: "installed" });
  });

  it("reconciles an existing consent record through the consumer registry without asking again", async () => {
    const world = fakeWorld(true);
    await offerNodeAtFirstRun(world.seams);
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({
      kind: "answered",
      answer: "installed",
    });
    expect(world.asked).toHaveLength(1);
    expect(world.runs).toHaveLength(4);
    expect(world.runs[1]?.args).toEqual(world.runs[3]?.args);
  });

  it("keeps product installation identities distinct and stable", () => {
    const world = fakeWorld(true);
    const first = consumerInstallationId(world.seams);
    expect(consumerInstallationId(world.seams)).toBe(first);
    expect(consumerInstallationId({ ...world.seams, profile: steadProfile })).not.toBe(first);
    expect(consumerInstallationId({ ...world.seams, userData: userData.toUpperCase() })).toBe(
      first,
    );
  });

  it("does not create ownership records after a refused registration", async () => {
    const world = fakeWorld(true);
    world.result = {
      code: 3,
      output: JSON.stringify({
        kind: "refused",
        code: "consumer-conflict",
        message: "Update the other product before replacing the shared engine.",
        recovery: "update-products",
      }),
    };
    expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({
      kind: "failed",
      code: 3,
    });
    expect(world.files.size).toBe(0);
    expect(world.told[0]?.detail).toContain(
      "Update the other product before replacing the shared engine.",
    );
  });

  it("works before a project folder exists and never uses a profile directory as project cwd", async () => {
    const world = fakeWorld(true);
    world.seams.folder = undefined;
    await offerNodeAtFirstRun(world.seams);
    expect(world.runs[1]?.cwd).toBeUndefined();
    expect(world.runs[1]?.args).not.toContain("workspace");
    expect(world.runs[1]?.args).not.toContain(userData);
  });
});

describe("shared runtime compatibility", () => {
  it("requests its exact contract while the engine chooses another compatible release", async () => {
    const world = fakeWorld(true);
    world.status = statusReport("9.9.9");
    world.result = {
      code: 0,
      output: JSON.stringify({
        kind: "attached",
        runtime: { version: "9.9.9", contract: expectedContract },
      }),
    };
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
    expect(world.runs[1]?.args).toContain("--contract");
    expect(world.runs[1]?.args).toContain(expectedContract);
    expect(world.runs[1]?.args).not.toContain("--version");
    expect(world.runs).toHaveLength(2);
  });

  it("keeps using the selected engine when its safe upgrade is deferred", async () => {
    const world = fakeWorld(true);
    world.result = {
      code: 0,
      output: JSON.stringify({
        kind: "attached",
        runtime: { version: "0.3.0", contract: expectedContract },
        deferred: { version: bundledEngineVersion, reason: "runtime-running" },
      }),
    };
    expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
    expect(world.told).toEqual([]);
    // The engine is asked whether the newer one can take over, which changes nothing. This one
    // does not say that it can, so nothing more is asked or done.
    expect(world.runs.map(({ args }) => args.slice(0, 3))).toEqual([
      nodeStatusArgs.slice(0, 3),
      ["node", "consumer", "install"],
      ["node", "upgrade", "--check"],
    ]);
    expect(world.asked).toHaveLength(1);
    expect(world.runs.every(({ args }) => !args.includes("restart"))).toBe(true);
  });

  describe("a newer engine on the same contract that waits", () => {
    const waiting = {
      kind: "attached",
      runtime: { version: "0.3.0", contract: expectedContract },
      deferred: { version: bundledEngineVersion, reason: "runtime-running" },
    };
    const ready = {
      kind: "needed",
      from: { version: "0.3.0", contract: expectedContract },
      to: { version: bundledEngineVersion, contract: expectedContract },
      open: [] as string[],
      working: [] as string[],
      serves: 1,
    };

    /** An engine that answers the check and the update as given; `update` is what he says to it. */
    function waitingWorld(check: object, upgrade: SidecarRun, update: boolean) {
      const world = fakeWorld(true);
      world.result = { code: 0, output: JSON.stringify(waiting) };
      const run = world.seams.run;
      world.seams.run = async (binary, args, cwd) => {
        if (args[1] !== "upgrade") return run(binary, args, cwd);
        world.runs.push({ args, cwd });
        return args.includes("--check") ? { code: 0, output: JSON.stringify(check) } : upgrade;
      };
      world.seams.ask = async (card) => {
        world.asked.push(card);
        return card.optional ? update : true;
      };
      const updates = () =>
        world.runs.filter(({ args }) => args[1] === "upgrade" && !args.includes("--check"));
      return { world, updates };
    }
    const brought = { code: 0, output: JSON.stringify({ kind: "brought-forward", left: [] }) };

    it("is offered on a card he may pass by, and takes over when he agrees", async () => {
      const { world, updates } = waitingWorld(ready, brought, true);
      expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed" });
      const card = world.asked[1];
      expect(card?.optional).toBe(true);
      expect(card?.message).toBe("Update the engine on keeper-pc?");
      expect(card?.detail).toContain(`Engine ${bundledEngineVersion} came with this`);
      expect(card?.detail).toContain("Engine 0.3.0 is running now");
      expect(updates()).toHaveLength(1);
      expect(world.told).toEqual([]);
    });

    it("stays where it is when he puts it off, and the app opens on the engine that runs", async () => {
      const { world, updates } = waitingWorld(ready, brought, false);
      expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed", waits: true });
      expect(world.asked).toHaveLength(2);
      expect(updates()).toEqual([]);
      expect(world.told).toEqual([]);
      expect(world.record("installed")).toBeDefined();
    });

    it("is not offered while another window holds the engine", async () => {
      const { world, updates } = waitingWorld({ ...ready, open: ["keywork"] }, brought, true);
      expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed", waits: true });
      expect(world.asked).toHaveLength(1);
      expect(updates()).toEqual([]);
      expect(world.told).toEqual([]);
    });

    it("says so when the update went back, and the app opens on the older engine", async () => {
      const wentBack = {
        code: 3,
        output: JSON.stringify({ kind: "refused", code: "went-back", message: "It went back." }),
      };
      const { world, updates } = waitingWorld(ready, wentBack, true);
      expect(await offerNodeAtFirstRun(world.seams)).toEqual({ kind: "installed", waits: true });
      expect(updates()).toHaveLength(1);
      expect(world.told).toHaveLength(1);
      expect(world.told[0]?.message).toBe("The engine on keeper-pc was not updated.");
      expect(world.told[0]?.goesOn).toBe(true);
    });

    it("is said to wait at a later start too, when he had agreed to background work before", async () => {
      const { world } = waitingWorld(ready, brought, false);
      await offerNodeAtFirstRun(world.seams);
      expect(await offerNodeAtFirstRun(world.seams)).toEqual({
        kind: "answered",
        answer: "installed",
        waits: true,
      });
      expect(world.asked.filter((card) => card.optional)).toHaveLength(2);
    });

    it("names the work that an update would stop", async () => {
      const busy = { ...ready, working: ["C:/work/garden"] };
      const { world } = waitingWorld(busy, brought, false);
      await offerNodeAtFirstRun(world.seams);
      expect(world.asked[1]?.detail).toContain("Work is under way in garden");
    });
  });

  it("requires a compatible bootstrap even when legacy status reports a matching or empty runtime", async () => {
    const report = JSON.parse(statusReport()) as { node: unknown };
    for (const node of [report.node, null]) {
      const world = fakeWorld(true);
      world.status = JSON.stringify({
        registration: { installed: node !== null },
        liveness: node === null ? "absent" : "running",
        node,
      });
      expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({ kind: "failed" });
      expect(world.runs.map(({ args }) => args)).toEqual([nodeStatusArgs]);
      expect(world.files.size).toBe(0);
      expect(world.told[0]?.detail).toContain("Install an updated app release");
    }
  });

  it.each([
    { version: "9.9.9", contract: expectedContract },
    { version: bundledEngineVersion, contract: "1.28" },
    {},
  ])(
    "refuses a legacy bootstrap before it can replace a different or unknown engine: %j",
    async (identity) => {
      const world = fakeWorld(true);
      world.status = JSON.stringify({
        registration: { installed: true },
        liveness: "running",
        node: { startedAt: "2026-11-06T12:00:00Z", workspaces: [], ...identity },
      });
      expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({ kind: "failed" });
      expect(world.runs.map(({ args }) => args)).toEqual([nodeStatusArgs]);
      expect(world.files.size).toBe(0);
      expect(world.told[0]?.detail).toContain("Install an updated app release");
    },
  );

  it("never retries a rejected compatibility flag without its requirement", async () => {
    const world = fakeWorld(true);
    world.result = { code: 2, output: "Unknown option '--contract'" };
    expect(await offerNodeAtFirstRun(world.seams)).toMatchObject({ kind: "failed", code: 2 });
    expect(world.runs).toHaveLength(2);
    expect(world.runs[1]?.args).toContain("--contract");
    expect(world.files.size).toBe(0);
  });

  it("uses one capability probe for client attachment and subsequent lease renewals", async () => {
    const world = fakeWorld(true);
    world.status = statusReport("9.9.9");
    const serving = sidecarNodeServing({
      ...world.seams,
      consolePid: 123,
      clientId: () => "client-one",
    });
    expect(await serving.serves()).toBe(true);
    await serving.add("/work");
    await serving.renew?.("/work");
    expect(world.runs.filter(({ args }) => args === nodeStatusArgs)).toHaveLength(1);
    expect(world.runs[1]?.args).toEqual(world.runs[2]?.args);
    expect(world.runs[1]?.args).toContain("--contract");
    expect(world.runs[1]?.args).toContain(expectedContract);
  });

  it("refuses attachment through an old bootstrap without acquiring a lease", async () => {
    const world = fakeWorld(true);
    const report = JSON.parse(statusReport("9.9.9")) as { runtimeCompatibility?: number };
    delete report.runtimeCompatibility;
    world.status = JSON.stringify(report);
    const serving = sidecarNodeServing({ ...world.seams, consolePid: 123 });
    expect(await serving.serves()).toBe(true);
    expect((await serving.add("/work")).code).toBe(3);
    await serving.remove("/work");
    expect(world.runs.map(({ args }) => args)).toEqual([nodeStatusArgs]);
  });

  it("never restarts a running engine merely because a sidecar is newer", async () => {
    const world = fakeWorld(true);
    expect(await restartAnOlderNode(world.seams)).toEqual({ kind: "current" });
    expect(world.runs.map((run) => run.args)).toEqual([nodeStatusArgs]);
  });

  it("reports incompatible engine versions without interrupting another client", async () => {
    const world = fakeWorld(true);
    world.status = statusReport("0.1.0", "1.0");
    expect(await restartAnOlderNode(world.seams)).toMatchObject({ kind: "failed" });
    expect(world.runs.map((run) => run.args)).toEqual([nodeStatusArgs]);
    expect(world.asked).toEqual([]);
  });

  it("treats a legacy status without a contract as unknown", async () => {
    const world = fakeWorld(true);
    const status = JSON.parse(world.status) as { node: { contract?: string } };
    delete status.node.contract;
    world.status = JSON.stringify(status);
    expect(await restartAnOlderNode(world.seams)).toEqual({ kind: "unknown" });
    expect(world.runs.map((run) => run.args)).toEqual([nodeStatusArgs]);
  });

  it("annotates shared tickets without offering a disruptive restart", async () => {
    const world = fakeWorld(true);
    const failure: ContractMismatch = {
      kind: "contract-mismatch",
      expected: expectedContract,
      actual: "old",
      ticket,
      source: { origin: "ticket", from: ticket.url },
    };
    expect(await answerNodeRefusal(world.seams, failure)).toMatchObject({
      kind: "contract-mismatch",
      source: { node: "shared-runtime" },
    });
    expect(world.runs.map((run) => run.args)).toEqual([nodeStatusArgs]);
    expect(world.asked).toEqual([]);
  });
});

describe("runtime presentation", () => {
  it("explains shared background work and private home without requiring terminal commands", () => {
    const card = nodeConsentCard({
      platform: "win32",
      machine: "keeper-pc",
      account: "keeper",
      profile: steadProfile,
    });
    expect(card.detail).toContain("private home before you choose a project");
    expect(card.detail).toContain("Uninstalling one app preserves the other");
    expect(card.detail).not.toContain("keywork node");
  });
});

describe("product uninstall ownership", () => {
  it("unregisters a durable consumer instead of stopping the node from a consent marker", () => {
    const script = readFileSync(join(import.meta.dirname, "../../resources/installer.nsh"), "utf8");
    expect(script).toContain(runtimeConsumerFile);
    expect(script).toContain("node consumer remove");
    expect(script).not.toContain("node uninstall");
  });
});

function fakeWorld(consent: boolean) {
  const files = new Map<string, string>();
  const asked: ConsentCard[] = [];
  const told: FailureCard[] = [];
  const runs: { args: readonly string[]; cwd: string | undefined }[] = [];
  const world = {
    files,
    asked,
    told,
    runs,
    result: { code: 0, output: '{"kind":"installed"}' } as SidecarRun,
    status: statusReport(),
    seams: undefined as unknown as NodeConsentSeams,
    record: (answer: "installed" | "declined"): unknown => {
      const text = files.get(join(userData, nodeAnswerFiles[answer]));
      return text === undefined ? undefined : JSON.parse(text);
    },
  };
  world.seams = {
    platform: "win32",
    machine: "keeper-pc",
    account: "keeper",
    userData,
    sidecar,
    folder: "C:/src/project",
    exists: async () => true,
    modifiedAt: async () => Date.now(),
    readText: async (path) => files.get(path),
    writeText: async (path, text) => {
      files.set(path, text);
    },
    ask: async (card) => {
      asked.push(card);
      return consent;
    },
    tell: async (card) => {
      told.push(card);
    },
    run: async (_binary, args, cwd) => {
      runs.push({ args, cwd });
      return args.join(" ") === nodeStatusArgs.join(" ")
        ? { code: 0, output: world.status }
        : world.result;
    },
    now: () => new Date("2026-11-07T12:00:00Z"),
  };
  return world;
}

function statusReport(version = bundledEngineVersion, contract = expectedContract): string {
  return JSON.stringify({
    runtimeCompatibility: 1,
    registration: { installed: true, program: "C:/Users/keeper/.keywork/runtime/engine.exe" },
    liveness: "running",
    node: {
      startedAt: "2026-11-06T12:00:00Z",
      version,
      contract,
      workspaces: [{ url: ticket.url }],
    },
  });
}
