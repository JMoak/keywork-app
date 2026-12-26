// A home in memory with two projects, which answers as the engine does at contract 1.47. The reader
// reaches it as it reaches the real one, through a door that gives tickets and the client's
// transport, so its tests and `live-check.ts` meet the whole way from a route to a line.
// It also takes, names and serves pictures as the engine that knows them does, and with `saysMore`
// it tells what an engine at contract 1.49 tells: what waits, and that a turn only made way.
import { createHash } from "node:crypto";
import type { Fetch, ServerTicket } from "@keywork-app/client";
import {
  type BusEnvelope,
  contractVersion,
  type FeedItem,
  type JobKind,
  type JobProject,
  type Message,
  type ModelsReport,
  type OutcomeMark,
  type OutsideAgentReport,
  type PendingAsk,
  type PromptOrigin,
  type ReportMark,
  type ToolCallPart,
  type TreeEntry,
} from "@keywork-app/protocol";
import type { ImageReference, MediaType, PromptImage } from "./pictures.ts";
import { type Door, projectServers } from "./servers.ts";
import { homeSnapshot, NotOpened, type Snapshot, serverOf } from "./source.ts";

type Body = Readonly<Record<string, unknown>>;
type Route = readonly [
  method: string,
  path: RegExp,
  answer: (named: readonly string[], body: Body, url: URL) => Response,
];

export interface FakeSession {
  readonly id: string;
  title: string;
  creature: string;
  kind: JobKind;
  model?: string;
  effort?: string;
  mode?: string;
  parentSession?: string;
  working: boolean;
  lastActivityAt: string;
  readonly messages: Message[];
  readonly reports: ReportMark[];
  /** How its turns ended, kept only by a server that `saysMore`. */
  readonly outcomes: OutcomeMark[];
}

/** Words the fake engine holds behind a running turn. */
interface Waiting {
  readonly id: string;
  readonly text: string;
  readonly behavior: "queue" | "steer";
  readonly images: PromptImage[];
}

export type FakeServer = ReturnType<typeof fakeServer>;
export type FakeHome = ReturnType<typeof fakeHome>;

const refused = (status: number, error: string, more: Body = {}) =>
  Response.json({ error, ...more }, { status });
const missing = () => refused(404, "no session has that id");
const noPictures = () => refused(400, "the body is not { text, behavior? }");
const said = (role: "user" | "assistant", text: string): Message => ({
  role,
  parts: [{ type: "text", text }],
});

/** The pictures a body names, taken as the reader sends them. */
const sentWith = (images: unknown) => (Array.isArray(images) ? (images as PromptImage[]) : []);

/** A picture as the engine tells of it: its kind, its size, and a name made from what it holds. */
function referenceOf({ mediaType, data }: PromptImage): ImageReference {
  const bytes = Buffer.from(data, "base64");
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  return { type: "image", mediaType, bytes: bytes.length, id };
}

function fakeServer(root: string, identity: string, port: number, changed: () => void) {
  const url = `http://127.0.0.1:${port}`;
  const sessions = new Map<string, FakeSession>();
  const asks: PendingAsk[] = [];
  const events: BusEnvelope[] = [];
  const listeners = new Set<(event: BusEnvelope) => void>();
  const streams = new Set<() => void>();
  /** Every act that reached it, as its method, path and body. */
  const acts: [act: string, body: Body][] = [];
  /** The pictures of each conversation's messages, by the names they are told by. */
  const pictures = new Map<
    string,
    Map<string, { mediaType: MediaType; bytes: Uint8Array<ArrayBuffer> }>
  >();
  /** What was sent while a turn ran, and waits for its own; its pictures are not served yet. */
  const waiting = new Map<string, Waiting[]>();
  /** Every picture that was asked for, as its conversation and its name. */
  const fetched: string[] = [];
  let calls = 0;

  function event(sessionId: string, type: string, payload: object) {
    const ts = new Date().toISOString();
    const envelope = { id: events.length + 1, ts, sessionId, type, payload } as BusEnvelope;
    events.push(envelope);
    for (const listener of listeners) listener(envelope);
  }

  function held(id: string) {
    const session = sessions.get(id);
    if (!session) throw new Error(`No session ${id}`);
    session.lastActivityAt = new Date().toISOString();
    return session;
  }

  /** What waits in a conversation, as the engine tells it on `queue.changed` and to a cancel. */
  function queued(id: string) {
    return (waiting.get(id) ?? []).map(({ images, ...told }) => ({
      ...told,
      ...(images.length && { images: images.map(referenceOf) }),
    }));
  }

  /** The engine says what waits whenever that changes. */
  function announce(id: string) {
    event(id, "queue.changed", { queued: queued(id) });
  }

  const server = {
    url,
    root,
    identity,
    sessions,
    asks,
    acts,
    fetched,
    event,
    /** Whether a picture that is asked for comes; when not, the route answers 500. */
    servesPictures: true,
    /** Why the conversation's model takes no pictures, in the engine's sentence, when it takes none. */
    modelTakesNone: undefined as string | undefined,
    /** Whether it answers at all; its rows stay on the home's list when it does not. */
    answering: true,
    /**
     * Whether a prompt or a new thread may name `images`, as the engine will once pictures are in
     * its contract. Every engine before that answers 400 to a body with a field it does not know.
     */
    takesPictures: true,
    /** Whether steered words end the turn at hand and start their own at once, as a model's do. */
    steerEndsTheTurn: true,
    /**
     * Whether it tells what an engine at contract 1.49 tells: a conversation's detail says what
     * waits (`queued`) and how each turn ended, and a turn that ended only to make way for
     * steered words says so (`madeWay`), live and in its mark. The engines released so far do not.
     */
    saysMore: false,
    trusted: true,
    /** The folder its jobs say they work in, where that is not the project's own. */
    worksIn: undefined as string | undefined,
    /**
     * Its files as the engine lists them, one folder at a time: each folder's entries by the
     * folder's path from the project's own, the project's own under "". A folder it does not
     * hold is missing.
     */
    tree: {} as Record<string, readonly TreeEntry[]>,
    /** Every folder whose listing was asked for, in the order of the asking. */
    listed: [] as string[],
    /** The identity it has once it was trusted and started anew, when that gives it another. */
    reopensAs: undefined as string | undefined,
    seat(session: Pick<FakeSession, "id" | "title" | "creature"> & Partial<FakeSession>) {
      const lastActivityAt = new Date().toISOString();
      const seated = {
        kind: "thread" as const,
        working: false,
        lastActivityAt,
        messages: [],
        reports: [],
        outcomes: [],
        ...session,
      };
      sessions.set(seated.id, seated);
      changed();
      return seated;
    },
    begins(id: string, text: string, origin?: PromptOrigin, images: readonly PromptImage[] = []) {
      const session = held(id);
      session.working = true;
      const named = images.map(referenceOf);
      const kept = pictures.get(id) ?? new Map();
      pictures.set(id, kept);
      for (const [at, { mediaType, data }] of images.entries())
        kept.set(named[at]?.id ?? "", {
          mediaType,
          bytes: Uint8Array.from(Buffer.from(data, "base64")),
        });
      // Words that are not the keeper's stand framed before the turn they open.
      if (origin) {
        const [index, entryId] = [session.messages.length, `frame-${++calls}`];
        const at = session.lastActivityAt;
        session.reports.push({ index, entryId, at, text, origin, kind: "frame" });
        const detail = { origin, entryId, kind: "frame" };
        event(id, "extension.notice", {
          extension: "creature",
          level: "info",
          message: text,
          detail,
        });
      }
      // A message of pictures alone has no text part at all.
      const words = said("user", text).parts;
      const parts = named.length ? [...(text ? words : []), ...named] : words;
      session.messages.push({ role: "user", parts } as Message);
      // The engine calls a session by the first words said in it.
      if (["", "(untitled session)"].includes(session.title)) session.title = text;
      const told = {
        userText: text,
        ...(origin && { origin }),
        ...(named.length && { images: named }),
      };
      event(id, "turn.started", told);
      changed();
    },
    /** The turn of what waited longest begins: it leaves the list, and then its turn starts. */
    takesNext(id: string) {
      const next = waiting.get(id)?.shift();
      if (next) {
        announce(id);
        server.begins(id, next.text, undefined, next.images);
      }
      return next !== undefined;
    },
    /** What waits in a conversation now. */
    queued,
    /** The id the next step will have: a request for it is a request for that call. */
    nextCall: () => `call-${calls + 1}`,
    /** Starts a step and gives what ends it. */
    steps(id: string, name: string, args: Body) {
      const callId = `call-${++calls}`;
      const call: ToolCallPart = { type: "tool-call", callId, name, arguments: args };
      held(id).messages.push({ role: "assistant", parts: [call] });
      event(id, "tool.started", { call });
      return (output: string, isError = false) => {
        const result = { type: "tool-result" as const, callId, output, isError };
        held(id).messages.push({ role: "tool", parts: [result] } as Message);
        event(id, "tool.finished", { callId, output, isError });
      };
    },
    requests(ask: Omit<PendingAsk, "askedAt"> & Partial<PendingAsk>) {
      const pending = { askedAt: "2026-12-22T09:00:00.000Z", ...ask };
      asks.push(pending);
      event(ask.sessionId, "gate.ask", { ask: { ...pending, rule: "default", rules: [] } });
      changed();
    },
    /** Takes a request away, answered or withdrawn. */
    settles(callId: string, verdict = "denied") {
      const at = asks.findIndex((ask) => ask.callId === callId);
      const [ask] = at < 0 ? [] : asks.splice(at, 1);
      if (!ask) return false;
      event(ask.sessionId, "gate.permission", { callId, tool: ask.tool, verdict });
      changed();
      return true;
    },
    /** Ends a turn with what it says; helpers it sent off may be `stillOut` and keep it at work. */
    replies(id: string, text: string, usage: Body = { billed: "plan" }, { stillOut = false } = {}) {
      const session = held(id);
      const message = said("assistant", text);
      session.working = stillOut;
      session.messages.push(message);
      const counts = { inputTokens: 1, outputTokens: 1, ...usage };
      event(id, "turn.completed", { message, usage: counts });
      changed();
    },
    /** Ends the turn at hand before it is done: a stop, or `madeWay` for steered words. */
    interrupted(id: string, madeWay = false) {
      const session = held(id);
      session.working = false;
      const says = madeWay && server.saysMore;
      // The mark stands on the turn's own prompt: the last words said in the conversation.
      const index = session.messages.findLastIndex(({ role }) => role === "user");
      if (server.saysMore && index >= 0)
        session.outcomes.push({
          ...{ index, entryId: `p${index}`, outcome: "interrupted" },
          ...(says && { madeWay: true as const }),
        });
      const message = { role: "assistant", parts: [] };
      event(id, "turn.interrupted", { message, ...(says && { madeWay: true }) });
      changed();
    },
  };

  const verb = (name: string) => new RegExp(`^/sessions/([^/]+)/${name}$`);
  const routes: Route[] = [
    [
      "GET",
      /^\/doc$/,
      () =>
        Response.json({
          info: {
            title: "keywork",
            version: "0",
            workspace: { identity: server.identity },
            "x-keywork-contract": contractVersion,
          },
        }),
    ],
    ["GET", /^\/events$/, () => refused(500, "answered by its stream")],
    [
      "GET",
      /^\/tree$/,
      (_, __, url) => {
        const path = url.searchParams.get("path") ?? "";
        server.listed.push(path);
        const entries = server.tree[path];
        if (path.includes("..")) return refused(403, "outside the workspace");
        return entries ? Response.json({ path, entries }) : missing();
      },
    ],
    [
      "GET",
      /^\/sessions\/([^/]+)$/,
      ([id = ""]) => {
        const session = sessions.get(id);
        if (!session) return missing();
        const { lastActivityAt, outcomes, ...told } = session;
        return Response.json({
          ...{ ...told, lastActivityAt, createdAt: lastActivityAt, asOf: events.length },
          ...(server.saysMore && { outcomes, queued: queued(id) }),
        });
      },
    ],
    [
      "GET",
      /^\/sessions\/([^/]+)\/changes$/,
      () => Response.json({ files: [{ path: "src/a.ts", added: 2, deleted: 1 }] }),
    ],
    [
      "GET",
      /^\/sessions\/([^/]+)\/changes\/file$/,
      () => Response.json({ path: "src/a.ts", before: "a\n", after: "b\nc\n", truncated: false }),
    ],
    [
      "POST",
      verb("prompt"),
      ([id = ""], { text, images, behavior = "queue" }) => {
        const session = sessions.get(id);
        if (!session) return missing();
        if (images !== undefined && !server.takesPictures) return noPictures();
        if (behavior !== "queue" && behavior !== "steer")
          return refused(400, "the fake home takes words to wait or to steer, and nothing else");
        const queued = session.working;
        const sent = sentWith(images);
        if (sent.length && server.modelTakesNone)
          return refused(422, server.modelTakesNone, { refused: "images" });
        if (!queued) server.begins(id, String(text), undefined, sent);
        else {
          const all = waiting.get(id) ?? [];
          const one: Waiting = { id: `q${++calls}`, text: String(text), behavior, images: sent };
          // Steered words go before all that only waits, after any steered before them.
          const at =
            behavior === "steer"
              ? all.findLastIndex((other) => other.behavior === "steer") + 1
              : all.length;
          waiting.set(id, [...all.slice(0, at), one, ...all.slice(at)]);
          announce(id);
          // The engine's own models make way for steered words by ending the turn at hand;
          // an agent program takes them into its work, which a test plays with `takesNext`.
          if (behavior === "steer" && server.steerEndsTheTurn) {
            server.interrupted(id, true);
            server.takesNext(id);
          }
        }
        // The answer names the pictures it took, also while their message waits its turn.
        return Response.json({ queued, ...(sent.length && { images: sent.map(referenceOf) }) });
      },
    ],
    [
      "DELETE",
      /^\/sessions\/([^/]+)\/queue\/([^/]+)$/,
      ([id = "", item = ""]) => {
        if (!sessions.has(id)) return missing();
        const all = waiting.get(id) ?? [];
        if (!all.some((one) => one.id === item))
          return refused(404, "no queued prompt has that id");
        waiting.set(
          id,
          all.filter((one) => one.id !== item),
        );
        announce(id);
        return Response.json({ queued: queued(id) });
      },
    ],
    [
      "GET",
      /^\/sessions\/([^/]+)\/images\/([^/]+)$/,
      ([id = "", name = ""]) => {
        fetched.push(`${id}/${name}`);
        if (!server.servesPictures) return refused(500, "internal fault: no picture today");
        if (!sessions.has(id)) return missing();
        const picture = pictures.get(id)?.get(name);
        if (!picture) return refused(404, "no picture has that id in this session");
        return new Response(picture.bytes, { headers: { "content-type": picture.mediaType } });
      },
    ],
    [
      "POST",
      verb("abort"),
      ([id = ""]) => {
        const interrupted = sessions.get(id)?.working === true;
        if (interrupted) server.interrupted(id);
        return Response.json({ interrupted });
      },
    ],
    [
      "POST",
      verb("model"),
      ([id = ""], { reference }) => {
        const session = sessions.get(id);
        if (!session) return missing();
        if (session.working)
          return refused(409, "a turn is running in that session; wait for it, or stop it");
        session.model = String(reference);
        changed();
        return Response.json({ model: reference });
      },
    ],
    ["POST", verb("effort"), ([id = ""], { level }) => choose(id, "effort", level)],
    ["POST", verb("mode"), ([id = ""], { mode }) => choose(id, "mode", mode)],
    ["GET", /^\/asks$/, () => Response.json({ asks })],
    [
      "POST",
      /^\/asks\/([^/]+)$/,
      ([callId = ""], { verdict }) =>
        server.settles(callId, String(verdict))
          ? Response.json({})
          : refused(404, "nothing with that id is waiting"),
    ],
    [
      "GET",
      /^\/workspace$/,
      () =>
        Response.json({
          anchor: { root, source: "git" },
          identity: server.identity,
          name: root.split("/").at(-1),
          trust: server.trusted ? "trusted" : "unknown",
        }),
    ],
    [
      "POST",
      /^\/workspace\/trust$/,
      () => {
        server.trusted = true;
        const reopens = server.reopensAs !== undefined;
        return Response.json({ trusted: true, root, vault: `${root}/.keywork`, reopens });
      },
    ],
  ];

  function choose(id: string, what: "effort" | "mode", value: unknown) {
    const session = sessions.get(id);
    if (!session) return missing();
    session[what] = String(value);
    changed();
    return Response.json({ [what]: value });
  }

  function stream(at: URL, options: RequestInit) {
    const session = at.searchParams.get("session");
    const since = new Headers(options.headers).get("last-event-id");
    const holds = ({ sessionId }: BusEnvelope) =>
      !session || sessionId === session || sessionId === "";
    const words = new TextEncoder();
    let stop = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const tell = (event: BusEnvelope) => {
          if (holds(event))
            controller.enqueue(words.encode(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`));
        };
        controller.enqueue(words.encode(": connected\n\n"));
        if (since !== null) for (const event of events.slice(Number(since))) tell(event);
        listeners.add(tell);
        stop = () => {
          streams.delete(stop);
          if (listeners.delete(tell)) controller.close();
        };
        streams.add(stop);
        options.signal?.addEventListener("abort", stop, { once: true });
      },
      cancel: () => stop(),
    });
    return new Response(body);
  }

  async function answer(at: URL, options: RequestInit): Promise<Response> {
    if (!server.answering) throw new Error("Nothing answers there");
    const method = options.method ?? "GET";
    if (at.pathname === "/events") return stream(at, options);
    const body = options.body ? (JSON.parse(String(options.body)) as Body) : {};
    for (const [verb, path, reply] of routes) {
      const named = verb === method ? path.exec(at.pathname)?.slice(1) : undefined;
      if (!named) continue;
      if (method !== "GET") acts.push([`${method} ${decodeURIComponent(at.pathname)}`, body]);
      return reply(named.map(decodeURIComponent), body, at);
    }
    return refused(404, `no route ${method} ${at.pathname}`);
  }

  return Object.assign(server, {
    routes,
    answer,
    ticket: { url, token: "test-only" } satisfies ServerTicket,
    /** How many streams are open on it. */
    heardBy: () => listeners.size,
    /** Ends every stream, as a broken connection does. */
    drops() {
      for (const stop of [...streams]) stop();
    },
  });
}

export function fakeHome() {
  const creatures = [creature("Pip", "newfie", 7), creature("Moss", "beaver", 3)];
  const items: FeedItem[] = [];
  const bound = new Map<string, JobProject>();
  const started = new Map<string, { asked: string; session: string }>();
  const models: { agents: OutsideAgentReport[]; market: NonNullable<ModelsReport["market"]> } = {
    agents: sampleAgents(),
    market: [],
  };
  const home = fakeServer("/home/keeper/.keywork/home", "home-id", 4100, () => tell());
  const garden = project("/work/garden", "garden-id", 4101);
  const kitchen = project("/work/kitchen", "kitchen-id", 4102);
  const servers = [home, garden, kitchen];
  const open = new Set<string>();
  /** How many of the next job starts the home refuses as too slow to take, before it takes one. */
  const slow = { starts: 0 };

  function tell() {
    home.event("", "jobs.changed", {});
  }

  function project(root: string, identity: string, port: number) {
    bind(root, identity);
    return fakeServer(root, identity, port, tell);
  }

  function bind(root: string, identity: string) {
    const name = root.split("/").at(-1) ?? root;
    bound.set(identity, {
      project: identity,
      name,
      root,
      branch: "main",
      answering: true,
      readAt: "2026-12-22T09:00:00.000Z",
    });
  }

  function creature(name: string, skin: string, seed: number) {
    const slug = name.toLowerCase();
    return {
      ...{ slug, name, skin, seed, sigil: "", workshop: "host", models: {}, threads: 0 },
      created: "2026-12-01T09:00:00.000Z",
      conversation: `${slug}-home` as string | null,
    };
  }

  function jobs() {
    const listed = servers.flatMap((server) => {
      const project = server === home ? null : server.identity;
      if (project !== null && !bound.has(project)) return [];
      return [...server.sessions.values()]
        .filter(({ parentSession }) => !parentSession)
        .map((session) => {
          const asked = server.asks.filter(
            ({ sessionId }) => topOf(server, sessionId) === session.id,
          );
          const [provider = "", ...model] = session.model?.split("/") ?? [];
          return {
            session: session.id,
            project,
            creature: session.creature,
            kind: session.kind,
            title: session.title,
            createdAt: session.lastActivityAt,
            lastActivityAt: session.lastActivityAt,
            working: server.answering && session.working,
            waiting: { asks: asked.length, tools: asked.map(({ tool }) => tool) },
            directory: server.worksIn ?? server.root,
            branch: "main",
            ...(session.model && { model: { provider, model: model.join("/") } }),
            ...(session.effort && { effort: session.effort }),
            ...(session.mode && { mode: session.mode }),
          };
        });
    });
    const projects = [...bound.values()].map((one) => ({
      ...one,
      answering: servers.find(({ identity }) => identity === one.project)?.answering ?? true,
    }));
    return {
      jobs: listed.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt)),
      projects: projects.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  function thread([slug = "", identity = ""]: readonly string[], body: Body) {
    const server = servers.find((one) => one.identity === identity);
    // A project that is too slow to take the work: the home says so, and nothing has started.
    if (slow.starts > 0) {
      slow.starts--;
      return refused(503, "the project context is temporarily unavailable", {
        code: "unavailable",
      });
    }
    if (!server?.answering || !open.has(server.root))
      return refused(503, "The project's server is not running.", { code: "unavailable" });
    if (!server.trusted) return refused(403, "This project is not trusted yet.");
    const { requestId, text, model, effort, mode, images } = body;
    if (images !== undefined && !home.takesPictures) return noPictures();
    const asked = JSON.stringify([slug, identity, text, model, effort, mode, images]);
    const before = started.get(String(requestId));
    if (before && before.asked !== asked)
      return refused(409, "That request id was used for other work.");
    const agent = models.agents.find(({ id }) => String(model).startsWith(`${id}/`));
    if (agent && mode && !agent.modes?.some(({ id }) => id === mode))
      return refused(422, `${agent.label} has no mode "${mode}".`, { code: "unusable-mode" });
    const session = before?.session ?? `${slug}-${server.sessions.size + 1}-${identity}`;
    if (!before) {
      started.set(String(requestId), { asked, session });
      server.seat({
        id: session,
        title: String(text).slice(0, 60),
        creature: slug,
        ...(typeof model === "string" && { model }),
        ...(typeof effort === "string" && { effort }),
        ...(typeof mode === "string" && { mode }),
      });
      server.begins(session, String(text), undefined, sentWith(images));
    }
    return Response.json({ session: { workspace: identity, session } }, { status: 202 });
  }

  home.routes.push(
    ["GET", /^\/creatures$/, () => Response.json({ creatures })],
    [
      "GET",
      /^\/creatures\/([^/]+)$/,
      ([slug]) => {
        const one = creatures.find((each) => each.slug === slug);
        if (!one) return refused(404, "no creature has that name");
        if (!one.conversation) {
          one.conversation = `${one.slug}-home`;
          seatAtHome(one.slug);
        }
        return Response.json({ ...one, threads: [] });
      },
    ],
    [
      "POST",
      /^\/creatures$/,
      (_, { name, skin }) => {
        const made = creature(String(name), String(skin), 1);
        if (creatures.some(({ slug }) => slug === made.slug))
          return refused(409, `a creature named ${made.slug} is already here`);
        made.conversation = null;
        creatures.push(made);
        home.event("", "creature.changed", { slug: made.slug, change: "added" });
        return Response.json(made, { status: 201 });
      },
    ],
    [
      "PATCH",
      /^\/creatures\/([^/]+)$/,
      ([slug], { body }) => {
        const one = creatures.find((each) => each.slug === slug);
        if (!one) return refused(404, "no creature has that name");
        Object.assign(one, body);
        return Response.json(one);
      },
    ],
    [
      "PUT",
      /^\/creatures\/([^/]+)\/projects\/([^/]+)$/,
      ([, identity = ""]) => {
        const server = servers.find((one) => one.identity === identity);
        if (!server) return refused(404, "no project has that identity");
        if (!bound.has(identity)) {
          bind(server.root, identity);
          tell();
        }
        return Response.json({ project: identity });
      },
    ],
    ["POST", /^\/creatures\/([^/]+)\/projects\/([^/]+)\/threads$/, thread],
    ["GET", /^\/jobs$/, () => Response.json(jobs())],
    [
      "GET",
      /^\/models$/,
      () => Response.json({ generatedAt: new Date().toISOString(), nodes: [], ...models }),
    ],
    [
      "GET",
      /^\/feed$/,
      (_named, _body, at) => {
        const after = Number(at.searchParams.get("after") ?? 0);
        const page = items.filter(({ seq }) => seq > after);
        const seq = Math.max(after, ...page.map((item) => item.seq));
        return Response.json({ items: page, gone: [], folded: {}, seq, more: false });
      },
    ],
  );

  function seatAtHome(slug: string, greeting?: string) {
    home.seat({
      id: `${slug}-home`,
      title: greeting ? "Good morning" : "(untitled session)",
      creature: slug,
      kind: "conversation",
      model: "claude/opus",
      messages: greeting ? [said("assistant", greeting)] : [],
    });
  }
  for (const { slug, name } of creatures) seatAtHome(slug, `Hello from ${name}.`);

  const door: Door = {
    async open(folder) {
      const server = servers.find(({ root }) => root === folder);
      if (!server?.answering)
        throw new NotOpened([
          `${folder.split("/").at(-1)} did not open`,
          "its engine did not start",
        ]);
      open.add(folder);
      return server.ticket;
    },
    identity: async (folder) => servers.find(({ root }) => root === folder)?.identity ?? "",
    async again(folder) {
      const server = servers.find(({ root }) => root === folder);
      if (server) server.identity = server.reopensAs ?? server.identity;
      open.delete(folder);
      return door.open(folder);
    },
    async leave(folder) {
      open.delete(folder);
    },
  };

  const transport: Fetch = async (address, options = {}) => {
    const at = new URL(address);
    const server = servers.find(({ url }) => url === at.origin);
    if (!server) throw new Error(`Nobody serves ${at.origin}`);
    return server.answer(at, options);
  };

  return {
    ...{ home, garden, kitchen, creatures, items, bound, models, door, transport, tell, slow },
    /** The home as the window finds it when it opens. */
    async snapshot(more: Partial<Snapshot> = {}): Promise<Snapshot> {
      const found = await homeSnapshot(await serverOf(home.root, door, transport));
      return { ...found, projects: projectServers(door, transport), ...more };
    },
    /** The folders whose servers the reader has open. */
    open,
    modelsChanged: () => home.event("", "models.changed", { node: "here", reason: "agents" }),
    /** Another folder with a server of its own, bound to nothing yet. */
    folder(root: string, identity: string) {
      const server = fakeServer(root, identity, 4100 + servers.length, tell);
      servers.push(server);
      return server;
    },
  };
}

function topOf(server: Pick<FakeServer, "sessions">, id: string): string {
  const parent = server.sessions.get(id)?.parentSession;
  return parent ? topOf(server, parent) : id;
}

/** Two programs as the engine reports them, signed in, in its words. */
export function sampleAgents(): OutsideAgentReport[] {
  const resetsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const plan = (usedPercent: number) => ({
    windows: [{ id: "weekly", label: "Weekly", usedPercent, resetsAt }],
    readAt: new Date().toISOString(),
  });
  const own = { id: "own", label: "Your own settings", starting: true };
  return [
    {
      id: "codex",
      label: "Codex",
      program: "codex",
      standing: "ready",
      models: [
        {
          id: "gpt-5.5",
          label: "GPT-5.5",
          note: "For complex work",
          efforts: ["low", "medium", "high", "xhigh"],
          startingEffort: "medium",
          starting: true,
        },
        { id: "gpt-5.5-mini", label: "GPT-5.5 mini", efforts: ["low", "medium"] },
      ],
      modes: [
        own,
        { id: "auto", label: "Auto", note: "Works in this folder, and asks to go beyond it" },
        { id: "read-only", label: "Read only" },
      ],
      plan: plan(20),
    },
    {
      id: "claude",
      label: "Claude",
      program: "claude",
      standing: "ready",
      models: [
        {
          id: "opus",
          label: "Opus 5.6",
          note: "Most capable",
          efforts: ["low", "medium", "high", "max"],
          startingEffort: "high",
          starting: true,
        },
        { id: "haiku", label: "Haiku 4.5", efforts: [] },
      ],
      modes: [
        own,
        { id: "default", label: "Ask before edits" },
        { id: "acceptEdits", label: "Accept edits", note: "Changes files without asking" },
        { id: "plan", label: "Plan" },
      ],
      plan: plan(40),
    },
  ];
}
