import {
  type ConsoleClient,
  type Fetch,
  keyworkClient,
  type ServerTicket,
} from "@keywork-app/client";
import {
  contractVersion,
  effortLevels,
  type FeedItem,
  feedListsAtMost,
  isServedRefusal,
} from "@keywork-app/protocol";
import {
  type FeedHeld,
  feedOrder,
  heldAfterPage,
  nothingHeld,
  onTheFeed,
} from "../../ui/src/feed/order.ts";
import { notOpenedLine } from "../../ui/src/shell/opening-words.ts";
import { liveServerOf } from "../src/main/ticket.ts";
import type { KeptPicks } from "./kept.ts";
import { arePictures, mediaTypes, mostBytes, type PromptImage, referencesIn } from "./pictures.ts";
import type { Door, ProjectServers } from "./servers.ts";
import type { TalkClient } from "./talk.ts";

/** The creatures' home as the window found it, and the ways from there to everything it holds. */
export interface Snapshot {
  items: readonly FeedItem[];
  live?: Pick<ConsoleClient, "events" | "feedItems">;
  work?: WorkClient;
  talk?: TalkClient;
  setup?: SetupClient;
  census?: ConsoleClient["meshPeers"];
  cursor?: number;
  projects?: ProjectServers;
  kept?: KeptPicks;
  /** The folder he had open last in Stead, for the first time he opens this window. */
  last?: string | undefined;
}

/** Every job wherever it is held, and the models and programs to give one to. */
export type WorkClient = Pick<ConsoleClient, "jobs" | "models">;

/** What only a press of his sets up: a creature, a folder to work in, a job there. */
export type SetupClient = Pick<
  ConsoleClient,
  "createCreature" | "updateCreature" | "bindCreatureProject" | "trustWorkspace"
> & {
  /** As the client's own, and with the pictures that ride with the words that start the job. */
  startCreatureProjectThread(
    slug: string,
    project: string,
    input: ThreadStart,
  ): ReturnType<StartThread>;
};

type StartThread = ConsoleClient["startCreatureProjectThread"];
export type ThreadStart = Parameters<StartThread>[2] & { readonly images?: readonly PromptImage[] };

export interface Server {
  readonly client: ConsoleClient;
  readonly talk: TalkClient;
  readonly setup: SetupClient;
}

export class NotOpened extends Error {
  readonly lines: readonly string[];
  constructor(lines: readonly string[]) {
    super(lines.join(" · "));
    this.lines = lines;
  }
}

/** Connects to the server of a folder, once it proves to be the one that serves it. */
export async function serverOf(
  folder: string,
  door: Pick<Door, "open" | "identity">,
  transport?: Fetch,
): Promise<Server> {
  const ticket = await door.open(folder);
  const server = await workspaceClients(ticket, await door.identity(folder), transport);
  if (!server) throw new NotOpened([notOpenedLine(folder), "its engine did not answer"]);
  return server;
}

export async function homeSnapshot({ client, talk, setup }: Server): Promise<Snapshot> {
  const feed = await readFeed(client);
  return {
    items: activeRows(feed),
    cursor: feed.seq,
    live: client,
    work: client,
    census: client.meshPeers,
    talk,
    setup,
  };
}

export async function connect(ticket: ServerTicket, identity: string, transport: Fetch = fetch) {
  return (await workspaceClients(ticket, identity, transport))?.client;
}

export async function workspaceClients(
  ticket: ServerTicket,
  identity: string,
  transport: Fetch = fetch,
): Promise<Server | undefined> {
  if (
    !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(ticket.url) ||
    !ticket.token ||
    /[\p{Cc}\s]/u.test(ticket.token)
  )
    return;
  const base = ticket.url.replace(/\/$/, "");
  const local: Fetch = async (url, options = {}) => {
    if (!url.startsWith(`${base}/`)) throw new Error("Unexpected workspace address");
    const path = url.slice(base.length);
    const signal =
      path.split("?")[0] === "/events" && options.signal
        ? options.signal
        : AbortSignal.timeout(patienceFor(path, options.method, options.body));
    return transport(url, { ...options, redirect: "error", signal });
  };
  try {
    const response = await local(`${base}/doc`);
    if (!response.ok) return;
    const doc = await response.json();
    if (
      liveServerOf(doc)?.identity !== identity ||
      doc.info["x-keywork-contract"] !== contractVersion
    )
      return;
    const client = keyworkClient(ticket, {
      fetch(url, options) {
        if ((options?.method ?? "GET") !== "GET") throw new Error("Read only");
        return local(url, options);
      },
    });
    // The client's own `prompt` carries words alone. Pictures join its body here, before the list
    // of allowed acts reads it, so they pass the same list as everything else he sends; and the
    // engine's answer, which names the pictures it took, is read here before the client has it.
    const sending = (images?: readonly PromptImage[], answered?: (answer: Response) => void) =>
      keyworkClient(ticket, {
        async fetch(url, options = {}) {
          const sent = images ? { ...options, body: withPictures(options.body, images) } : options;
          if (!allowed(sent.method ?? "GET", url.slice(base.length), sent.body))
            throw new Error("Unsupported conversation request");
          const answer = await local(url, sent);
          answered?.(answer.clone());
          return answer;
        },
      });
    const acting = sending();
    const { creatures, creature, session, events, asks, changes, changedFile } = client;
    const { prompt, cancelQueued, abort, setModel, setEffort, setMode } = acting;
    const { answerAsk, answerWith, answerQuestions } = acting;
    const { createCreature, updateCreature, trustWorkspace } = acting;
    const { bindCreatureProject, startCreatureProjectThread } = acting;
    return {
      client,
      talk: {
        ...{ creatures, creature, session, events, asks, changes, changedFile },
        ...{ prompt, cancelQueued, abort, setModel, setEffort, setMode },
        ...{ answerAsk, answerWith, answerQuestions },
        async promptWith(id, text, images, behavior = "queue") {
          let answer: Response | undefined;
          const carrying = sending(images, (given) => {
            answer = given;
          });
          const outcome = await carrying.prompt(id, text, behavior);
          const told: unknown = await answer?.json().catch(() => undefined);
          return { outcome, images: referencesIn(imagesIn(told)) };
        },
        // A picture of a conversation is read by the name the engine gave it and by nothing
        // else, and only one of the four kinds, no larger than a picture may be, is taken.
        async picture(id, named) {
          if (!pictureName.test(named) || !isIdentifier(encodeURIComponent(id)))
            throw new Error("Unsupported conversation request");
          const read = await client.picture(id, named);
          if (read === "missing") return read;
          const kind = read.mediaType.split(";")[0]?.trim();
          if (!mediaTypes.some((known) => known === kind) || read.bytes.length > mostBytes)
            throw new Error("No picture came");
          return read;
        },
      },
      setup: {
        ...{ createCreature, updateCreature, trustWorkspace },
        ...{ bindCreatureProject, startCreatureProjectThread },
      },
    };
  } catch {
    return;
  }
}

/**
 * Asking the agent programs how they stand, handing work to a project, and sending pictures take
 * the engine longer.
 */
function patienceFor(path: string, method = "GET", body?: RequestInit["body"]) {
  if (path === "/models") return 30_000;
  if (typeof body === "string" && body.length > 1_000_000) return 30_000;
  return method !== "GET" && path.startsWith("/creatures") ? 30_000 : 5_000;
}

function withPictures(body: RequestInit["body"], images: readonly PromptImage[]) {
  return JSON.stringify({ ...(JSON.parse(String(body)) as Fields), images });
}

/** What the engine's answer to a prompt says of the pictures it took. */
function imagesIn(answer: unknown): unknown {
  return typeof answer === "object" && answer !== null && "images" in answer
    ? answer.images
    : undefined;
}

type Fields = Readonly<Record<string, unknown>>;
type Rule = readonly [method: string, path: RegExp, holds: (fields: Fields) => boolean];

const segment = "[^/?#]+";
/** The name the engine gives a picture: 32 hexadecimal digits. */
const pictureName = /^[0-9a-f]{32}$/;
const words = (value: unknown) => typeof value === "string" && value.trim() !== "";
const only = (fields: Fields, ...names: readonly string[]) =>
  Object.keys(fields).every((name) => names.includes(name));
/** His words, or pictures with or without words; never neither, and never pictures out of shape. */
const said = ({ text, images }: Fields) =>
  images === undefined
    ? words(text)
    : typeof text === "string" && arePictures(images) && (words(text) || images.length > 0);

/** The two ways his words reach a job: kept until it is done with what it is at, or into it now. */
const ways: readonly unknown[] = ["queue", "steer"];

/**
 * The only acts of the window's that reach the engine: send his words and the pictures that ride
 * with them, to wait behind the work at hand or to go into it; take back words that wait; answer
 * one request, stop the work, choose how the open conversation works, and set up a creature, a
 * folder and a job. Nothing here sets waiting words aside for new ones or puts them in another
 * order.
 */
const acts: readonly Rule[] = [
  [
    "POST",
    new RegExp(`^/sessions/(${segment})/prompt$`),
    (fields) =>
      only(fields, "text", "behavior", "images") && said(fields) && ways.includes(fields.behavior),
  ],
  ["DELETE", new RegExp(`^/sessions/(${segment})/queue/(${segment})$`), (fields) => only(fields)],
  ["POST", new RegExp(`^/sessions/(${segment})/abort$`), (fields) => only(fields)],
  [
    "POST",
    new RegExp(`^/sessions/(${segment})/model$`),
    (fields) =>
      only(fields, "reference") &&
      typeof fields.reference === "string" &&
      /^[^\s\p{Cc}]{1,400}$/u.test(fields.reference),
  ],
  [
    "POST",
    new RegExp(`^/sessions/(${segment})/effort$`),
    (fields) => only(fields, "level") && effortLevels.some((level) => level === fields.level),
  ],
  [
    "POST",
    new RegExp(`^/sessions/(${segment})/mode$`),
    (fields) => only(fields, "mode") && words(fields.mode),
  ],
  ["POST", new RegExp(`^/asks/(${segment})$`), answersOnce],
  [
    "POST",
    /^\/creatures$/,
    (fields) => only(fields, "name", "skin", "temperament") && words(fields.name),
  ],
  ["PATCH", new RegExp(`^/creatures/(${segment})$`), (fields) => only(fields, "body")],
  ["PUT", new RegExp(`^/creatures/(${segment})/projects/(${segment})$`), (fields) => only(fields)],
  [
    "POST",
    new RegExp(`^/creatures/(${segment})/projects/(${segment})/threads$`),
    (fields) =>
      only(fields, "requestId", "text", "images", "model", "effort", "mode") &&
      words(fields.requestId) &&
      said(fields),
  ],
  ["POST", /^\/workspace\/trust$/, (fields) => only(fields)],
];

/** Once and no further, unless the program that asks offers more itself. */
function answersOnce(fields: Fields) {
  const { verdict, choice, scope, answers } = fields;
  if (verdict !== "granted" && verdict !== "denied") return false;
  if (words(choice)) return only(fields, "verdict", "choice", "note");
  if (verdict === "denied") return only(fields, "verdict", "note");
  if (answers !== undefined) return only(fields, "verdict", "answers");
  return only(fields, "verdict", "scope") && scope === "once";
}

function allowed(method: string, path: string, body: RequestInit["body"]) {
  const fields = body ? (JSON.parse(String(body)) as Fields) : {};
  return acts.some(([verb, shape, holds]) => {
    const named = verb === method ? shape.exec(path)?.slice(1) : undefined;
    return named?.every(isIdentifier) && holds(fields);
  });
}

function isIdentifier(segment: string) {
  const id = decodeURIComponent(segment);
  return id !== "." && id !== ".." && !/[\\/%?#\p{Cc}]/u.test(id);
}

const maxPages = 32;
export const maxKept = maxPages * feedListsAtMost;

export async function readFeed(client: Pick<ConsoleClient, "feedItems">, signal?: AbortSignal) {
  let held = nothingHeld;
  for (let count = 0; count < maxPages; count++) {
    signal?.throwIfAborted();
    const page = await client.feedItems({ after: held.seq, limit: feedListsAtMost });
    if (
      isServedRefusal(page) ||
      !Number.isSafeInteger(page.seq) ||
      page.items.length > feedListsAtMost ||
      page.seq < held.seq ||
      (page.more && page.seq <= held.seq)
    ) {
      throw new Error("Cannot read a coherent feed");
    }
    held = heldAfterPage(held, page);
    if (!page.more) return held;
  }
  throw new Error("Feed too large");
}

export function activeRows(held: FeedHeld) {
  return feedOrder([...held.items.values()].filter(onTheFeed));
}

export async function activeItems(client: Pick<ConsoleClient, "feedItems">) {
  return activeRows(await readFeed(client));
}

export function clean(value: string, limit: number) {
  return [...value.slice(0, limit * 2).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")]
    .slice(0, limit)
    .join("");
}
