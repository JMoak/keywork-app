import { expect, test } from "bun:test";
import { openReadied, readiedEngine } from "./ready.ts";

function desk(failing = 0) {
  const files = new Map<string, string>();
  const did: string[] = [];
  let mark: string | undefined = "115 1";
  let fails = failing;
  const readied = readiedEngine(
    "/data/ready",
    "/app/keywork.exe",
    {
      readText: async (path) => files.get(path),
      writeText: async (path, text) => void files.set(path, text),
    },
    async () => mark,
  );
  const start = () =>
    openReadied(
      readied,
      async () => void did.push("prepare"),
      async () => {
        did.push("open");
        if (fails-- > 0) throw new Error("not running");
        return "town";
      },
    );
  return { did, start, engine: (next: string | undefined) => (mark = next), files };
}

test("the engine is made ready once, and the next start goes straight in", async () => {
  const { did, start } = desk();
  expect(await start()).toBe("town");
  expect(await start()).toBe("town");
  expect(did).toEqual(["prepare", "open", "open"]);
});

test("another engine beside the reader is made ready again", async () => {
  const { did, start, engine } = desk();
  await start();
  engine("120 2");
  await start();
  expect(did).toEqual(["prepare", "open", "prepare", "open"]);
});

test("a start that fails takes the whole way, and a second failure is told", async () => {
  const { did, start, files } = desk();
  await start();
  did.length = 0;
  const broken = desk(2);
  broken.files.set("/data/ready", files.get("/data/ready") ?? "");
  await expect(broken.start()).rejects.toThrow("not running");
  expect(broken.did).toEqual(["open", "prepare", "open"]);
  expect(await broken.start()).toBe("town");
  expect(broken.did.slice(3)).toEqual(["prepare", "open"]);
});

test("without an engine beside the reader nothing is taken for ready", async () => {
  const { did, start, engine } = desk();
  engine(undefined);
  await start();
  await start();
  expect(did).toEqual(["prepare", "open", "prepare", "open"]);
});

test("an engine that waits behind an older one is not taken for ready, so the next start asks again", async () => {
  const files = new Map<string, string>();
  const did: string[] = [];
  let waits = true;
  const readied = readiedEngine(
    "/data/ready",
    "/app/keywork.exe",
    {
      readText: async (path) => files.get(path),
      writeText: async (path, text) => void files.set(path, text),
    },
    async () => "115 1",
  );
  const start = () =>
    openReadied(
      readied,
      async () => {
        did.push("prepare");
        return !waits;
      },
      async () => did.push("open"),
    );
  await start();
  await start();
  expect(did).toEqual(["prepare", "open", "prepare", "open"]);
  // He agreed at the second asking: from then on the window goes straight in.
  waits = false;
  await start();
  await start();
  expect(did.slice(4)).toEqual(["prepare", "open", "open"]);
});
