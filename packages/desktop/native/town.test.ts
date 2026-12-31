import { expect, test } from "bun:test";
import { keyworkClientOver } from "@keywork-app/client";
import { session } from "./bridge.ts";
import { stretch } from "./practice.ts";
import { sampleSnapshot } from "./sample.ts";
import { lastOf, rowsOf, until } from "./testing.ts";
import { contactBook, sampleResidents, shortNames, townFrame } from "./town.ts";

test("a roster change during a read refreshes the names once for everyone waiting", async () => {
  const slow = Promise.withResolvers<Response>();
  let reads = 0;
  const fern = { name: "Fern", slug: "fern", conversation: "at-home" };
  const book = contactBook(
    keyworkClientOver(async () =>
      ++reads === 1 ? slow.promise : Response.json({ creatures: [fern] }),
    ),
  );
  const first = book.read();
  const changed = book.read(true);
  const changedAgain = book.read(true);
  slow.resolve(Response.json({ creatures: [] }));
  await first;
  for (const people of await Promise.all([changed, changedAgain, book.read()])) {
    expect(people.map(({ name }) => name)).toEqual(["Fern"]);
  }
  expect(reads).toBe(2);
});

test("town uses live slugs and the newest visible state, and a creature without work is at home", async () => {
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
    "8",
    "0",
    // "Pip" and "pip" share their first word, so both keep their whole names as short ones.
    "Pip",
    key,
    "pip",
    "At home",
    "",
    "0",
    "1",
    "pip",
  ]);
});

test("short names are first words unless two creatures share one", () => {
  expect(shortNames(["Moss of the Hush", "Pip", "Osk Tidewright"])).toEqual(["Moss", "Pip", "Osk"]);
  expect(shortNames(["Moss of the Hush", "moss two", "Pip"])).toEqual([
    "Moss of the Hush",
    "moss two",
    "Pip",
  ]);
  expect(shortNames(["  Wren  Lark ", "Wren"])).toEqual(["  Wren  Lark ", "Wren"]);
  expect(shortNames(["  Wren  Lark "])).toEqual(["Wren"]);
});

test("a delayed roster claims nothing and cannot replace a refreshed town", async () => {
  const late = Promise.withResolvers<Response>();
  const original = keyworkClientOver(() => late.promise);
  const replacement = keyworkClientOver(async () => Response.json({ creatures: [] }));
  let calls = 0;
  const lines: string[] = [];
  const channel = session(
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
    // Whose jobs there are is not known yet, so the window is not told that there are none.
    expect(lines).toEqual([]);
    channel.receive("refresh");
    await Bun.sleep(0);
    late.resolve(
      Response.json({ creatures: [{ name: "Old", slug: "old", conversation: "old-session" }] }),
    );
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("town\t"))).toEqual(["town\t2\t0"]);
    expect(lines.filter((line) => line.startsWith("jobs\t"))).toEqual([
      "jobs\t2\t0\tNo jobs yet.\t0",
    ]);
  } finally {
    channel.dispose();
  }
});

test("each sample resident's job opens its own conversation and delivers under one opaque key", async () => {
  const lines: string[] = [];
  // The sample's stretch of work after a send, five hundred times as fast.
  const pace = 0.002;
  const channel = session("", (line) => lines.push(line), undefined, undefined, { pace });
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    const town = lastOf(lines, "town").split("\t");
    expect(town[2]).toBe("3");
    for (const [index, name] of ["Pip", "Moss", "Osk"].entries()) {
      // Seven fields a resident: key, name, state, title, skin, coat, short.
      const lives = town.slice(3 + 7 * index, 10 + 7 * index);
      expect(lives[1]).toBe(name);
      expect(lives.slice(4)).toEqual([String([7, 6, 2][index]), String([7, 3, 0][index]), name]);
      const turn = index + 1;
      const jobs = rowsOf(lastOf(lines, "jobs")).rows;
      const job = jobs.find((row) => row.creature === lives[0] && row.state !== "working");
      if (!job) throw new Error("Every creature has work that is over");
      expect(job.short).toBe(name);
      channel.receive(`job-open ${turn} ${job.key}`);
      const before = lines.length;
      const said = () => lastOf(lines, "chat").split("\t");
      expect(said().slice(0, 4)).toEqual(["chat", String(turn), "1", name]);
      expect(said().join(" ")).not.toContain("earlier message");
      const stood = Number(said()[4]);

      const words = `earlier message for ${name}`;
      channel.receive(`talk-send ${turn} 1 ${Buffer.from(words).toString("hex")}`);
      // The message shows at once; the reply comes after a stretch of work, then the delivery.
      expect(said()[4]).toBe(String(stood + 1));
      expect(said().slice(-3)).toEqual(["user", "qnow", words]);
      expect(lines.slice(before).some((line) => line.startsWith("replied\t"))).toBe(false);
      await until(lines, (line) => line === `replied\t${turn}`);
      const at = lines.lastIndexOf(`replied\t${turn}`);
      const answer = sampleResidents()[index]?.example?.answer ?? "";
      expect(answer).toBeTruthy();
      const reply = lastOf(lines.slice(0, at), "chat").split("\t");
      expect(reply.slice(-3)).toEqual(["assistant", "qClaude Opus 5.6", answer]);
      // On the way it read the invitation and ran a check, each a line of its own while at it.
      const doing = lines
        .slice(before, at)
        .filter((line) => line.startsWith("chat\t"))
        .map((line) => line.split("\t").slice(-3))
        .filter(([role]) => role === "doing")
        .map(([, , text]) => text)
        .filter((text, i, all) => text !== all[i - 1]);
      expect(doing).toEqual(["Reading invitation.md", "Running bun test"]);
      // Each line of work carries the place of its step in the log after its tail (`s1`),
      // which differs with how much the job had done before; the two steps are neighbours.
      const [read = [], ran = []] = [reply.slice(-9, -6), reply.slice(-6, -3)];
      const spans = (tail = "") => tail.split("\x1e").filter(Boolean);
      const placed = (tail = "") => Number(spans(tail).at(-1)?.replace(/^s/, ""));
      const shown = (tail = "") => spans(tail).slice(0, -1).join("\x1e");
      expect([read[0], shown(read[1]), read[2]]).toEqual(["did", "", "Read invitation.md"]);
      expect([ran[0], shown(ran[1]), ran[2]]).toEqual(["did", "q12 passed", "Ran bun test"]);
      expect(placed(ran[1])).toBe(placed(read[1]) + 1);
      await Bun.sleep(stretch.deliver * pace + 20);
      const row = rowsOf(lastOf(lines, "jobs")).rows.find(({ key }) => key === job.key);
      expect(row).toMatchObject({ state: "delivered", age: "now", list: "3", place: "0" });
      // The town shows the newest work of each, which is this one now.
      const lot = lastOf(lines, "town")
        .split("\t")
        .slice(3 + 7 * index, 7 + 7 * index);
      expect(lot).toEqual([lives[0] ?? "", name, "Delivered", job.title]);
    }
    const [pip] = town.slice(3);
    const again = rowsOf(lastOf(lines, "jobs")).rows.find(
      (row) => row.creature === pip && row.state === "delivered",
    );
    channel.receive(`job-open 4 ${again?.key}`);
    expect(lastOf(lines, "chat")).toContain("earlier message for Pip");
    expect(lastOf(lines, "chat")).not.toContain("earlier message for Osk");
  } finally {
    channel.dispose();
  }
});
