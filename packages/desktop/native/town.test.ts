import { expect, test } from "bun:test";
import { keyworkClientOver } from "@keywork-app/client";
import { session } from "./bridge.ts";
import { sampleSnapshot } from "./sample.ts";
import { contactBook, townFrame } from "./town.ts";

test("town uses live slugs and newest visible state while keeping the exact feed index", async () => {
  const creatures = [
    { name: "Pip\t\n\u202e", slug: "pip", conversation: "pip-private", skin: "hippo" },
    { name: "pip", slug: "moss", conversation: "moss-private" },
    { name: "Osk", slug: "osk", conversation: null },
    { name: "A", slug: "a", conversation: "ambiguous" },
    { name: "B", slug: "b", conversation: "ambiguous" },
  ];
  const client = keyworkClientOver(async () => Response.json({ creatures }));
  const contacts = await contactBook(client).read();
  const example = sampleSnapshot(1).items[0];
  if (!example) throw new Error();
  const earlier = { ...example, creature: "pip", stateAt: "2026-12-01", seq: 99 };
  const latest = {
    ...example,
    id: "live",
    creature: "pip",
    stateAt: "2026-12-02",
    title: "Check\tthis\n",
  };
  const hidden = { ...latest, creature: "moss" };
  const line = townFrame(7, contacts, [
    earlier,
    latest,
    ...Array.from({ length: 498 }, () => earlier),
    hidden,
  ]);
  const key = expect.stringMatching(/^[0-9a-f]{64}$/);
  expect(line.split("\t")).toEqual([
    "town",
    "7",
    "2",
    key,
    "Pip",
    "Delivered",
    "Check this ",
    "1",
    "8",
    "0",
    key,
    "pip",
    "At home",
    "",
    "-1",
    "0",
    "1",
  ]);
});

test("a delayed roster cannot block the feed or replace a refreshed town", async () => {
  const late = Promise.withResolvers<Response>();
  const original = keyworkClientOver(() => late.promise);
  const replacement = keyworkClientOver(async () => Response.json({ creatures: [] }));
  let calls = 0;
  const lines: string[] = [];
  const channel = session(
    "",
    "folder",
    (line) => lines.push(line),
    async () => ({
      ...sampleSnapshot(1),
      talk: ++calls === 1 ? original : replacement,
    }),
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    expect(lines[0]).toStartWith("feed\t1\t");
    channel.receive("refresh");
    await Bun.sleep(0);
    late.resolve(
      Response.json({ creatures: [{ name: "Old", slug: "old", conversation: "old-session" }] }),
    );
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("town\t"))).toEqual(["town\t2\t0"]);
  } finally {
    channel.dispose();
  }
});

test("each sample resident opens its own conversation and delivery with a shared opaque key", async () => {
  const lines: string[] = [];
  const channel = session("", undefined, (line) => lines.push(line));
  try {
    channel.receive("refresh");
    channel.receive("talk 1");
    await Bun.sleep(0);
    const town = lines.find((line) => line.startsWith("town\t"))?.split("\t");
    const roster = lines.find((line) => line.startsWith("roster\t"))?.split("\t");
    if (!town || !roster) throw new Error("Expected town and chat");
    expect(town[2]).toBe("3");
    for (const [index, name] of ["Pip", "Moss", "Osk"].entries()) {
      expect(town[3 + 7 * index]).toBe(roster[3 + 2 * index]);
      expect(town[4 + 7 * index]).toBe(name);
      expect(town[7 + 7 * index]).toBe(String(index));
      expect(town[8 + 7 * index]).toBe(String([7, 6, 2][index]));
      expect(town[9 + 7 * index]).toBe(String([7, 3, 0][index]));
      channel.receive(`talk-pick 1 ${index + 1} ${index}`);
      expect(lines.at(-1)).not.toContain("earlier message");
      const hex = Buffer.from(`earlier message for ${name}`).toString("hex");
      channel.receive(`talk-send 1 ${index + 1} 1 ${hex}`);
      expect(lines.at(-1)).toBe(`replied\t1\t${index + 1}`);
      const chat = lines.at(-2)?.split("\t");
      expect(chat?.slice(0, 4)).toEqual(["chat", "1", String(index + 1), "1"]);
      expect(chat?.slice(4, 7)).toEqual([name, "3", "assistant"]);
      expect(chat?.slice(8, 11)).toEqual(["user", `earlier message for ${name}`, "assistant"]);
      expect(chat?.[11]).toBeTruthy();
    }
    channel.receive("talk-pick 1 4 0");
    expect(lines.at(-1)).toContain("earlier message for Pip");
    expect(lines.at(-1)).not.toContain("earlier message for Osk");
  } finally {
    channel.dispose();
  }
});
