// What the reader's tests share: a `jobs` line read as the window reads it, and an engine that
// answers from memory.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EventStreamOptions } from "@keywork-app/client";
import type { FeedItem, JobKind } from "@keywork-app/protocol";
import { townStage } from "./blocks.ts";
import { session } from "./bridge.ts";
import { createDoings, type Doings } from "./doings.ts";
import type { FakeHome } from "./fake-home.ts";
import { jobFields } from "./jobs.ts";
import {
  type Drafts,
  draftsFolderName,
  draftsIn,
  type MediaType,
  type PromptImage,
} from "./pictures.ts";
import { type Kept, keptFolderName, keptIn } from "./pictures-kept.ts";
import { sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
import type { TalkClient } from "./talk.ts";

const names = [
  "key",
  "project",
  "title",
  "creature",
  "short",
  "state",
  "age",
  "needs",
  "group",
  "list",
  "place",
  "where",
] as const;
type Row = Record<(typeof names)[number], string>;

/** The rows of a `jobs` line, each as its fields; it throws when they do not come out even. */
export function rowsOf(line: string) {
  const [kind = "", revision = "", total = "", empty = "", count = "", ...fields] =
    line.split("\t");
  if (kind !== "jobs" || fields.length !== Number(count) * jobFields)
    throw new Error(`Not a whole jobs line: ${line}`);
  const rows = Array.from({ length: Number(count) }, (_, i) => {
    const row = fields.slice(i * jobFields, (i + 1) * jobFields);
    return Object.fromEntries(names.map((name, at) => [name, row[at]])) as Row;
  });
  return { revision, total, empty, rows };
}

/** The rows of a `choices` line; `place` is what taking one sends back. */
export function choicesOf(line: string) {
  const [, , , , , ...fields] = line.split("\t");
  return Array.from({ length: fields.length / 6 }, (_, i) => {
    const [group = "", place = "", name = "", note = "", tag = "", on = ""] = fields.slice(i * 6);
    return { group, place, name, note, tag, on };
  });
}

/**
 * A clock for the sample that a test steps by hand. Nothing the sample waits for happens until the
 * test lets that much of the sample's own time pass, and then it happens in the order and at the
 * moments it was due, so a test finds the sample at exactly the step it asks for, however slow the
 * machine is. Give `clock` to the sample as its `Practice.clock`.
 */
export function handClock() {
  let now = 0;
  let made = 0;
  const due: { at: number; made: number; then: () => void }[] = [];
  return {
    clock(ms: number, then: () => void) {
      const wait = { at: now + ms, made: made++, then };
      due.push(wait);
      return () => {
        const place = due.indexOf(wait);
        if (place >= 0) due.splice(place, 1);
      };
    },
    /** Lets `ms` of the sample's time pass: all that is due within it happens, in its order. */
    pass(ms: number) {
      const until = now + ms;
      for (;;) {
        due.sort((a, b) => a.at - b.at || a.made - b.made);
        const [next] = due;
        if (!next || next.at > until) break;
        due.shift();
        now = next.at;
        next.then();
      }
      now = until;
    },
    /** How many waits are still to come. */
    ahead: () => due.length,
  };
}

/** The last line of one kind the reader sent. */
export function lastOf(lines: readonly string[], kind: string) {
  return lines.findLast((line) => line.startsWith(`${kind}\t`)) ?? "";
}

/** Waits for a line the reader is about to send. */
export async function until(lines: readonly string[], holds: (line: string) => boolean) {
  for (let wait = 0; wait < 400; wait++) {
    const line = lines.find(holds);
    if (line !== undefined) return line;
    await Bun.sleep(2);
  }
  throw new Error("The line never came");
}

/**
 * Waits until what is expected holds, for what happens by itself a moment after a line is given:
 * a file read, a picture fetched. It fails with the last reason if that never comes.
 */
export async function eventually<T>(holds: () => T, patienceMs = 5_000): Promise<T> {
  const until = Date.now() + patienceMs;
  for (;;) {
    try {
      return holds();
    } catch (error) {
      if (Date.now() > until) throw error;
      await Bun.sleep(4);
    }
  }
}

/** Waits for a line that begins so, however long the reader takes over it. */
export function heard(lines: readonly string[], beginning: string) {
  return eventually(() => {
    const line = lines.findLast((one) => one.startsWith(beginning));
    if (line === undefined) throw new Error(`The line never came: ${JSON.stringify(beginning)}`);
    return line;
  });
}

/** The window opened on a home in memory; `say` gives an act and lets everything it sets off settle. */
export async function openedOn(
  home: FakeHome,
  more: Partial<Snapshot> = {},
  drafts?: Drafts,
  kept?: Kept,
  /** What finds his editors; without it nothing of a job leaves the window. */
  outside?: Parameters<typeof session>[7],
) {
  const lines: string[] = [];
  let doings: Doings | undefined;
  const channel = session(
    undefined,
    (line) => lines.push(line),
    () => home.snapshot(more),
    (people, snapshot, heard) => {
      doings = heard;
      return townStage(people, snapshot, heard);
    },
    undefined,
    drafts,
    kept,
    outside,
  );
  const settle = async () => {
    let count: number;
    do {
      count = lines.length;
      await Bun.sleep(8);
    } while (lines.length !== count);
  };
  const say = async (act: string) => {
    channel.receive(act);
    await settle();
  };
  await say("refresh");
  const last = (kind: string) => lastOf(lines, kind);
  return {
    ...channel,
    ...{ lines, say, settle, last },
    rows: () => rowsOf(last("jobs")).rows,
    /** What the town has heard of its creatures. */
    doings: () => doings ?? createDoings(),
    /** What stands on the pickers, each as its words. */
    picks: () => {
      const [, , , ...fields] = last("controls").split("\t");
      const at = (from: number) => fields.slice(from, from + 4);
      return Array.from({ length: fields.length / 4 }, (_, i) =>
        at(i * 4)
          .slice(0, 3)
          .join("|"),
      );
    },
    /** Opens a picker and gives its rows as group, name, note, tag and whether it is chosen. */
    async list(picker: string) {
      const turn = last("controls").split("\t")[1];
      await say(`choose ${turn} ${picker} open -`);
      return choicesOf(last("choices")).map(({ group, name, note, tag, on }) =>
        [group, name, note, tag, on].join("|"),
      );
    },
    async take(picker: string, row: number) {
      const turn = last("controls").split("\t")[1];
      await say(`choose ${turn} ${picker} open -`);
      const choice = choicesOf(last("choices"))[row];
      if (!choice) throw new Error(`No row ${row} in ${picker}`);
      await say(`choose ${turn} ${picker} take ${choice.place}`);
    },
  };
}

export const hex = (words: string) => Buffer.from(words).toString("hex");

/** One creature, Pip, with a conversation of its own and a thread, served from memory. */
export function garden() {
  const pip = { name: "Pip", slug: "pip", conversation: "pip-secret", skin: "newfie" };
  const thread = {
    id: "thread-secret",
    title: "Show the times",
    state: "back",
    lastActivityAt: "2026-12-22T09:00:00.000Z",
  };
  const calls: unknown[][] = [];
  const listening = new Map<string, EventStreamOptions>();
  const over = Promise.withResolvers<void>();
  const history = (id: string) => ({
    id,
    asOf: 3,
    model: "claude/opus-5-6",
    effort: "high",
    messages: [{ role: "assistant", parts: [{ type: "text", text: `Hello from ${id}` }] }],
  });
  const answers = {
    changes: { files: [{ path: "src/a.ts", added: 2, deleted: 1 }] } as unknown,
    changedFile: { path: "src/a.ts", before: "a\n", after: "b\nc\n", truncated: false } as unknown,
    models: {
      generatedAt: "",
      nodes: [],
      market: [
        {
          kind: "claude",
          health: { state: "up" },
          models: [{ id: "opus-5-6" }, { id: "haiku-4-5" }],
        },
        { kind: "gone", health: { state: "down" }, models: [{ id: "never" }] },
      ],
    } as unknown,
    prompt: "started" as unknown,
  };
  const talk = {
    creatures: async () => [pip],
    creature: async () => ({ ...pip, threads: [thread] }),
    session: async (id: string) => history(id),
    asks: async () => [],
    answerAsk: async () => "settled",
    async *events(options?: EventStreamOptions) {
      if (options?.session) listening.set(options.session, options);
      options?.onOpen?.();
      await over.promise;
      yield* [];
    },
    changes: async () => answers.changes,
    changedFile: async (...given: unknown[]) => {
      calls.push(["changedFile", ...given]);
      return answers.changedFile;
    },
    models: async () => answers.models,
    prompt: async (...given: unknown[]) => {
      calls.push(["prompt", ...given]);
      return answers.prompt;
    },
    abort: async (...given: unknown[]) => {
      calls.push(["abort", ...given]);
      return "aborted";
    },
    setModel: async (...given: unknown[]) => {
      calls.push(["setModel", ...given]);
      return {};
    },
    setEffort: async (...given: unknown[]) => {
      calls.push(["setEffort", ...given]);
      return {};
    },
  } as unknown as TalkClient;
  return { pip, thread, talk, calls, listening, answers, over, item };

  /** A feed row of Pip's, in one of its conversations. */
  function item(more: Partial<FeedItem> = {}): FeedItem {
    const [base] = sampleSnapshot(1, false, false).items;
    if (!base) throw new Error("Missing sample row");
    return { ...base, creature: "pip", session: pip.conversation, ...more };
  }
}

/** The home of `garden`: it lists Pip's two conversations, standing as `items` says at the time. */
export function withTalk(talk: TalkClient, items: () => readonly FeedItem[]): Snapshot {
  const row = (session: string, kind: JobKind, title: string) => {
    const state = items().find((item) => item.session === session)?.state;
    const at = "2026-12-22T09:00:00.000Z";
    return {
      ...{ session, kind, title, project: null, creature: "pip", directory: "/home/pip" },
      ...{ createdAt: at, lastActivityAt: at, working: state === "working" },
      waiting: { asks: state === "needs-you" ? 1 : 0, tools: [] },
    };
  };
  const work = {
    jobs: async () => ({
      jobs: [
        row("pip-secret", "conversation", "Pip"),
        row("thread-secret", "thread", "Show the times"),
      ],
      projects: [],
    }),
    models: async () => ({ generatedAt: "", nodes: [], market: [], agents: [] }),
  };
  return { ...sampleSnapshot(1, false, false), items: items(), talk, work };
}

const be = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, at) => (value >>> (8 * (bytes - 1 - at))) & 0xff);
const le = (value: number, bytes: number) => be(value, bytes).reverse();
const latin = (words: string) => [...Buffer.from(words, "latin1")];

/** The beginnings of four small pictures, one of each kind, each saying how large it is. */
export const samplePictures = {
  /** 640 by 480. */
  png: Buffer.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...[...be(13, 4), ...latin("IHDR"), ...be(640, 4), ...be(480, 4), 8, 6, 0, 0, 0, 1, 2, 3, 4],
  ]),
  /** 1024 by 768, said after a note and a filling byte, as cameras write it. */
  jpeg: Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xe0, ...be(16, 2), ...latin("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    ...[0xff, 0xe1, ...be(6, 2), ...latin("Exif"), 0xff],
    ...[
      0xff,
      0xc0,
      ...be(17, 2),
      8,
      ...be(768, 2),
      ...be(1024, 2),
      3,
      1,
      0x22,
      0,
      2,
      0x11,
      1,
      3,
      0x11,
      1,
    ],
  ]),
  /** 320 by 200. */
  gif: Buffer.from([...latin("GIF89a"), ...le(320, 2), ...le(200, 2), 0x80, 0, 0]),
  /** 800 by 600. */
  webp: Buffer.from([
    ...[...latin("RIFF"), ...le(22, 4), ...latin("WEBP"), ...latin("VP8X"), ...le(10, 4)],
    ...[0, 0, 0, 0, ...le(799, 3), ...le(599, 3)],
  ]),
} as const;

/** A picture as the reader sends it. */
export function imageOf(bytes: Buffer, mediaType: MediaType = "image/png"): PromptImage {
  return { mediaType, data: bytes.toString("base64") };
}

/**
 * A reader's two picture folders among the temporary files: the drafts a window saves, and beside
 * them the pictures of sent messages. `put` saves a draft as the window would. The test that makes
 * one removes `root` when it is done.
 */
export function pictureDesk() {
  const root = mkdtempSync(join(tmpdir(), "stead-pictures-"));
  const folder = join(root, draftsFolderName);
  const keptFolder = join(root, keptFolderName);
  mkdirSync(folder);
  const put = (name: string, bytes: Uint8Array | string = samplePictures.png, under = folder) => {
    const path = join(under, name);
    writeFileSync(path, bytes);
    return path;
  };
  return { root, folder, keptFolder, drafts: draftsIn(folder), shelf: keptIn(keptFolder), put };
}

/**
 * The lines of a `chat` line as the window is to read them: each line's role, tail and words, and
 * for words of his that pictures went with, said or still waiting, each picture's file, width and
 * height. It throws when the fields do not come out even.
 */
export function chatOf(line: string) {
  const [kind, , , , count, ...fields] = line.split("\t");
  const lines = Array.from({ length: Number(count) }, (_, at) => {
    const [role = "", tail = "", text = ""] = fields.slice(at * 3, at * 3 + 3);
    return { role, tail, text, pictures: [] as { path: string; width: number; height: number }[] };
  });
  const rest = fields.slice(lines.length * 3);
  if (kind !== "chat" || fields.length < lines.length * 3)
    throw new Error(`Not a chat line: ${line}`);
  if (!rest.length) return lines;
  let at = 1;
  for (let n = 0; n < Number(rest[0]); n++) {
    const [index, pictures] = [Number(rest[at]), Number(rest[at + 1])];
    const said = lines[index];
    const his = said?.role === "user" || said?.role === "waiting";
    if (!said || !his || !(pictures > 0)) throw new Error(`Not his line: ${index}`);
    for (let k = 0; k < pictures; k++) {
      const [path = "", width = "", height = ""] = rest.slice(at + 2 + k * 3, at + 5 + k * 3);
      said.pictures.push({ path, width: Number(width), height: Number(height) });
    }
    at += 2 + pictures * 3;
  }
  if (at !== rest.length) throw new Error(`The pictures do not come out even: ${line}`);
  return lines;
}
