import { expect, test } from "bun:test";
import { join } from "node:path";
import type { ServerTicket } from "@keywork-app/client";
import { freePort, spawnChild } from "../src/main/child.ts";
import { answerPath } from "../src/main/node-consent.ts";
import { type FileSeams, recentStore } from "../src/main/recents.ts";
import {
  bundledEngineVersion,
  type ChildHandle,
  expectedContract,
  type ServeFailure,
  superviseServer,
} from "../src/main/serve-process.ts";
import { chooseEngine, type WorkspaceSeams } from "../src/main/workspace.ts";
import { engineBesideReader } from "../src/shared/sidecar.ts";
import {
  frontDoor,
  openFailureLines,
  prepareEngine,
  type ReaderPlace,
  readerEngines,
  readerUserData,
} from "./front-door.ts";
import type { Gates } from "./gates.ts";
import { NotOpened } from "./source.ts";

const place: ReaderPlace = {
  directory: join("/opt", "stead"),
  environment: { KEYWORK_BIN: join("/elsewhere", "keywork") },
  platform: "win32",
  home: join("/home", "keeper"),
};
const shipped = engineBesideReader(place.directory, place.platform);
const garden = join("/work", "garden");
const ticketFile = join("/home", "keeper", ".keywork", "workspaces", "abc", "server.json");
const running: ServerTicket = { url: "http://127.0.0.1:4800", token: "running" };

test("with no server running the reader starts the engine it ships, says so with the folder's name and stops only that engine when it ends", async () => {
  const world = fakeWorld();
  const lines: string[] = [];
  const door = frontDoor((line) => lines.push(line), world.seams);
  const ticket = await door.open(garden);
  expect(lines).toEqual(["status\tstarting stead in garden"]);
  expect(world.spawned).toEqual([
    { command: shipped, args: ["serve", "--port", "4771"], cwd: garden },
  ]);
  expect(ticket).toEqual({ url: "http://127.0.0.1:4771", token: "fresh" });
  expect((await world.seams.recents.list()).map((entry) => entry.path)).toEqual([garden]);
  await door.close();
  expect(world.spawned.slice(1)).toEqual([
    { command: "taskkill", args: ["/pid", "100", "/T", "/F"], cwd: "." },
  ]);
});

test("a server already running for the folder is attached and left running when the reader ends", async () => {
  const world = fakeWorld(running);
  const lines: string[] = [];
  const door = frontDoor((line) => lines.push(line), world.seams);
  expect(await door.open(garden)).toEqual(running);
  await door.close();
  expect(world.spawned).toEqual([]);
  expect(lines).toEqual([]);
  expect(world.files.has(ticketFile)).toBe(true);
});

test("a refused start reaches the reader in the words the Electron shell uses", async () => {
  const world = fakeWorld(undefined, "1.40");
  const door = frontDoor(() => undefined, world.seams);
  const refusal = await door.open(garden).catch((error: unknown) => error);
  expect(refusal).toBeInstanceOf(NotOpened);
  expect((refusal as NotOpened).lines).toEqual([
    "garden did not open",
    `the engine this console ships (${shipped}) speaks contract 1.40; stead was built for contract ${expectedContract}`,
    "reinstall stead; its console and engine were built apart, then open it again",
  ]);
  expect(world.spawned[0]?.command).toBe(shipped);
  expect(world.spawned.slice(1).every((run) => run.command === "taskkill")).toBe(true);
});

test("an engine that is not there is told as one that could not be started", async () => {
  const world = fakeWorld();
  const missing = join(place.directory, "missing", "keywork.exe");
  const door = frontDoor(() => undefined, {
    ...world.seams,
    supervise: (spec) =>
      superviseServer(spec, {
        spawn: spawnChild,
        delay: async () => undefined,
        freePort,
        fetchDocument: world.seams.fetchDocument,
        platform: process.platform,
      }),
    engine: async () => ({ origin: "sidecar", command: missing, entry: [], from: missing }),
  });
  const refusal = await door.open(garden).catch((error: unknown) => error);
  expect((refusal as NotOpened).lines).toEqual([
    "garden did not open",
    "the engine could not be started",
  ]);
});

test("the home opens as the creatures' own, says Stead where a project says its name, and joins no list", async () => {
  const home = join(place.home, ".keywork", "home");
  const world = fakeWorld();
  const lines: string[] = [];
  const seams = { ...world.seams, homePath: home };
  await frontDoor((line) => lines.push(line), seams).openHome();
  expect(lines).toEqual(["status\tstarting stead"]);
  expect(world.spawned).toEqual([
    { command: shipped, args: ["serve", "--home", "--port", "4771"], cwd: place.directory },
  ]);
  expect(await world.seams.recents.list()).toEqual([]);
  const old = { ...fakeWorld(undefined, "1.40").seams, homePath: home };
  const refusal = await frontDoor(() => undefined, old)
    .openHome()
    .catch((error: unknown) => error);
  expect((refusal as NotOpened).lines[0]).toBe("Stead did not open");
});

test("background work is asked for once, on a card, and kept as the installed Stead keeps it", async () => {
  const minute = firstMinute({ status: [status] }, ["yes"]);
  await minute.prepare();
  expect(minute.said).toEqual([
    "Enable background work on desk? [Enable background work, Not now] yes",
    ...["Starting the engine.", "install", "-"],
  ]);
  expect(minute.answer()).toEqual(["installed"]);
  await minute.prepare();
  expect(minute.said.slice(4)).toEqual(["install"]);
});

test("declined, nothing is started, the window says what it needs, and trying again asks again", async () => {
  const minute = firstMinute({ status: [status] }, ["no", "yes"]);
  const refusal = await minute.prepare().catch((error: unknown) => error);
  expect((refusal as NotOpened).lines).toEqual([
    "Stead did not open",
    "It works through the shared engine, which background work turns on.",
  ]);
  expect(minute.answer()).toEqual(["declined"]);
  expect(minute.said).toHaveLength(1);
  await minute.prepare();
  expect(minute.said.slice(1)).toEqual([
    "Enable background work on desk? [Enable background work, Not now] yes",
    ...["Starting the engine.", "install", "-"],
  ]);
});

test("an older engine is updated after a yes, says so while it runs, and names who is left behind", async () => {
  const minute = firstMinute(
    {
      status: [status],
      install: [refused],
      check: [
        { ...older, open: ["keywork"] },
        { ...older, open: [] },
      ],
      upgrade: [{ kind: "brought-forward", left: [{ product: "keywork" }] }],
    },
    ["on", "yes", "on"],
    true,
  );
  await minute.prepare();
  expect(minute.said).toEqual([
    ...["install", "check", "Close Keywork first. [Try again] on"],
    ...["install", "check", "Update the engine on desk? [Update, Not now] yes"],
    ...["Updating the engine.", "upgrade", "-"],
    "Keywork needs an update too. [Go on] on",
  ]);
});

test("an update that failed says that the old engine stayed, and can be tried again", async () => {
  const minute = firstMinute(
    {
      ...{ status: [status], install: [refused], check: [{ ...older, open: [] }] },
      upgrade: [refused, { kind: "brought-forward", left: [] }],
    },
    ["yes", "on", "yes"],
    true,
  );
  await minute.prepare();
  expect(minute.said.filter((line) => line.includes("["))).toEqual([
    "Update the engine on desk? [Update, Not now] yes",
    "The engine on desk was not updated. [Try again] on",
    "Update the engine on desk? [Update, Not now] yes",
  ]);
});

test("an update he puts off leaves everything as it is", async () => {
  const check = [{ ...older, open: [] }];
  const minute = firstMinute({ status: [status], install: [refused], check }, ["no"], true);
  const refusal = await minute.prepare().catch((error: unknown) => error);
  expect((refusal as NotOpened).lines).toEqual([
    "Stead did not open",
    "It needs the newer engine. Nothing was changed.",
  ]);
  expect(minute.said).not.toContain("upgrade");
});

const waiting = {
  kind: "attached",
  runtime: { version: "0.3.0", contract: expectedContract },
  deferred: { version: bundledEngineVersion, reason: "runtime-running" },
};
const fix = {
  ...{ kind: "needed", serves: 2, working: [], open: [] },
  from: { version: "0.3.0", contract: expectedContract },
  to: { version: bundledEngineVersion, contract: expectedContract },
};

test("a newer engine on the same contract is offered, and takes over when he agrees", async () => {
  const minute = firstMinute(
    {
      ...{ status: [status], install: [waiting], check: [fix] },
      upgrade: [{ kind: "brought-forward", left: [] }],
    },
    ["yes"],
    true,
  );
  expect(await minute.prepare()).toBe(true);
  expect(minute.said).toEqual([
    ...["install", "check", "Update the engine on desk? [Update, Not now] yes"],
    ...["Updating the engine.", "upgrade", "-"],
  ]);
});

test("an update that can wait, put off, still opens the window", async () => {
  const minute = firstMinute({ status: [status], install: [waiting], check: [fix] }, ["no"], true);
  // Not settled: the window opens, and the next start asks again.
  expect(await minute.prepare()).toBe(false);
  expect(minute.said).toEqual([
    ...["install", "check", "Update the engine on desk? [Update, Not now] no"],
  ]);
});

test("an update that can wait and went back says so once, and the window opens", async () => {
  const minute = firstMinute(
    { status: [status], install: [waiting], check: [fix], upgrade: [refused] },
    ["yes", "on"],
    true,
  );
  expect(await minute.prepare()).toBe(false);
  expect(minute.said.filter((line) => line.includes("["))).toEqual([
    "Update the engine on desk? [Update, Not now] yes",
    "The engine on desk was not updated. [Go on] on",
  ]);
});

test("each way starting can fail is told in the Electron shell's words", () => {
  const ticket: ServerTicket = { url: "http://127.0.0.1:4242", token: "secret-token" };
  const cases: [ServeFailure, string[]][] = [
    [{ kind: "usage", detail: "unknown option --x" }, ["unknown option --x"]],
    [
      {
        kind: "unresolved",
        message: "no inference provider is configured",
        nextAction: "run keywork connect",
      },
      ["no model is connected", "check your model connection, then open it again"],
    ],
    [
      { kind: "unresolved", message: "3 models could be the default", nextAction: "" },
      ["3 models could be the default"],
    ],
    [{ kind: "port-in-use", port: 4242, detail: "EADDRINUSE" }, ["port 4242 is taken"]],
    [{ kind: "failed", exitCode: 1, detail: "" }, ["the server stopped without saying why"]],
    [
      { kind: "unreachable", ticket, detail: "timed out" },
      ["the server started but did not answer: timed out"],
    ],
    [
      {
        kind: "contract-mismatch",
        expected: expectedContract,
        actual: undefined,
        ticket,
        source: { origin: "KEYWORK_BIN", from: "D:/keywork.exe" },
      },
      [
        `the engine KEYWORK_BIN names (D:/keywork.exe) names no contract; stead was built for contract ${expectedContract}`,
        `point KEYWORK_BIN at an engine that speaks ${expectedContract}, or unset it, then open it again`,
      ],
    ],
    [
      { kind: "no-ticket", detail: "`keywork serve` exited before announcing its address" },
      ["`keywork serve` exited before announcing its address"],
    ],
    [
      { kind: "silent", waitedMs: 30_000, detail: "" },
      ["the server gave no address in 30s and was stopped"],
    ],
    [
      { kind: "gone", url: "http://127.0.0.1:4242" },
      ["the server at 127.0.0.1:4242 stopped answering"],
    ],
  ];
  for (const [failure, words] of cases) {
    const lines = openFailureLines(garden, failure);
    expect(lines).toEqual(["garden did not open", ...words]);
    expect(lines.join("\n")).not.toContain("secret-token");
  }
});

test("the engine beside the reader comes first, then KEYWORK_BIN, and the recents are the installed Stead's", async () => {
  expect(await chooseEngine(readerEngines(place, (path) => path === shipped))).toMatchObject({
    origin: "sidecar",
    command: shipped,
  });
  expect(await chooseEngine(readerEngines(place, () => false))).toMatchObject({
    origin: "KEYWORK_BIN",
    command: place.environment.KEYWORK_BIN,
  });
  // With neither, it names the engine it should have shipped with and never looks further afield.
  const bare = readerEngines({ ...place, environment: {} }, () => false);
  expect(await bare.siblingCheckout()).toBeUndefined();
  expect(await bare.keyworkOnPath()).toBeUndefined();
  expect(await chooseEngine(bare)).toMatchObject({ origin: "sidecar", command: shipped });
  const roaming = join("/home", "keeper", "AppData", "Roaming");
  expect(readerUserData({ ...place, environment: { APPDATA: roaming } })).toBe(
    join(roaming, "stead"),
  );
});

const status = {
  ...{ runtimeCompatibility: 1, liveness: "running", node: null },
  registration: { installed: true },
};
const older = {
  ...{ kind: "needed", serves: 2, working: ["/work/garden"] },
  from: { version: "0.18.0", contract: "1.42" },
  to: { version: bundledEngineVersion, contract: expectedContract },
};
const record = { schema: 1, at: "2026-12-22T09:00:00.000Z", machine: "desk" };
const refused = { kind: "refused", code: "incompatible-runtime", message: "Older" };

/**
 * An engine with what each of its verbs answers next, the last one again and again, and a keeper
 * who gives his answers in order. `said` holds every card and every verb as they came.
 */
function firstMinute(verbs: Record<string, object[]>, answers: string[], agreed = false) {
  const said: string[] = [];
  const files = new Map<string, string>();
  const userData = join("/data", "stead");
  const run = async (_: string, args: readonly string[]) => {
    const [, verb = "", next = ""] = args;
    const name = { consumer: next, upgrade: next === "--check" ? "check" : verb }[verb] ?? verb;
    if (name !== "status") said.push(name);
    const given = verbs[name] ?? [{}];
    const answer = given.length > 1 ? given.shift() : given[0];
    return { code: answer === refused ? 3 : 0, output: JSON.stringify(answer) };
  };
  const gates: Gates = {
    async ask({ title, answers: offered }) {
      const answer = answers.shift();
      said.push(`${title} [${offered.map(({ label }) => label).join(", ")}] ${answer}`);
      if (!answer) throw new Error(`Nobody answers: ${said.join("; ")}`);
      return { answer };
    },
    show: (gate) => void said.push(gate?.title ?? "-"),
  };
  const seams = {
    ...{ userData, sidecar: shipped, machine: "desk", run },
    exists: async () => true,
    readText: async (path: string) => files.get(path),
    writeText: async (path: string, text: string) => void files.set(path, text),
  };
  if (agreed)
    files.set(
      answerPath(userData, "installed"),
      JSON.stringify({ ...record, answer: "installed" }),
    );
  const answer = () =>
    (["installed", "declined"] as const).filter((one) => files.has(answerPath(userData, one)));
  return { said, answer, prepare: () => prepareEngine(seams, gates) };
}

function fakeWorld(already?: ServerTicket, contract = expectedContract) {
  const files = new Map<string, string>();
  if (already) files.set(ticketFile, JSON.stringify(already));
  const spawned: { command: string; args: readonly string[]; cwd: string }[] = [];
  const document = (ticket: ServerTicket) =>
    Promise.resolve({
      version: bundledEngineVersion,
      contract: ticket.url === running.url ? expectedContract : contract,
      operationIds: [],
    });
  const memory: FileSeams = {
    readText: async (path) => files.get(path),
    writeText: async (path, text) => void files.set(path, text),
    rename: async (from, to) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
  const engines: ((code: number | null) => void)[] = [];
  const seams: WorkspaceSeams = {
    locateTickets: async () => ({ identity: "abc", files: [ticketFile] }),
    readText: memory.readText,
    removeFile: async (path) => void files.delete(path),
    probeTicket: async (ticket) =>
      ticket.url === already?.url ? { version: bundledEngineVersion, identity: "abc" } : undefined,
    fetchDocument: document,
    supervise: (spec) =>
      superviseServer(spec, {
        spawn(command, args, cwd) {
          spawned.push({ command, args, cwd });
          if (command === "taskkill") {
            for (const end of engines.splice(0)) end(1);
            return child(200, [], Promise.resolve(0));
          }
          const exited = Promise.withResolvers<number | null>();
          engines.push(exited.resolve);
          return child(100, ["listening on http://127.0.0.1:4771\ntoken fresh\n"], exited.promise);
        },
        delay: async () => undefined,
        freePort: async () => 4771,
        fetchDocument: document,
        platform: "win32",
      }),
    engine: () => chooseEngine(readerEngines(place, (path) => path === shipped)),
    recents: recentStore(join("/data", "recents.json"), memory),
  };
  return { seams, spawned, files };
}

function child(pid: number, said: string[], exited: Promise<number | null>): ChildHandle {
  return { pid, stdout: until(exited, said), stderr: until(exited), exited, signal: () => {} };
}

async function* until(exited: Promise<unknown>, said: readonly string[] = []) {
  yield* said;
  await exited;
}
