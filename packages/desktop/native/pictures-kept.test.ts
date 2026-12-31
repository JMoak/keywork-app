import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  type Fetch,
  historyEnvelopes,
  projectAll,
  replayBase,
  type UserEntry,
} from "@keywork-app/client";
import { contractVersion, type SessionDetail } from "@keywork-app/protocol";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import {
  draftsLastMs,
  type ImageReference,
  type MediaType,
  referencesIn,
  sizeOf,
} from "./pictures.ts";
import { album, keptIn, noKept, nowhere } from "./pictures-kept.ts";
import { workspaceClients } from "./source.ts";
import { type ChatLine, chatFrame, picturesOf, picturesTold } from "./talk.ts";
import {
  chatOf,
  eventually,
  heard,
  hex,
  imageOf,
  lastOf,
  openedOn,
  pictureDesk,
  samplePictures,
  until,
} from "./testing.ts";

const { png, jpeg, gif, webp } = samplePictures;

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function desk() {
  const made = pictureDesk();
  roots.push(made.root);
  return made;
}

/** A picture as the engine tells of it, named as the fake engine names one: from what it holds. */
function named(bytes: Buffer, mediaType: MediaType = "image/png"): ImageReference {
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  return { type: "image", mediaType, bytes: bytes.length, id };
}

/** Where a conversation's picture is kept. */
const keptAt = (folder: string, conversation: string, { id, mediaType }: ImageReference) =>
  join(
    folder,
    jobKey(conversation),
    `${id}.${mediaType === "image/jpeg" ? "jpg" : mediaType.slice(6)}`,
  );

/** A job of Pip's in the garden, and a window on it that keeps drafts and pictures. */
async function garden() {
  const home = fakeHome();
  home.garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const made = desk();
  const open = async () => {
    const window = await openedOn(home, { kept }, made.drafts, made.shelf);
    const his = () => chatOf(window.last("chat")).filter(({ role }) => role === "user");
    return { window, his };
  };
  return { home, server: home.garden, ...made, open };
}

test("a picture's width and height are read from its first bytes, for each of the four kinds", () => {
  expect(sizeOf(png)).toEqual({ width: 640, height: 480 });
  expect(sizeOf(jpeg)).toEqual({ width: 1024, height: 768 });
  expect(sizeOf(gif)).toEqual({ width: 320, height: 200 });
  expect(sizeOf(webp)).toEqual({ width: 800, height: 600 });
  // The two older ways a WebP says its size.
  const riff = (chunk: string, ...rest: number[]) =>
    Buffer.from([...Buffer.from(`RIFF\x1a\x00\x00\x00WEBP${chunk}`, "latin1"), ...rest]);
  const lossy = riff("VP8 ", 30, 0, 0, 0, 0x30, 1, 0, 0x9d, 1, 0x2a, 176, 0, 144, 0);
  expect(sizeOf(lossy)).toEqual({ width: 176, height: 144 });
  // 400 by 300: one less than each, fourteen bits apiece, after the byte that marks the kind.
  const lossless = riff("VP8L", 10, 0, 0, 0, 0x2f, 0x8f, 0xc1, 0x4a, 0);
  expect(sizeOf(lossless)).toEqual({ width: 400, height: 300 });
  // A file that ends before it says, or says nothing of the kind, has no size.
  for (const short of [png.subarray(0, 20), jpeg.subarray(0, 30), gif.subarray(0, 8)])
    expect(sizeOf(short)).toBeUndefined();
  for (const other of ["Dear garden,", "", "RIFF\x1a\x00\x00\x00WEBPALPH"])
    expect(sizeOf(Buffer.from(other, "latin1"))).toBeUndefined();
});

test("the engine's names for pictures are read strictly", () => {
  const [a, b] = [named(png), named(jpeg, "image/jpeg")];
  expect(referencesIn([{ type: "text", text: "hi" }, a, { ...b, more: 1 }])).toEqual([a, b]);
  for (const bad of [
    { ...a, type: "picture" },
    { ...a, mediaType: "image/bmp" },
    { ...a, id: a.id.toUpperCase() },
    { ...a, id: a.id.slice(1) },
    { ...a, id: `../${a.id.slice(3)}` },
    { ...a, bytes: 0 },
    { ...a, bytes: 5 * 1024 * 1024 + 1 },
    { ...a, bytes: "33" },
    null,
    "image",
  ])
    expect(referencesIn([bad])).toEqual([]);
  expect(referencesIn({ 0: a, length: 1 })).toEqual([]);
});

/** A history as the engine gives it, made of his words with their pictures and short replies. */
function history(...messages: unknown[]) {
  const more = { id: "s", lastActivityAt: "2026-12-23T10:00:00.000Z", asOf: 9 };
  return { ...more, messages } as unknown as SessionDetail;
}
const says = (text: string, ...pictures: ImageReference[]) => ({
  role: "user",
  parts: [...(text ? [{ type: "text", text }] : []), ...pictures],
});
const answers = { role: "assistant", parts: [{ type: "text", text: "I see." }] };

/** His lines of a history told from some way in, each with the pictures it was matched to. */
function matched(detail: SessionDetail, from = 0) {
  const tell = (told: SessionDetail) =>
    projectAll(replayBase(told), historyEnvelopes(told).slice(from));
  const { entries } = tell(detail);
  const pictures = picturesTold(detail, entries, tell);
  return entries
    .filter((entry): entry is UserEntry => entry.kind === "user")
    .map((entry) => [entry.text, ...picturesOf(entry, pictures).map(({ id }) => id)]);
}

test("a message is matched to its pictures by its place in the history, never by its words", () => {
  const [a, b, c] = [named(png), named(jpeg, "image/jpeg"), named(gif, "image/gif")];
  // The very same words twice with different pictures, in one order and in the other.
  for (const [first, second] of [
    [a, b],
    [b, a],
  ] as const)
    expect(
      matched(history(says("Try again", first), answers, says("Try again", second), answers)),
    ).toEqual([
      ["Try again", first.id],
      ["Try again", second.id],
    ]);
  // The same words with pictures, without, with two, and pictures with no words at all.
  const mixed = history(
    ...[says("Try again", a), answers, says("Try again"), answers],
    ...[says("Try again", b, c), answers, says("", c)],
  );
  expect(matched(mixed)).toEqual([
    ["Try again", a.id],
    ["Try again"],
    ["Try again", b.id, c.id],
    ["", c.id],
  ]);
  // Told from later on, as a long conversation is, each line is still its own message.
  expect(matched(mixed, 2)).toEqual([["Try again"], ["Try again", b.id, c.id], ["", c.id]]);
  expect(matched(mixed, 4)).toEqual([
    ["Try again", b.id, c.id],
    ["", c.id],
  ]);
  // Older messages folded into a summary move every place; each line keeps its own pictures.
  const folded = {
    ...history(
      says("Earlier work, summed up."),
      says("Try again", b),
      answers,
      says("Try again", c),
    ),
    summaries: [{ index: 0, entryId: "sum-1", kind: "compaction" }],
  } as unknown as SessionDetail;
  expect(matched(folded)).toEqual([
    ["Earlier work, summed up."],
    ["Try again", b.id],
    ["Try again", c.id],
  ]);
  // A forgotten message still stands in the conversation and is no message of the history any
  // more: it has no pictures, and takes none from the same words said before or after it.
  const forgotten = {
    ...history(says("Try again", a), answers, says("Try again", b), answers),
    edits: [{ index: 2, entryId: "e-9", role: "user", kind: "forgotten", text: "Try again" }],
  } as unknown as SessionDetail;
  expect(matched(forgotten)).toEqual([["Try again", a.id], ["Try again"], ["Try again", b.id]]);
});

test("a history without pictures is told once, and tellings that are not alike give no picture at all", () => {
  const a = named(png);
  let tellings = 0;
  const tell = (told: SessionDetail) => {
    tellings++;
    return projectAll(replayBase(told), historyEnvelopes(told));
  };
  const plain = history(says("Try again"), answers);
  expect(picturesTold(plain, tell(plain).entries, tell).size).toBe(0);
  expect(tellings).toBe(1);
  // Were the second telling ever to come out otherwise than the first, nothing is guessed.
  const one = history(says("Try again", a), answers, says("Try again"), answers);
  const { entries } = tell(one);
  expect(picturesTold(one, entries, tell).size).toBe(1);
  const shorter = (told: SessionDetail) => ({ entries: tell(told).entries.slice(1) });
  const shifted = (told: SessionDetail) => ({ entries: tell(told).entries.toReversed() });
  expect(picturesTold(one, entries, shorter).size).toBe(0);
  expect(picturesTold(one, entries, shifted).size).toBe(0);
});

test("a conversation without pictures is told byte for byte as before, and one with them says where each is", () => {
  const plain: ChatLine[] = [
    { role: "user", text: "One\ntwo" },
    { role: "assistant", text: "Yes.", tail: [["q", "Claude Opus"]] },
  ];
  const before = "chat\t2\t1\tPip\t2\tuser\t\tOne\x1ftwo\tassistant\tqClaude Opus\tYes.";
  expect(chatFrame(2, true, "Pip", plain)).toBe(before);
  // Lines that carry an empty list of pictures are lines without pictures.
  expect(
    chatFrame(2, true, "Pip", [{ ...plain[0], pictures: [] } as ChatLine, plain[1] as ChatLine]),
  ).toBe(before);
  const his: ChatLine = {
    role: "user",
    text: "",
    tail: [["q", "2 pictures"]],
    pictures: [{ path: "C:\\kept\\a.png", width: 640, height: 480 }, nowhere],
  };
  const second: ChatLine = {
    role: "user",
    text: "And this",
    tail: [["q", "1 picture"]],
    pictures: [{ path: "/kept/b.gif", width: 0, height: 0 }],
  };
  const line = chatFrame(2, true, "Pip", [plain[0] as ChatLine, his, plain[1] as ChatLine, second]);
  expect(line).toBe(
    [
      "chat\t2\t1\tPip\t4\tuser\t\tOne\x1ftwo\tuser\tq2 pictures\t\tassistant\tqClaude Opus\tYes.",
      "user\tq1 picture\tAnd this",
      // Two lines have pictures: the second line two, the fourth one.
      "2\t1\t2\tC:\\kept\\a.png\t640\t480\t\t0\t0",
      "3\t1\t/kept/b.gif\t0\t0",
    ].join("\t"),
  );
  expect(chatOf(line).map(({ pictures }) => pictures.length)).toEqual([0, 2, 0, 1]);
});

test("a picture is kept in its conversation's folder under its own name, and only if it is that picture", async () => {
  const { shelf, keptFolder, put } = desk();
  const [a, b] = [named(png), named(jpeg, "image/jpeg")];
  expect(await shelf.held("times", a)).toBeUndefined();
  const kept = await shelf.keep("times", a, png);
  expect(kept).toEqual({ path: keptAt(keptFolder, "times", a), width: 640, height: 480 });
  expect(readFileSync(kept?.path ?? "")).toEqual(png);
  expect(await shelf.held("times", a)).toEqual(kept);
  // Another conversation has a folder of its own, named as its job is in the window.
  expect(await shelf.held("menu", a)).toBeUndefined();
  expect(readdirSync(keptFolder)).toEqual([jobKey("times")]);
  expect(readdirSync(join(keptFolder, jobKey("times")))).toEqual([`${a.id}.png`]);
  // Bytes of another size or kind are not the picture that was named.
  expect(await shelf.keep("times", b, png)).toBeUndefined();
  expect(await shelf.keep("times", { ...b, bytes: jpeg.length + 1 }, jpeg)).toBeUndefined();
  // A draft is kept as the picture it is, and stays where it was.
  const draft = put("1-1.jpg", jpeg);
  expect(await shelf.adopt("times", b, draft)).toEqual({
    path: keptAt(keptFolder, "times", b),
    ...{ width: 1024, height: 768 },
  });
  expect(existsSync(draft)).toBe(true);
  expect(await shelf.adopt("times", named(gif, "image/gif"), draft)).toBeUndefined();
  expect(
    await shelf.adopt("times", named(gif, "image/gif"), join(keptFolder, "none")),
  ).toBeUndefined();
  // A reader that was given no folder keeps nothing.
  expect([await noKept.keep("times", a, png), await noKept.adopt("times", a, draft)]).toEqual([
    undefined,
    undefined,
  ]);
});

test("each picture of a conversation is looked for once: on the disk, then at the engine, and not again", async () => {
  const { shelf } = desk();
  const [a, b, c] = [named(png), named(jpeg, "image/jpeg"), named(gif, "image/gif")];
  const asked: string[] = [];
  let comes = true;
  const fetch = async (id: string) => {
    asked.push(id);
    if (!comes) throw new Error("No answer");
    return id === a.id ? png : id === b.id ? jpeg : undefined;
  };
  let changes = 0;
  const open = () => album(shelf, "times", fetch, () => void changes++);
  const first = open();
  expect(first.shown([a, b])).toEqual([nowhere, nowhere]);
  first.want([a, b, a]);
  first.want([b]);
  await eventually(() =>
    expect(first.shown([b, a]).map(({ width }) => width)).toEqual([1024, 640]),
  );
  expect(asked.toSorted()).toEqual([a.id, b.id].toSorted());
  expect(changes).toBe(1);
  // One that fails, and then one the engine has not: neither is asked for twice while this is open.
  comes = false;
  first.want([c]);
  first.want([c]);
  await eventually(() => expect(asked.slice(2)).toEqual([c.id]));
  await Bun.sleep(40);
  expect([asked.slice(2), changes, first.shown([c])]).toEqual([[c.id], 1, [nowhere]]);
  // Opened again, what is kept is found on the disk, and only what is missing is asked for.
  comes = true;
  const second = open();
  second.want([a, b, c]);
  await eventually(() => expect(second.shown([a, b]).every(({ path }) => path !== "")).toBe(true));
  await eventually(() => expect(asked.slice(3)).toEqual([c.id]));
  await Bun.sleep(40);
  expect(asked.slice(3)).toEqual([c.id]);
  expect(second.shown([c])).toEqual([nowhere]);
  // A file under a picture's name that is not that picture is not taken for it: it is fetched over.
  const [spoilt = ""] = second.shown([a]).map(({ path }) => path);
  writeFileSync(spoilt, "not a picture");
  const third = open();
  third.want([a, b]);
  await eventually(() => expect(readFileSync(spoilt)).toEqual(png));
  expect(asked.slice(4)).toEqual([a.id]);
});

test("his earlier messages show their pictures, each fetched once and then kept", async () => {
  const { server, keptFolder, open } = await garden();
  server.begins("times", "Look at these", undefined, [imageOf(png), imageOf(jpeg, "image/jpeg")]);
  server.replies("times", "I see both.");
  server.begins("times", "And without any?");
  server.replies("times", "Yes.");
  const [a, b] = [named(png), named(jpeg, "image/jpeg")];
  const { window, his } = await open();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    const kept = [
      { path: keptAt(keptFolder, "times", a), width: 640, height: 480 },
      { path: keptAt(keptFolder, "times", b), width: 1024, height: 768 },
    ];
    await eventually(() =>
      expect(his()).toEqual([
        { role: "user", tail: "q2 pictures", text: "Look at these", pictures: kept },
        { role: "user", tail: "", text: "And without any?", pictures: [] },
      ]),
    );
    expect([readFileSync(kept[0]?.path ?? ""), readFileSync(kept[1]?.path ?? "")]).toEqual([
      png,
      jpeg,
    ]);
    expect(server.fetched.toSorted()).toEqual([`times/${a.id}`, `times/${b.id}`].toSorted());
    // Neither the conversation's id nor anything of the engine's is in what the window is told.
    expect(window.last("chat")).not.toMatch(/times[\\/]/);
    // Whatever happens in the conversation, a kept picture is not fetched again.
    server.begins("times", "Thanks");
    server.replies("times", "Any time.");
    await eventually(() => expect(window.last("chat")).toContain("Any time."));
    await window.say("home 2");
    await window.say(`job-open 3 ${jobKey("times")}`);
    await heard(window.lines, "chat\t3\t");
    await eventually(() => expect(his()[0]?.pictures).toEqual(kept));
    await window.settle();
    expect(server.fetched).toHaveLength(2);
  } finally {
    window.dispose();
  }
});

test("a picture that cannot be fetched leaves its message readable, and is tried again when the job is opened again", async () => {
  const { server, keptFolder, open } = await garden();
  server.begins("times", "Look at this", undefined, [imageOf(gif, "image/gif")]);
  server.replies("times", "I see it.");
  server.servesPictures = false;
  const { window, his } = await open();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await eventually(() => expect(server.fetched).toHaveLength(1));
    expect(his()).toEqual([
      { role: "user", tail: "q1 picture", text: "Look at this", pictures: [nowhere] },
    ]);
    // More happens in the conversation, and it is read again: not a loop, not one more try.
    server.begins("times", "Hello?");
    server.replies("times", "Still here.");
    await eventually(() => expect(window.last("chat")).toContain("Still here."));
    await window.settle();
    expect(server.fetched).toHaveLength(1);
    expect(his()[0]?.pictures).toEqual([nowhere]);
    await window.say("home 2");
    server.servesPictures = true;
    await window.say(`job-open 3 ${jobKey("times")}`);
    const file = keptAt(keptFolder, "times", named(gif, "image/gif"));
    await eventually(() =>
      expect(his()[0]?.pictures).toEqual([{ path: file, width: 320, height: 200 }]),
    );
    expect(server.fetched).toHaveLength(2);
  } finally {
    window.dispose();
  }
});

test("a provider failure appears on the accepted message when the engine records it", async () => {
  const { server, put, open } = await garden();
  server.saysMore = true;
  const job = server.sessions.get("times");
  if (!job) throw new Error("Missing garden job");
  const { window } = await open();
  const announceState = () =>
    server.event("times", "session.state", {
      title: job.title,
      leafId: "p0",
      thinking: false,
      undoable: true,
      redoable: false,
    });
  const lines = () => chatOf(window.last("chat"));
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.say(`talk-send 1 1 ${hex("What colour?")} ${hex(put("one.png"))}`);
    expect(await heard(window.lines, "sent\t1\t1\t")).toBe("sent\t1\t1\t1\t");
    server.event("times", "engine.error", { error: { name: "Error", message: "Request failed" } });
    announceState();
    await window.settle();
    expect(lines().at(-1)?.role).toBe("doing");

    server.event("times", "session.tree", {});
    await window.settle();
    expect(lines().at(-1)?.role).toBe("doing");

    job.working = false;
    job.outcomes.push({
      index: 0,
      entryId: "p0",
      outcome: "failed",
      error: "One picture at a time.",
    });
    announceState();
    await eventually(() => expect(lines().at(-1)?.role).toBe("failure"));
    expect(lines().map(({ role, text, pictures }) => [role, text, pictures.length])).toEqual([
      ["user", "What colour?", 1],
      ["failure", "One picture at a time.", 0],
    ]);
    expect(window.lines).not.toContain("replied\t1");

    server.begins("times", "Can we continue?");
    server.event("times", "engine.error", { error: { name: "Error", message: "Listener failed" } });
    announceState();
    await eventually(() => expect(lines().at(-1)?.role).toBe("doing"));
    server.replies("times", "Yes.");
    await heard(window.lines, "replied\t1");
    expect(lines().map(({ role }) => role)).toEqual(["user", "failure", "user", "assistant"]);
  } finally {
    window.dispose();
  }
});

test("his words on their way point at the drafts, then at the kept files, and no picture is ever without a file", async () => {
  const { server, keptFolder, put, open } = await garden();
  const { window, his } = await open();
  // Every file a conversation's line names, and whether it was there when the line was said.
  const seen: { path: string; there: boolean }[] = [];
  const push = window.lines.push.bind(window.lines);
  window.lines.push = (...lines: string[]) => {
    for (const line of lines.filter((one) => one.startsWith("chat\t")))
      for (const { pictures } of chatOf(line))
        for (const { path } of pictures) if (path) seen.push({ path, there: existsSync(path) });
    return push(...lines);
  };
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    const [one, two] = [put("1-1.png"), put("1-2.gif", gif)];
    const [a, b] = [named(png), named(gif, "image/gif")];
    const kept = [keptAt(keptFolder, "times", a), keptAt(keptFolder, "times", b)];
    await window.say(`talk-send 1 1 ${hex("Why is this crooked?")} ${hex(one)} ${hex(two)}`);
    expect(await heard(window.lines, "sent\t1\t1\t")).toBe("sent\t1\t1\t1\t");
    // The engine tells of his words itself, and the drafts, kept by now, are gone.
    await eventually(() => expect(window.last("chat")).toContain("\tdoing\t"));
    await eventually(() => expect([existsSync(one), existsSync(two)]).toEqual([false, false]));
    await window.settle();
    // First the drafts, as the window saved them; then the files kept under the engine's names.
    expect(seen.slice(0, 2).map(({ path }) => path)).toEqual([one, two]);
    expect(seen.slice(-2).map(({ path }) => path)).toEqual(kept);
    expect(new Set(seen.map(({ path }) => path))).toEqual(new Set([one, two, ...kept]));
    expect(seen.every(({ there }) => there)).toBe(true);
    // Only then did the drafts go; the pictures were never fetched, for they were at hand.
    expect(kept.map((path) => readFileSync(path))).toEqual([png, gif]);
    expect(server.fetched).toEqual([]);
    expect(his()).toEqual([
      {
        ...{ role: "user", tail: "q2 pictures", text: "Why is this crooked?" },
        pictures: [
          { path: kept[0] ?? "", width: 640, height: 480 },
          { path: kept[1] ?? "", width: 320, height: 200 },
        ],
      },
    ]);

    // While it works, the next one waits its turn at the foot, already at its kept file.
    const three = put("2-1.jpg", jpeg);
    const c = named(jpeg, "image/jpeg");
    await window.say(`talk-send 1 2 - ${hex(three)}`);
    const queued = await heard(window.lines, "sent\t1\t2\t");
    expect(queued).toBe("sent\t1\t2\t1\tYour message waits until Pip is done with this.");
    const waiting = { path: keptAt(keptFolder, "times", c), width: 1024, height: 768 };
    // The engine says it holds it: it stands under the running line and says that it waits.
    const waits = "qwaits until this is done\x1eq1 picture\x1es1";
    await eventually(() =>
      expect(chatOf(window.last("chat")).slice(-2)).toMatchObject([
        { role: "doing", text: "Working" },
        { role: "waiting", tail: waits, text: "", pictures: [waiting] },
      ]),
    );
    expect(existsSync(three)).toBe(false);
    // Its turn starts: the engine tells of it, and it stands once, where the engine puts it.
    server.replies("times", "It leans on the old margin.");
    server.takesNext("times");
    await eventually(() => expect(window.last("chat")).toContain("It leans on the old margin."));
    await window.settle();
    expect(his().map(({ text, pictures }) => [text, pictures.length])).toEqual([
      ["Why is this crooked?", 2],
      ["", 1],
    ]);
    expect(his()[1]?.pictures).toEqual([waiting]);
    expect(seen.every(({ there }) => there)).toBe(true);
    expect(server.fetched).toEqual([]);
  } finally {
    window.dispose();
  }
});

test("a draft the engine refused, or never answered for, stays, and nothing is kept of it", async () => {
  const { server, keptFolder, put, open } = await garden();
  const { window, his } = await open();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    const draft = put("1-1.png");
    server.takesPictures = false;
    await window.say(`talk-send 1 1 ${hex("Look")} ${hex(draft)}`);
    expect(await heard(window.lines, "sent\t1\t1\t")).toStartWith("sent\t1\t1\t0\t");
    expect([existsSync(draft), his(), existsSync(keptFolder)]).toEqual([true, [], false]);
    server.takesPictures = true;
    server.answering = false;
    await window.say(`talk-send 1 2 ${hex("Look")} ${hex(draft)}`);
    const unconfirmed = await heard(window.lines, "sent\t1\t2\t");
    expect(unconfirmed).toStartWith("sent\t1\t2\t0\tDelivery unconfirmed");
    expect([existsSync(draft), his()]).toEqual([true, []]);
    server.answering = true;
  } finally {
    window.dispose();
  }
});

test("a job started from home keeps its pictures once its conversation tells of them, and the drafts go then", async () => {
  const { home, server, keptFolder, put, open } = await garden();
  const { window, his } = await open();
  try {
    const draft = put("1-1.png");
    await window.say(`job-new 1 ${hex("Fix the crooked header")} ${hex(draft)}`);
    await heard(window.lines, "chat\t1\t");
    const started = [...server.sessions.keys()].find((id) => id !== "times") ?? "";
    const file = keptAt(keptFolder, started, named(png));
    await eventually(() => expect([existsSync(draft), existsSync(file)]).toEqual([false, true]));
    await window.settle();
    expect(his()).toEqual([
      {
        ...{ role: "user", tail: "q1 picture", text: "Fix the crooked header" },
        pictures: [{ path: file, width: 640, height: 480 }],
      },
    ]);
    // The draft was at hand, so the project was never asked for the picture.
    expect([...server.fetched, ...home.home.fetched]).toEqual([]);
  } finally {
    window.dispose();
  }
});

/**
 * A conversation's lines as the window is told them: who, what words, and each picture's file.
 * Words of his that the engine holds until their turn are `waiting`.
 */
function spoken(line: string) {
  return chatOf(line)
    .filter(({ role }) => ["user", "assistant", "waiting"].includes(role))
    .map(({ role, text, pictures }) => [role, text, ...pictures.map(({ path }) => path)]);
}

test("two messages with the very same words show each its own pictures, whichever came first, and so does a third said live", async () => {
  for (const [first, second] of [
    [png, gif],
    [gif, png],
  ] as const) {
    const kind = (bytes: Buffer) => (bytes === png ? "image/png" : "image/gif");
    const { server, keptFolder, open } = await garden();
    const at = (bytes: Buffer, as: MediaType = kind(bytes)) =>
      keptAt(keptFolder, "times", named(bytes, as));
    server.begins("times", "Try again", undefined, [imageOf(first, kind(first))]);
    server.replies("times", "Still crooked.");
    server.begins("times", "Try again", undefined, [imageOf(second, kind(second))]);
    server.replies("times", "Better.");
    const { window } = await open();
    try {
      await window.say(`job-open 1 ${jobKey("times")}`);
      const before = [
        ["user", "Try again", at(first)],
        ["assistant", "Still crooked."],
        ["user", "Try again", at(second)],
        ["assistant", "Better."],
      ];
      await eventually(() => expect(spoken(window.last("chat"))).toEqual(before));
      // The same words once more while the window looks on, with a third picture.
      server.begins("times", "Try again", undefined, [imageOf(jpeg, "image/jpeg")]);
      const now = [...before, ["user", "Try again", at(jpeg, "image/jpeg")]];
      await eventually(() => expect(spoken(window.last("chat"))).toEqual(now));
      server.replies("times", "There.");
      await eventually(() =>
        expect(spoken(window.last("chat"))).toEqual([...now, ["assistant", "There."]]),
      );
    } finally {
      window.dispose();
    }
  }
});

test("the same words sent again while the first are still on their way: each keeps its own picture and arrives in its own turn", async () => {
  const { server, keptFolder, put, open } = await garden();
  const { window } = await open();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    // A turn runs, so what he sends now waits behind it.
    server.begins("times", "Straighten the header");
    await eventually(() => expect(window.last("chat")).toContain("Straighten the header"));
    const [one, two] = [put("1-1.png"), put("1-2.gif", gif)];
    const [a, b] = [named(png), named(gif, "image/gif")];
    const at = (picture: ImageReference) => keptAt(keptFolder, "times", picture);
    await window.say(`talk-send 1 1 ${hex("Try again")} ${hex(one)}`);
    await heard(window.lines, "sent\t1\t1\t1\t");
    await window.say(`talk-send 1 2 ${hex("Try again")} ${hex(two)}`);
    await heard(window.lines, "sent\t1\t2\t1\t");
    // Both wait at the foot in the order he sent them, each with its own picture.
    const waiting = [
      ["user", "Straighten the header"],
      ["waiting", "Try again", at(a)],
      ["waiting", "Try again", at(b)],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(waiting));
    expect([existsSync(one), existsSync(two)]).toEqual([false, false]);
    // The first one's turn starts. It stands once, where the engine puts it, with its picture;
    // the second, word for word the same, still waits with its own.
    server.replies("times", "Done.");
    server.takesNext("times");
    const firstIn = [
      ["user", "Straighten the header"],
      ["assistant", "Done."],
      ["user", "Try again", at(a)],
      ["waiting", "Try again", at(b)],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(firstIn));
    await window.settle();
    expect(spoken(window.last("chat"))).toEqual(firstIn);
    // Then the second one's turn.
    server.replies("times", "Still crooked.");
    server.takesNext("times");
    const bothIn = [
      ...firstIn.slice(0, 3),
      ["assistant", "Still crooked."],
      ["user", "Try again", at(b)],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(bothIn));
    await window.settle();
    expect(spoken(window.last("chat"))).toEqual(bothIn);
    // Every frame on the way had each "Try again" at most twice, and never one picture for both.
    for (const line of window.lines.filter((one) => one.startsWith("chat\t1\t"))) {
      const again = spoken(line).filter(([, text]) => text === "Try again");
      expect(again.length).toBeLessThanOrEqual(2);
      expect(new Set(again.map(([, , file]) => file)).size).toBe(again.length);
    }
    expect(server.fetched).toEqual([]);
  } finally {
    window.dispose();
  }
});

test("older messages folded away while his words wait change nothing: they wait, arrive once, and every line keeps its pictures", async () => {
  const { server, keptFolder, put, open } = await garden();
  // He said the same words twice before, each time with another picture.
  server.begins("times", "Try again", undefined, [imageOf(gif, "image/gif")]);
  server.replies("times", "Still crooked.");
  server.begins("times", "Try again", undefined, [imageOf(jpeg, "image/jpeg")]);
  server.replies("times", "Closer.");
  const { window } = await open();
  const at = (bytes: Buffer, kind: MediaType = "image/png") =>
    keptAt(keptFolder, "times", named(bytes, kind));
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    server.begins("times", "Measure it");
    await eventually(() => expect(window.last("chat")).toContain("Measure it"));
    // The same words a third time, with a third picture, while a turn runs.
    const draft = put("1-1.png");
    await window.say(`talk-send 1 1 ${hex("Try again")} ${hex(draft)}`);
    await heard(window.lines, "sent\t1\t1\t1\t");
    const whole = [
      ["user", "Try again", at(gif, "image/gif")],
      ["assistant", "Still crooked."],
      ["user", "Try again", at(jpeg, "image/jpeg")],
      ["assistant", "Closer."],
      ["user", "Measure it"],
      ["waiting", "Try again", at(png)],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(whole));
    // The engine folds the first exchange into a summary: every place in the history moves.
    const session = server.sessions.get("times");
    if (!session) throw new Error("No such conversation");
    session.messages.splice(0, 2, {
      role: "user",
      parts: [{ type: "text", text: "Earlier work, summed up." }],
    });
    Object.assign(session, { summaries: [{ index: 0, entryId: "sum-1", kind: "compaction" }] });
    server.event("times", "session.tree", {});
    const folded = [["user", "Earlier work, summed up."], ...whole.slice(2)];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(folded));
    // His words still wait. Their turn starts: they stand once, with their own picture.
    server.replies("times", "It is 4 px off.");
    server.takesNext("times");
    const arrived = [
      ...folded.slice(0, 4),
      ["assistant", "It is 4 px off."],
      ["user", "Try again", at(png)],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(arrived));
    await window.settle();
    expect(spoken(window.last("chat"))).toEqual(arrived);
    expect(existsSync(draft)).toBe(false);
  } finally {
    window.dispose();
  }
});

test("words sent from home to a creature that is busy wait at the foot of its conversation, and arrive once", async () => {
  const home = fakeHome();
  const kept = heldPicks();
  kept.keep({ project: null, projects: {} });
  const { drafts, shelf, keptFolder, put } = desk();
  const window = await openedOn(home, { kept }, drafts, shelf);
  try {
    // Pip is at work in its own conversation, so what he sends from home waits its turn there.
    home.home.begins("pip-home", "Water the ferns");
    await window.settle();
    const draft = put("1-1.gif", gif);
    const file = keptAt(keptFolder, "pip-home", named(gif, "image/gif"));
    await window.say(`job-new 1 ${hex("Try again")} ${hex(draft)}`);
    await heard(window.lines, "chat\t1\t");
    const waiting = [
      ["assistant", "Hello from Pip."],
      ["user", "Water the ferns"],
      ["waiting", "Try again", file],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(waiting));
    await eventually(() => expect(existsSync(draft)).toBe(false));
    home.home.replies("pip-home", "Watered.");
    home.home.takesNext("pip-home");
    const arrived = [
      ...waiting.slice(0, 2),
      ["assistant", "Watered."],
      ["user", "Try again", file],
    ];
    await eventually(() => expect(spoken(window.last("chat"))).toEqual(arrived));
    await window.settle();
    expect(spoken(window.last("chat"))).toEqual(arrived);
    expect(home.home.fetched).toEqual([]);
  } finally {
    window.dispose();
  }
});

test("at the reader's start, drafts nobody sent for seven days go, and nothing else in or near the folder", async () => {
  const { root, folder, drafts, put } = desk();
  const now = Date.now();
  const aged = (path: string, ms: number) => {
    const at = new Date(now - ms);
    utimesSync(path, at, at);
    return path;
  };
  const week = draftsLastMs;
  expect(week).toBe(7 * 24 * 3_600_000);
  mkdirSync(join(folder, "old-folder"));
  const stays = [
    aged(put("fresh.png"), 60_000),
    aged(put("six-days.png"), week - 3_600_000),
    // Names a draft cannot have are not the reader's to take, however old.
    aged(put("two words.png"), 2 * week),
    aged(put(".hidden"), 2 * week),
    aged(put(`${"a".repeat(81)}.png`), 2 * week),
    aged(put("inside.png", png, join(folder, "old-folder")), 2 * week),
    aged(put("outside.png", png, root), 2 * week),
  ];
  const goes = [aged(put("1-1.png"), week + 60_000), aged(put("notes"), 3 * week)];
  await drafts.sweep(now);
  expect(stays.map((path) => existsSync(path))).toEqual(stays.map(() => true));
  expect(goes.map((path) => existsSync(path))).toEqual([false, false]);
  expect(existsSync(join(folder, "old-folder"))).toBe(true);
  // A reader with no drafts folder, or whose folder is not there, sweeps nothing and does not fail.
  await desk().drafts.sweep(now);
  rmSync(folder, { recursive: true });
  await drafts.sweep(now);
});

test("at the reader's start, the kept pictures of conversations no longer listed go, and nothing the reader did not name", async () => {
  const { root, keptFolder, shelf } = desk();
  const [a, b] = [named(png), named(jpeg, "image/jpeg")];
  for (const conversation of ["times", "menu", "gone", "mixed"]) {
    await shelf.keep(conversation, a, png);
    await shelf.keep(conversation, b, jpeg);
  }
  const room = (conversation: string) => join(keptFolder, jobKey(conversation));
  const write = (path: string) => {
    writeFileSync(path, png);
    return path;
  };
  mkdirSync(join(keptFolder, "keep-me"));
  mkdirSync(join(room("mixed"), "deeper"));
  const stays = [
    // What is listed stays whole.
    keptAt(keptFolder, "times", a),
    keptAt(keptFolder, "menu", b),
    // In a folder that goes, a name the reader would not have given stays, and so the folder does.
    write(join(room("mixed"), "notes.txt")),
    write(join(room("mixed"), `${a.id}.bmp`)),
    write(join(room("mixed"), `${a.id.slice(1)}.png`)),
    write(join(room("mixed"), "deeper", `${a.id}.png`)),
    // A folder that is not a conversation's, a file beside the folders, and anything outside.
    write(join(keptFolder, "keep-me", `${a.id}.png`)),
    write(join(keptFolder, `${a.id}.png`)),
    write(join(root, `${a.id}.png`)),
  ];
  const half = write(`${keptAt(keptFolder, "mixed", b)}.part`);
  await shelf.sweep(["times", "menu"]);
  expect(stays.map((path) => existsSync(path))).toEqual(stays.map(() => true));
  expect(existsSync(room("gone"))).toBe(false);
  expect(
    [keptAt(keptFolder, "mixed", a), keptAt(keptFolder, "mixed", b), half].map((path) =>
      existsSync(path),
    ),
  ).toEqual([false, false, false]);
  expect(readdirSync(keptFolder).sort()).toEqual(
    [jobKey("times"), jobKey("menu"), jobKey("mixed"), "keep-me", `${a.id}.png`].sort(),
  );
  // It is done once in a reader's life: a later list that names fewer takes nothing more away.
  await shelf.sweep([]);
  expect(existsSync(keptAt(keptFolder, "times", a))).toBe(true);
  // A reader whose folder is not there, or that keeps nothing, sweeps nothing and does not fail.
  await keptIn(join(root, "nowhere")).sweep([]);
  await noKept.sweep([]);
});

test("the first list of jobs a reader reads is what its kept pictures are swept by, and the sample keeps none from before", async () => {
  const { home, keptFolder, shelf, open } = await garden();
  const a = named(png);
  await shelf.keep("times", a, png);
  await shelf.keep("long-gone", a, png);
  const { window } = await open();
  try {
    await eventually(() => expect(existsSync(join(keptFolder, jobKey("long-gone")))).toBe(false));
    expect(existsSync(keptAt(keptFolder, "times", a))).toBe(true);
    // A conversation that leaves the list later keeps its pictures until the reader starts again.
    await shelf.keep("pip-home", a, png);
    home.home.sessions.delete("pip-home");
    home.tell();
    await window.settle();
    expect(existsSync(keptAt(keptFolder, "pip-home", a))).toBe(true);
  } finally {
    window.dispose();
  }
  const sample = desk();
  await sample.shelf.keep("sample-new-1", a, png);
  const channel = session(
    "",
    () => {},
    undefined,
    undefined,
    { empty: true },
    sample.drafts,
    sample.shelf,
  );
  channel.receive("refresh");
  const emptied = () =>
    expect(existsSync(join(sample.keptFolder, jobKey("sample-new-1")))).toBe(false);
  await eventually(emptied);
  channel.dispose();
});

test("the sample keeps his pictures with his words as a real conversation does", async () => {
  const { drafts, shelf, keptFolder, put } = desk();
  const lines: string[] = [];
  const practice = { empty: true, pace: 0.004 };
  const tell = (line: string) => void lines.push(line);
  const channel = session("", tell, undefined, undefined, practice, drafts, shelf);
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    const draft = put("1-1.png");
    channel.receive(`job-new 1 ${hex("Plan the spring beds")} ${hex(draft)}`);
    await until(lines, (line) => line.startsWith("chat\t1\t"));
    const [first] = chatOf(lastOf(lines, "chat"));
    expect(first).toMatchObject({
      role: "user",
      tail: "q1 picture\x1eqnow",
      text: "Plan the spring beds",
    });
    const [picture] = first?.pictures ?? [];
    expect(picture).toMatchObject({ width: 640, height: 480 });
    expect(picture?.path).toStartWith(join(keptFolder, jobKey("sample-new-1")));
    expect([existsSync(picture?.path ?? ""), existsSync(draft)]).toEqual([true, false]);
  } finally {
    channel.dispose();
  }
});

test("the reader reads one thing more from the engine, a picture by its name, and learns the names from a prompt's answer", async () => {
  const ticket = { url: "http://127.0.0.1:4321/", token: "test-only" };
  const a = named(png);
  const asked: [method: string, url: string, authorization: string | null][] = [];
  const picture = (bytes: Uint8Array, kind = "image/png") =>
    new Response(Uint8Array.from(bytes), { headers: { "content-type": kind } });
  let answer: () => Response = () => picture(png);
  const transport: Fetch = async (url, options = {}) => {
    if (url === `${ticket.url}doc`)
      return Response.json({
        info: {
          title: "keywork",
          version: "0",
          workspace: { identity: "abc" },
          "x-keywork-contract": contractVersion,
        },
      });
    asked.push([options.method ?? "GET", url, new Headers(options.headers).get("authorization")]);
    return answer();
  };
  const connection = await workspaceClients(ticket, "abc", transport);
  const read = connection?.talk.picture;
  const send = connection?.talk.promptWith;
  if (!read || !send) throw new Error("This client reads no pictures");
  expect(await read("call|1", a.id)).toEqual({
    mediaType: "image/png",
    bytes: new Uint8Array(png),
  });
  expect(asked).toEqual([
    ["GET", `${ticket.url}sessions/call%7C1/images/${a.id}`, "Bearer test-only"],
  ]);
  // Only a conversation's own id and a name the engine could have given make a request at all.
  for (const [id, name] of [
    ["s1", a.id.toUpperCase()],
    ["s1", a.id.slice(1)],
    ["s1", `${a.id}/..`],
    ["s1", `../${a.id.slice(3)}`],
    ["s1", `${a.id}?x=1`],
    ["..", a.id],
    ["a/b", a.id],
    ["a?b", a.id],
  ] as const)
    await expect(read(id, name)).rejects.toThrow("Unsupported");
  expect(asked).toHaveLength(1);
  // What the engine has not is no picture; what is no picture, or too large, is refused.
  answer = () =>
    Response.json({ error: "no picture has that id in this session" }, { status: 404 });
  expect(await read("s1", a.id)).toBe("missing");
  for (const wrong of [
    () => Response.json({ error: "internal fault" }, { status: 500 }),
    () => Response.json({ images: [] }),
    () => picture(png, "image/svg+xml"),
    () => picture(new Uint8Array(5 * 1024 * 1024 + 1)),
  ]) {
    answer = wrong;
    await expect(read("s1", a.id)).rejects.toThrow();
  }
  // The answer to a prompt names the pictures it took; names out of shape are not taken from it.
  answer = () => Response.json({ accepted: true, queued: false, images: [a, { ...a, id: "x" }] });
  expect(await send("s1", "Look", [imageOf(png)])).toEqual({ outcome: "started", images: [a] });
  answer = () => Response.json({ error: "no session has that id" }, { status: 404 });
  expect(await send("s1", "Look", [imageOf(png)])).toEqual({ outcome: "missing", images: [] });
});
