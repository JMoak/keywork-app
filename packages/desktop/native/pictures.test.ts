import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Fetch } from "@keywork-app/client";
import { contractVersion } from "@keywork-app/protocol";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import {
  arePictures,
  type Drafts,
  draftsIn,
  type MediaType,
  mediaTypeOf,
  mostBytes,
  noDrafts,
  type PromptImage,
  picturePath,
  pictureRefusals,
  pictureWords,
} from "./pictures.ts";
import { keptIn } from "./pictures-kept.ts";
import { workspaceClients } from "./source.ts";
import { makeTalk } from "./talk.ts";
import { eventually, heard, hex, lastOf, openedOn, until } from "./testing.ts";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const gif = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const webp = Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8 ", "latin1");
const image = (bytes: Buffer, mediaType: MediaType = "image/png"): PromptImage => ({
  mediaType,
  data: bytes.toString("base64"),
});

const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/**
 * A drafts folder of a window's, among the temporary files, a way to put a file in it, and beside
 * it the folder the reader keeps sent pictures in.
 */
function desk() {
  const root = mkdtempSync(join(tmpdir(), "stead-drafts-"));
  made.push(root);
  const folder = join(root, "native-drafts");
  mkdirSync(folder);
  const drafts = draftsIn(folder);
  const shelf = keptIn(join(root, "native-pictures"));
  const put = (name: string, bytes: Uint8Array | string = png, under = folder) => {
    const path = join(under, name);
    writeFileSync(path, bytes);
    return path;
  };
  return { root, folder, drafts, shelf, put };
}

/** The lines of a `chat` line, each as its role, its tail and its words. */
function said(line: string) {
  const [, , , , count, ...fields] = line.split("\t");
  return Array.from({ length: Number(count) }, (_, i) => fields.slice(i * 3, i * 3 + 3));
}

test("a line names his words and then each picture, and a line without pictures reads as before", () => {
  const heard: unknown[][] = [];
  const talk = makeTalk(() => ({
    send: (...given) => void heard.push(given),
    answer() {},
    reply() {},
    write() {},
    stop() {},
    change() {},
    run() {},
    dispose() {},
  }));
  const [one, two] = ["C:\\Stead\\native-drafts\\1-1.png", "/home/keeper/drafts/2 ö.png"];
  talk.receive(`job-open 4 ${"a1".repeat(32)}`);
  for (const line of [
    "talk-send 4 1 6869",
    `talk-send 4 2 6869 ${hex(one)} ${hex(two)}`,
    `talk-send 4 3 - ${hex(one)}`,
    "talk-send 4 4 -",
    `talk-send 4 5 zz ${hex(one)}`,
    `talk-send 4 6 6869 zz ${hex("a\tb.png")} ${hex(one).toUpperCase()} ${"61".repeat(1001)}`,
    `talk-send 4 7 6869 ${Array.from({ length: 9 }, () => hex(one)).join(" ")}`,
    // One made too long to be anybody's draft reaches nothing at all.
    `talk-send 4 8 6869 ${Array.from({ length: 45 }, () => "61".repeat(1000)).join(" ")}`,
  ])
    talk.receive(line);
  expect(heard).toEqual([
    [1, "hi"],
    [2, "hi", [one, two]],
    [3, "", [one]],
    [4, undefined],
    [5, undefined, [one]],
    [6, "hi", [undefined, undefined, undefined, undefined]],
    [7, "hi", Array.from({ length: 9 }, () => one)],
  ]);
  expect(picturePath(hex(two))).toBe(two);
  expect([picturePath(""), picturePath("6"), picturePath("00"), picturePath("ff")]).toEqual([
    ...[undefined, undefined, undefined, undefined],
  ]);
  talk.dispose();
});

test("a picture is known by its first bytes, never by its name", async () => {
  const { drafts, put } = desk();
  const paths = [
    put("1-1.png", png),
    put("shot.png", jpeg),
    put("moving", gif),
    put("photo.jpg", webp),
  ];
  const read = await drafts.read(paths);
  if (typeof read === "string") throw new Error(read);
  expect(read.images).toEqual([
    image(png),
    image(jpeg, "image/jpeg"),
    image(gif, "image/gif"),
    image(webp, "image/webp"),
  ]);
  expect(arePictures(read.images)).toBe(true);
  for (const other of ["BM\x00\x00", "<svg/>", "RIFF\x1a\x00\x00\x00WAVE", "GIF90a", "\xff\xd8"])
    expect(mediaTypeOf(Buffer.from(other, "latin1"))).toBeUndefined();
  // Reading them takes nothing away; that waits until the engine has the message.
  expect(paths.every((path) => existsSync(path))).toBe(true);
  await read.clear();
  expect(paths.some((path) => existsSync(path))).toBe(false);
  // The same file named twice goes twice, and is taken away once.
  const twice = put("again.png");
  const both = await drafts.read([twice, twice]);
  if (typeof both === "string") throw new Error(both);
  expect(both.images).toHaveLength(2);
  await both.clear();
  expect([pictureWords(1), pictureWords(2)]).toEqual(["1 picture", "2 pictures"]);
});

test("each check that fails says one plain sentence, and nothing is read for sending", async () => {
  const { root, folder, drafts, put } = desk();
  const good = put("good.png");
  mkdirSync(join(folder, "deeper"));
  mkdirSync(join(folder, "folder.png"));
  const refused = async (...paths: (string | undefined)[]) => {
    const read = await drafts.read([good, ...paths]);
    return typeof read === "string" ? read : "read";
  };
  expect(await refused()).toBe("read");
  const { many, large, kind, elsewhere, gone, nowhere } = pictureRefusals;
  expect(await refused(...Array.from({ length: 8 }, () => good))).toBe(many);
  expect(many).toBe("A message takes 8 pictures at most.");
  expect(await refused(put("big.png", Buffer.concat([png, Buffer.alloc(mostBytes)])))).toBe(large);
  expect(large).toBe("That picture is larger than 5 MB.");
  for (const not of [
    put("notes.png", "Dear garden,"),
    put("empty.png", ""),
    `${folder}/folder.png`,
  ])
    expect(await refused(not)).toBe(kind);
  expect(kind).toBe("That file is not a picture Stead can send.");
  for (const away of [
    put("outside.png", png, root),
    put("under.png", png, join(folder, "deeper")),
    put("two words.png"),
    put(".hidden"),
    join(folder, "..", "native-drafts", "..", "outside.png"),
    "good.png",
    undefined,
  ])
    expect(await refused(away)).toBe(elsewhere);
  expect(elsewhere).toBe("That picture is not among this window's drafts.");
  expect(await refused(join(folder, "never.png"))).toBe(gone);
  expect(gone).toBe("That picture is no longer there. Paste it again.");
  // Exactly five megabytes is not larger than five.
  const most = put("most.png", Buffer.concat([png, Buffer.alloc(mostBytes - png.length)]));
  expect(await refused(most)).toBe("read");
  // A reader that was given no folder sends words alone.
  expect(await noDrafts.read([good])).toBe(nowhere);
  expect(await noDrafts.read([])).toMatchObject({ images: [] });
  expect(await noDrafts.folder()).toBe("");
  expect(existsSync(good)).toBe(true);
});

test("the window is told where its drafts go, and the folder is made for it", async () => {
  const { root } = desk();
  const folder = join(root, "data", "native-drafts");
  const lines: string[] = [];
  const told = (drafts?: Drafts) => {
    const channel = session("", (line) => lines.push(line), undefined, undefined, {}, drafts);
    channel.receive("drafts");
    channel.receive("drafts now");
    return channel;
  };
  const here = told(draftsIn(folder));
  const none = told();
  try {
    // A sample says after its folder where it wrote its own three pictures, for its stills.
    const said = await until(lines, (line) => line.startsWith(`drafts\t${folder}`));
    const [, where, ...ready] = said.split("\t");
    expect(where).toBe(folder);
    expect(ready.map((path) => path.split(/[\\/]/).at(-1))).toEqual([
      "wide.png",
      "tall.png",
      "sketch.png",
    ]);
    for (const path of ready) {
      expect(existsSync(path)).toBe(true);
      // Beside the drafts and never among them: a draft is only what he attached.
      expect(path.startsWith(folder)).toBe(false);
    }
    await until(lines, (line) => line === "drafts\t");
    expect(existsSync(folder)).toBe(true);
    expect(lines.filter((line) => line.startsWith("drafts\t"))).toHaveLength(2);
  } finally {
    here.dispose();
    none.dispose();
  }
});

type Window = Awaited<ReturnType<typeof openedOn>>;

/**
 * Ways to say something in a window and wait for the reader's answer to that very thing, however
 * long its files take: words in the open job, and words from home that become a job or a notice.
 */
function saying(window: Window) {
  return {
    async send(serial: number, rest: string) {
      await window.say(`talk-send 1 ${serial} ${rest}`);
      await heard(window.lines, `sent\t1\t${serial}\t`);
      await window.settle();
    },
    async start(turn: number, rest: string) {
      await window.say(`job-new ${turn} ${rest}`);
      await eventually(() => {
        const answers = [`notice\t${turn}\t`, `chat\t${turn}\t`];
        if (!window.lines.some((line) => answers.some((answer) => line.startsWith(answer))))
          throw new Error("No answer yet");
      });
      await window.settle();
    },
  };
}

/** A job of Pip's in the garden, open in a window that keeps drafts. */
async function opened() {
  const home = fakeHome();
  const { garden } = home;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const { drafts, shelf, put, folder, root } = desk();
  const window = await openedOn(home, { kept }, drafts, shelf);
  const open = () => window.say(`job-open 1 ${jobKey("times")}`);
  const prompts = () => garden.acts.filter(([act]) => act === "POST /sessions/times/prompt");
  return { home, garden, window, put, folder, root, open, prompts, ...saying(window) };
}

test("pictures go out with his words, stand beside them at once, and their files go once the engine has them", async () => {
  const { garden, window, put, open, prompts, send } = await opened();
  try {
    await open();
    const [one, two] = [put("1-1.png"), put("1-2.jpg", jpeg)];
    const mark = window.lines.length;
    await send(1, `${hex("Why is this crooked?")} ${hex(one)} ${hex(two)}`);
    expect(prompts()).toEqual([
      [
        "POST /sessions/times/prompt",
        {
          text: "Why is this crooked?",
          behavior: "queue",
          images: [image(png), image(jpeg, "image/jpeg")],
        },
      ],
    ]);
    expect(window.last("sent")).toBe("sent\t1\t1\t1\t");
    await eventually(() => expect([existsSync(one), existsSync(two)]).toEqual([false, false]));
    // On its way at once: his words with their pictures come before anything is sent.
    const after = window.lines.slice(mark);
    const first = after.findIndex((line) => line.startsWith("chat\t1\t"));
    expect(said(after[first] ?? "").at(-1)).toEqual([
      "user",
      "q2 pictures",
      "Why is this crooked?",
    ]);
    expect(first).toBeLessThan(after.findIndex((line) => line.startsWith("sent\t")));
    // Once the engine tells of them itself they stand where it puts them, once, pictures and all.
    await eventually(() => {
      const told = said(window.last("chat")).filter(([role]) => role === "user");
      expect(told).toEqual([["user", "q2 pictures", "Why is this crooked?"]]);
      expect(window.last("chat")).toContain("\tdoing\t");
    });

    // While it works the next one waits, and the line by the message box says so in plain words.
    const alone = put("2-1.png");
    await send(2, `- ${hex(alone)}`);
    expect(prompts().at(-1)?.[1]).toEqual({ text: "", behavior: "queue", images: [image(png)] });
    expect(window.last("sent")).toBe(
      "sent\t1\t2\t1\tYour message waits until Pip is done with this.",
    );
    await eventually(() => expect(existsSync(alone)).toBe(false));
    // The engine says it holds it: it stands under the running line, marked as waiting, with
    // its picture and the number it is taken back by.
    await eventually(() =>
      expect(said(window.last("chat")).slice(-2)).toEqual([
        ["doing", expect.stringMatching(/^q\d+ s$/), "Working"],
        ["waiting", "qwaits until this is done\x1eq1 picture\x1es1", ""],
      ]),
    );
    // A message without pictures goes as it always did.
    garden.replies("times", "It leans on the old margin.");
    await send(3, `${hex("Thanks")}`);
    expect(prompts().at(-1)?.[1]).toEqual({ text: "Thanks", behavior: "queue" });
  } finally {
    window.dispose();
  }
});

test("a picture that fails its check sends nothing, says why, and stays for another try", async () => {
  const { garden, window, put, root, open, prompts, send } = await opened();
  try {
    await open();
    const good = put("good.png");
    const words = hex("Look at this");
    const refusals = [
      [put("big.png", Buffer.concat([png, Buffer.alloc(mostBytes)])), pictureRefusals.large],
      [put("notes.png", "Dear garden,"), pictureRefusals.kind],
      [put("outside.png", png, root), pictureRefusals.elsewhere],
      [join(root, "native-drafts", "never.png"), pictureRefusals.gone],
    ] as const;
    let serial = 0;
    for (const [path, why] of refusals) {
      await send(++serial, `${words} ${hex(good)} ${hex(path)}`);
      expect(window.last("sent")).toBe(`sent\t1\t${serial}\t0\t${why}`);
    }
    const nine = Array.from({ length: 9 }, () => hex(good)).join(" ");
    await send(++serial, `${words} ${nine}`);
    expect(window.last("sent")).toBe(`sent\t1\t${serial}\t0\t${pictureRefusals.many}`);
    await send(++serial, `${words} zz`);
    expect(window.last("sent")).toBe(`sent\t1\t${serial}\t0\t${pictureRefusals.elsewhere}`);
    // Neither words nor pictures: there is nothing to send.
    await send(++serial, `zz ${hex(good)}`);
    expect(window.last("sent")).toBe(
      `sent\t1\t${serial}\t0\tNot sent. Check the conversation and draft.`,
    );
    expect(prompts()).toEqual([]);
    expect(existsSync(good)).toBe(true);
    expect(refusals.slice(0, 3).every(([path]) => existsSync(path))).toBe(true);
    // His words went back to the box, so they no longer stand in the conversation.
    expect(window.last("chat")).not.toContain("Look at this");

    // An engine that refuses leaves the files too: he can try again.
    garden.takesPictures = false;
    await send(++serial, `${words} ${hex(good)}`);
    expect(window.last("sent")).toBe(`sent\t1\t${serial}\t0\t${pictureRefusals.declined}`);
    expect(pictureRefusals.declined).toBe(
      "Stead's engine did not take the pictures. Nothing sent.",
    );
    expect(existsSync(good)).toBe(true);
    expect(window.last("chat")).not.toContain("Look at this");
    garden.takesPictures = true;
    // A model that takes no pictures is said in the engine's own sentence, which he can act on.
    garden.modelTakesNone =
      "house/small takes no pictures here, so nothing was sent; send the message without them, or choose a model that takes pictures.";
    await send(++serial, `${words} ${hex(good)}`);
    expect(window.last("sent")).toBe(`sent\t1\t${serial}\t0\t${garden.modelTakesNone}`);
    expect(existsSync(good)).toBe(true);
    garden.modelTakesNone = undefined;
    // So does an answer that never came: nobody knows whether it went, and he may send again.
    garden.answering = false;
    await send(++serial, `${words} ${hex(good)}`);
    expect(window.last("sent")).toBe(
      `sent\t1\t${serial}\t0\tDelivery unconfirmed. Check the conversation before sending again.`,
    );
    expect(existsSync(good)).toBe(true);
    expect(window.last("chat")).not.toContain("Look at this");
    garden.answering = true;
    await send(++serial, `${words} ${hex(good)}`);
    expect(window.last("sent")).toBe(`sent\t1\t${serial}\t1\t`);
    await eventually(() => expect(existsSync(good)).toBe(false));
  } finally {
    window.dispose();
  }
});

test("a job started from home takes its pictures along, and one that fails its check starts nothing", async () => {
  const { home, window, put, root, start } = await opened();
  try {
    const stray = put("outside.png", png, root);
    await start(1, `${hex("Fix the crooked header")} ${hex(stray)}`);
    expect(window.last("notice")).toBe(`notice\t1\t${pictureRefusals.elsewhere}`);
    const text = put("notes.png", "Dear garden,");
    await start(2, `${hex("Fix the crooked header")} ${hex(text)}`);
    expect(window.last("notice")).toBe(`notice\t2\t${pictureRefusals.kind}`);
    expect(home.home.acts).toEqual([]);
    expect([existsSync(stray), existsSync(text)]).toEqual([true, true]);

    // An engine that refuses says so in its own words, and the file stays.
    const shot = put("3-1.png");
    home.home.takesPictures = false;
    await start(3, `${hex("Fix the crooked header")} ${hex(shot)}`);
    expect(window.last("notice")).toBe("notice\t3\tthe body is not { text, behavior? }.");
    expect(existsSync(shot)).toBe(true);
    home.home.takesPictures = true;
    await start(4, `${hex("Fix the crooked header")} ${hex(shot)}`);
    const begun = home.home.acts.findLast(([act]) => act.endsWith("/threads"))?.[1];
    expect(begun).toMatchObject({ text: "Fix the crooked header", images: [image(png)] });
    await eventually(() => expect(existsSync(shot)).toBe(false));
    expect(window.last("job").split("\t").slice(1, 5)).toEqual([
      ...["4", expect.any(String), "Fix the crooked header", "garden"],
    ]);
    // The job opens on his words, and they say what went with them.
    expect(said(window.last("chat"))[0]).toEqual(["user", "q1 picture", "Fix the crooked header"]);

    // Pictures alone start a job too, and name it until the engine does.
    await window.say("home 5");
    const alone = [put("6-1.png"), put("6-2.png")];
    await start(6, `- ${alone.map(hex).join(" ")}`);
    const last = home.home.acts.findLast(([act]) => act.endsWith("/threads"))?.[1];
    expect(last).toMatchObject({ text: "", images: [image(png), image(png)] });
    const named = window.lines.find((line) => line.startsWith("job\t6\t"));
    expect(named?.split("\t")[3]).toBe("2 pictures");
    await eventually(() => expect(alone.some((path) => existsSync(path))).toBe(false));
    // Without pictures, words are needed as before.
    await window.say("home 7");
    await start(8, "-");
    expect(window.last("notice")).toBe("notice\t8\tNot sent. Write what needs doing first.");
  } finally {
    window.dispose();
  }
});

test("without a project the pictures go to the creature at home with the words", async () => {
  const home = fakeHome();
  const kept = heldPicks();
  kept.keep({ project: null, projects: {} });
  const { drafts, shelf, put } = desk();
  const window = await openedOn(home, { kept }, drafts, shelf);
  const { start } = saying(window);
  try {
    const shot = put("1-1.webp", webp);
    await start(1, `${hex("What is this?")} ${hex(shot)}`);
    expect(home.home.acts.at(-1)).toEqual([
      "POST /sessions/pip-home/prompt",
      { text: "What is this?", behavior: "queue", images: [image(webp, "image/webp")] },
    ]);
    await eventually(() => expect(existsSync(shot)).toBe(false));
    expect(said(window.last("chat")).find(([role]) => role === "user")).toEqual([
      "user",
      "q1 picture",
      "What is this?",
    ]);
  } finally {
    window.dispose();
  }
});

test("only whole pictures pass the list of allowed acts, on the two routes that take them", async () => {
  const ticket = { url: "http://127.0.0.1:4321/", token: "test-only" };
  const posts: [string, unknown][] = [];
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
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-only");
    posts.push([url, JSON.parse(String(options.body))]);
    return Response.json(url.endsWith("/threads") ? { session: {} } : { queued: true });
  };
  const connection = await workspaceClients(ticket, "abc", transport);
  if (!connection) throw new Error("Workspace refused");
  const { talk, setup, client } = connection;
  const send = talk.promptWith;
  if (!send) throw new Error("This client sends no pictures");
  const good = image(png);
  const start = { requestId: "r1", text: "Close on Mondays" };
  const eight = Array.from({ length: 8 }, () => good);
  const big = (bytes: number) => image(Buffer.concat([png, Buffer.alloc(bytes - png.length)]));
  for (const bad of [
    [...eight, good],
    [{ ...good, mediaType: "image/bmp" }],
    [{ ...good, mediaType: "image/svg+xml" }],
    [{ ...good, name: "shot.png" }],
    [{ data: good.data }],
    [{ mediaType: "image/png" }],
    [{ ...good, data: "" }],
    [{ ...good, data: `data:image/png;base64,${good.data}` }],
    [{ ...good, data: "not base64!!" }],
    [{ ...good, data: good.data.slice(0, -1) }],
    [{ ...good, data: [good.data] }],
    [big(mostBytes + 1)],
    [good, null],
    "pictures",
    { 0: good, length: 1 },
  ]) {
    const images = bad as never;
    // Words do not excuse pictures out of shape.
    await expect(send("s1", "hi", images)).rejects.toThrow("Unsupported");
    await expect(
      setup.startCreatureProjectThread("pip", "garden-id", { ...start, images }),
    ).rejects.toThrow("Unsupported");
  }
  await expect(send("s1", "", [])).rejects.toThrow("Unsupported");
  await expect(send("..", "hi", [good])).rejects.toThrow("Unsupported");
  await expect(
    setup.startCreatureProjectThread("pip", "garden-id", { ...start, text: "", images: [] }),
  ).rejects.toThrow("Unsupported");
  await expect(
    setup.startCreatureProjectThread("pip", "garden-id", { ...start, pictures: [good] } as never),
  ).rejects.toThrow("Unsupported");
  // The list takes pictures on these two routes and nowhere else, and his words the two ways the
  // window sends them and no third.
  await expect(talk.prompt("s1", "hi", "now" as never)).rejects.toThrow("Unsupported");
  await expect(client.prompt("s1", "hi", "queue")).rejects.toThrow("Read only");
  expect(posts).toEqual([]);

  // This engine's answer names no picture, so none is told.
  const queued = { outcome: "queued", images: [] } as const;
  expect(await send("s1", "hi", [good])).toEqual(queued);
  expect(await send("s1", "", eight)).toEqual(queued);
  expect(await send("s1", " ", [big(mostBytes)])).toEqual(queued);
  await setup.startCreatureProjectThread("pip", "garden-id", { ...start, images: [good] });
  await setup.startCreatureProjectThread("pip", "garden-id", { ...start, text: "", images: eight });
  await setup.startCreatureProjectThread("pip", "garden-id", start);
  const prompt = `${ticket.url}sessions/s1/prompt`;
  const threads = `${ticket.url}creatures/pip/projects/garden-id/threads`;
  expect(posts.map(([url]) => url)).toEqual([prompt, prompt, prompt, threads, threads, threads]);
  expect(posts.map(([, body]) => body).filter((_, at) => at !== 2)).toEqual([
    { text: "hi", behavior: "queue", images: [good] },
    { text: "", behavior: "queue", images: eight },
    { ...start, images: [good] },
    { ...start, text: "", images: eight },
    start,
  ]);
});

test("the sample reads and checks his pictures as real ones, and then sends nothing anywhere", async () => {
  const { drafts, shelf, put } = desk();
  const lines: string[] = [];
  const practice = { empty: true, pace: 0.004 };
  const tell = (line: string) => void lines.push(line);
  const channel = session("", tell, undefined, undefined, practice, drafts, shelf);
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    const not = put("notes.png", "Dear garden,");
    channel.receive(`job-new 1 ${hex("Plan the spring beds")} ${hex(not)}`);
    await until(lines, (line) => line === `notice\t1\t${pictureRefusals.kind}`);
    const [one, two] = [put("1-1.png"), put("1-2.gif", gif)];
    channel.receive(`job-new 2 - ${hex(one)} ${hex(two)}`);
    await until(lines, (line) => line.startsWith("chat\t2\t"));
    expect(lastOf(lines, "job").split("\t")[3]).toBe("2 pictures");
    expect(said(lastOf(lines, "chat"))[0]).toEqual(["user", "q2 pictures\x1eqnow", ""]);
    expect([existsSync(one), existsSync(two), existsSync(not)]).toEqual([false, false, true]);
    // The sample answers one message at a time; once it has, the next one goes with its picture.
    await until(lines, (line) => line.startsWith("replied\t2"));
    await Bun.sleep(30);
    const mark = lines.length;
    const big = put("big.png", Buffer.concat([png, Buffer.alloc(mostBytes)]));
    channel.receive(`talk-send 2 1 ${hex("And this one?")} ${hex(big)}`);
    await until(lines, (line) => line === `sent\t2\t1\t0\t${pictureRefusals.large}`);
    const shot = put("2-1.png");
    channel.receive(`talk-send 2 2 ${hex("And this one?")} ${hex(shot)}`);
    await until(lines, (line) => line.startsWith("sent\t2\t2\t1\t"));
    const mine = lines
      .slice(mark)
      .findLast((line) => line.startsWith("chat\t2\t") && line.includes("And this one?"));
    expect(said(mine ?? "").filter(([role]) => role === "user")).toEqual([
      ["user", "q2 pictures\x1eqnow", ""],
      ["user", "q1 picture\x1eqnow", "And this one?"],
    ]);
    expect([existsSync(shot), existsSync(big)]).toEqual([false, true]);
  } finally {
    channel.dispose();
  }
});
