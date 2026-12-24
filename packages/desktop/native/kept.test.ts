import { expect, test } from "bun:test";
import { fakeHome } from "./fake-home.ts";
import { keptPicks, noPicks, pickFor, withPick } from "./kept.ts";
import { projectServers } from "./servers.ts";

function disk() {
  const files = new Map<string, string>();
  return {
    files,
    readText: async (path: string) => files.get(path),
    writeText: async (path: string, text: string) => void files.set(path, text),
    async rename(from: string, to: string) {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
}

test("what he picked is there the next time, and a file that cannot be read starts afresh", async () => {
  const { files, ...seams } = disk();
  const opus = { model: "claude/opus", effort: "high", mode: "plan" };
  const kept = await keptPicks("picks.json", seams);
  expect(kept.now).toEqual(noPicks);
  kept.keep({ ...withPick(kept.now, "garden-id", "claude", opus), project: "garden-id" });
  kept.keep({ ...kept.now, creature: "moss" });
  await Bun.sleep(1);
  expect([...files.keys()]).toEqual(["picks.json"]);
  const again = (await keptPicks("picks.json", seams)).now;
  expect(again).toMatchObject({ project: "garden-id", creature: "moss" });
  expect(pickFor(again, "garden-id")).toEqual(opus);
  // Another project starts with the model and effort he used last, and with no mode.
  expect(pickFor(again, "kitchen-id")).toEqual({ model: "claude/opus", effort: "high" });
  expect(pickFor(again, "kitchen-id", "codex")).toBeUndefined();
  files.set("picks.json", "{");
  expect((await keptPicks("picks.json", seams)).now).toEqual(noPicks);
});

test("a project nobody needs any more is let go a minute later, and opened again when it is", async () => {
  const { door, transport, garden, kitchen, open } = fakeHome();
  const servers = projectServers(door, transport);
  await servers.reach(garden.root);
  await servers.reach(kitchen.root);
  const now = Date.now();
  servers.keep(new Set([garden.root]), now + 30_000);
  expect(open.size).toBe(2);
  servers.keep(new Set([garden.root]), now + 61_000);
  await Bun.sleep(0);
  expect([...open]).toEqual([garden.root]);
  servers.keep(new Set(), now + 100_000);
  expect(open.size).toBe(1);
  await servers.reach(kitchen.root);
  expect(open.size).toBe(2);
});
