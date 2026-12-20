import { createHash } from "node:crypto";
import { access, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import {
  type ConsoleClient,
  type Fetch,
  keyworkClient,
  type ServerTicket,
} from "@keywork-app/client";
import {
  contractVersion,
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
import type { ResultReader } from "../../ui/src/small-stead/native-result-reader.ts";
import { liveServerOf } from "../src/main/ticket.ts";
import { readTicket } from "../src/main/workspace.ts";
import { locateTickets } from "../src/main/workspace-identity.ts";
import type { TalkClient } from "./talk.ts";

export interface Snapshot {
  items: readonly FeedItem[];
  reader: ResultReader;
  live?: Pick<ConsoleClient, "events" | "feedItems">;
  talk?: TalkClient;
  census?: ConsoleClient["meshPeers"];
  cursor?: number;
}

export async function workspaceSnapshot(folder: string): Promise<Snapshot> {
  if (!isAbsolute(folder)) throw new Error("Absolute folder required");
  const workspace = await realpath(folder);
  const tickets = await locateTickets(workspace, {
    home: homedir(),
    platform: process.platform,
    exists: (file) =>
      access(file).then(
        () => true,
        () => false,
      ),
  });
  for (const path of tickets.files) {
    const ticket = await readTicket(path, (file) => readFile(file, "utf8").catch(() => undefined));
    if (!ticket) continue;
    const connection = await workspaceClients(ticket, tickets.identity);
    if (connection) {
      const { client, talk } = connection;
      const feed = await readFeed(client);
      return {
        items: activeRows(feed),
        cursor: feed.seq,
        reader: { client, workspace },
        live: client,
        census: client.meshPeers,
        talk,
      };
    }
  }
  throw new Error("No compatible running workspace");
}

export async function connect(ticket: ServerTicket, identity: string, transport: Fetch = fetch) {
  return (await workspaceClients(ticket, identity, transport))?.client;
}

export async function workspaceClients(
  ticket: ServerTicket,
  identity: string,
  transport: Fetch = fetch,
) {
  if (
    !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(ticket.url) ||
    !ticket.token ||
    /[\p{Cc}\s]/u.test(ticket.token)
  )
    return;
  const base = ticket.url.replace(/\/$/, "");
  const local: Fetch = async (url, options = {}) => {
    if (!url.startsWith(`${base}/`)) throw new Error("Unexpected workspace address");
    const signal =
      new URL(url).pathname === "/events" && options.signal
        ? options.signal
        : AbortSignal.timeout(5000);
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
    const { creatures, creature, session, events, asks } = client;
    const { prompt, answerAsk } = keyworkClient(ticket, {
      fetch(url, options) {
        if (options?.method !== "POST" || !conversationPost(url.slice(base.length), options.body))
          throw new Error("Unsupported conversation request");
        return local(url, options);
      },
    });
    const talk: TalkClient = { creatures, creature, session, events, asks, prompt, answerAsk };
    return { client, talk };
  } catch {
    return;
  }
}

function conversationPost(path: string, body: RequestInit["body"]) {
  if (typeof body !== "string") return false;
  const fields: unknown = JSON.parse(body);
  if (!fields || typeof fields !== "object") return false;
  const [, resource, segment, action, ...rest] = path.split("/");
  if (!path.startsWith("/") || !segment || rest.length > 0) return false;
  const id = decodeURIComponent(segment);
  if (id === "." || id === ".." || /[\\/%?#\p{Cc}]/u.test(id)) return false;
  const count = Object.keys(fields).length;
  if (resource === "sessions" && action === "prompt") {
    return (
      count === 2 &&
      "text" in fields &&
      typeof fields.text === "string" &&
      fields.text.trim() !== "" &&
      "behavior" in fields &&
      fields.behavior === "queue"
    );
  }
  if (resource !== "asks" || action !== undefined || !("verdict" in fields)) return false;
  if (fields.verdict === "denied") return count === 1;
  return (
    fields.verdict === "granted" && count === 2 && "scope" in fields && fields.scope === "once"
  );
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

function clean(value: string, limit: number) {
  return [...value.slice(0, limit * 2).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")]
    .slice(0, limit)
    .join("");
}
export function feedFrame(
  revision: number,
  items: readonly FeedItem[],
  kind: "feed" | "requests" = "feed",
) {
  const rows = items.slice(0, 500).flatMap((item) => {
    const key = createHash("sha256").update(item.id).digest("hex");
    const name = clean(item.creature ?? "Activity", 130);
    const title = clean(item.title, 1400);
    const question = clean(item.line?.text ?? "", 1400);
    const body = [
      ...item.files.slice(0, 25).map((file) => `${file.path}   +${file.added}  −${file.deleted}`),
      ...(item.state === "needs-you"
        ? ["", "Check Chat for permission requests. Other requests need the full app."]
        : []),
    ];
    const detail = body
      .map((line) => clean(line, 1400))
      .join("\x1f")
      .slice(0, Math.max(0, 3000 - title.length - question.length));
    const author = item.creature ? createHash("sha256").update(item.creature).digest("hex") : "";
    return [key, name, item.state, title, question, Number(item.stale ?? false), detail, author];
  });
  return [kind, revision, rows.length / 8, ...rows].join("\t");
}
export function textFrame(
  revision: number,
  index: number,
  request: number,
  count: number,
  value: string,
) {
  const text = value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => clean(line, 65536))
    .join("\x1f");
  return ["reading", revision, index, request, count, text].join("\t");
}
