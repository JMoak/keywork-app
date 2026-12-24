import { readFile } from "node:fs/promises";
import type { ResolutionFailure, TurnRestored } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { keyworkClientOver } from "./client.ts";

interface Sent {
  method: string;
  path: string;
  body: unknown;
}

function serverAnswering(answer: (sent: Sent) => Response) {
  const sent: Sent[] = [];
  const client = keyworkClientOver(async (path, init = {}) => {
    const call = {
      method: init.method ?? "GET",
      path,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    sent.push(call);
    return answer(call);
  });
  return { client, sent };
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const missingSession = (): Response => json(404, { error: "no session has that id" });

const unknownModel: ResolutionFailure = {
  code: "unknown-model",
  message: "no model matches mock/gamma",
  reference: "mock/gamma",
  provider: "mock",
  known: ["mock/alpha", "mock/beta"],
};

describe("the session verbs", () => {
  it("post each verb's body to its route and return the server's answer", async () => {
    const { client, sent } = serverAnswering(({ path }) => {
      if (path.endsWith("/model"))
        return json(200, {
          model: { provider: "mock", model: "beta" },
          notice: "model → mock/beta",
        });
      if (path.endsWith("/thinking")) return json(200, { thinking: true });
      if (path.endsWith("/effort")) return json(200, { effort: null });
      if (path.endsWith("/compact")) return json(200, { compacted: null, notices: [] });
      if (path.endsWith("/rename")) return json(200, { title: "Lights" });
      return json(500, { error: "unexpected" });
    });
    expect(await client.setModel("s 1", "mock/beta")).toEqual({
      model: { provider: "mock", model: "beta" },
      notice: "model → mock/beta",
    });
    expect(await client.setThinking("s 1", true)).toEqual({ thinking: true });
    expect(await client.setEffort("s 1", null)).toEqual({ effort: null });
    expect(await client.compact("s 1")).toEqual({ compacted: null, notices: [] });
    expect(await client.compact("s 1", "the parser")).toEqual({ compacted: null, notices: [] });
    expect(await client.rename("s 1", "Lights")).toEqual({ title: "Lights" });
    expect(sent).toEqual([
      { method: "POST", path: "/sessions/s%201/model", body: { reference: "mock/beta" } },
      { method: "POST", path: "/sessions/s%201/thinking", body: { on: true } },
      { method: "POST", path: "/sessions/s%201/effort", body: { level: null } },
      { method: "POST", path: "/sessions/s%201/compact", body: {} },
      { method: "POST", path: "/sessions/s%201/compact", body: { focus: "the parser" } },
      { method: "POST", path: "/sessions/s%201/rename", body: { title: "Lights" } },
    ]);
  });

  it("types an unresolved model with the server's failure, never throwing", async () => {
    const { client } = serverAnswering(() =>
      json(400, { error: unknownModel.message, failure: unknownModel }),
    );
    expect(await client.setModel("s1", "mock/gamma")).toEqual({
      refused: "unresolved",
      detail: "no model matches mock/gamma",
      failure: unknownModel,
    });
  });

  it("types a refused body, a running turn and a missing session for every verb", async () => {
    const busy = serverAnswering(() => json(409, { error: "a turn is running" })).client;
    expect(await busy.setModel("s1", "x")).toEqual({
      refused: "busy",
      detail: "a turn is running",
    });
    expect(await busy.compact("s1")).toMatchObject({ refused: "busy" });
    expect(await busy.undo("s1")).toMatchObject({ refused: "busy" });
    expect(await busy.redo("s1")).toMatchObject({ refused: "busy" });
    expect(await busy.restoreTurn("s1", 1)).toMatchObject({ refused: "busy" });

    const invalid = serverAnswering(() =>
      json(400, { error: 'the body must be { level: "low" | "medium" } ' }),
    ).client;
    expect(await invalid.setEffort("s1", "high")).toMatchObject({ refused: "invalid" });
    expect(await invalid.rename("s1", "x")).toMatchObject({ refused: "invalid" });
    expect(await invalid.setModel("s1", "x")).toMatchObject({ refused: "invalid" });

    const gone = serverAnswering(missingSession).client;
    for (const reading of [
      await gone.setModel("s9", "x"),
      await gone.setThinking("s9", false),
      await gone.setEffort("s9", "low"),
      await gone.compact("s9"),
      await gone.undo("s9"),
      await gone.redo("s9"),
      await gone.restoreTurn("s9", 1),
      await gone.context("s9"),
      await gone.cost("s9"),
      await gone.exportSession("s9"),
      await gone.rename("s9", "x"),
    ]) {
      expect(reading).toBe("missing");
    }
  });

  it("exports inline as html, to a file as its path, and types a refused path", async () => {
    const { client, sent } = serverAnswering(({ body }) => {
      const out = (body as { out?: string }).out;
      if (out === undefined) {
        return new Response("<!doctype html><title>s1</title>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (out === "..") return json(403, { error: ".. escapes the workspace scope" });
      return json(201, { file: `<cwd>/${out}/s1.html` });
    });
    expect(await client.exportSession("s1")).toEqual({
      html: "<!doctype html><title>s1</title>",
    });
    expect(await client.exportSession("s1", { scope: "tree", out: "exports" })).toEqual({
      file: "<cwd>/exports/s1.html",
    });
    expect(await client.exportSession("s1", { out: ".." })).toEqual({
      refused: "outside-scope",
      detail: ".. escapes the workspace scope",
    });
    expect(sent.map((call) => call.body)).toEqual([
      {},
      { scope: "tree", out: "exports" },
      { out: ".." },
    ]);
  });
});

describe("restoring to just before a turn", () => {
  type RestoreAnswers = Record<
    "restored" | "restoreUnknownTurn" | "restoreMalformed",
    { status: number; body: unknown }
  >;

  const recorded = async (): Promise<RestoreAnswers> =>
    JSON.parse(
      await readFile(new URL("./fixtures/restored.json", import.meta.url), "utf8"),
    ) as RestoreAnswers;

  const replaying = (answer: RestoreAnswers[keyof RestoreAnswers]) =>
    serverAnswering(() => json(answer.status, answer.body));

  it("posts the turn and hands back the server's report whole", async () => {
    const { restored } = await recorded();
    const { client, sent } = replaying(restored);
    const report = (await client.restoreTurn("s 1", 1)) as TurnRestored;
    expect(report).toEqual(restored.body);
    expect(report.prompt.text).toBe("write two lines to notes.txt");
    expect(report.files).toEqual([{ path: "notes.txt", added: 0, deleted: 2 }]);
    expect(sent).toEqual([{ method: "POST", path: "/sessions/s%201/restore", body: { turn: 1 } }]);
  });

  it("asks for everything only when told to, and leaves the session scope to the server's default", async () => {
    const { restored } = await recorded();
    const { client, sent } = replaying(restored);
    await client.restoreTurn("s1", 2);
    await client.restoreTurn("s1", 2, "everything");
    expect(sent.map((call) => call.body)).toEqual([{ turn: 2 }, { turn: 2, scope: "everything" }]);
  });

  it("previews a restore under the scope it names", async () => {
    const { client, sent } = serverAnswering(() =>
      json(200, {
        turn: 1,
        prompt: { entryId: "q1", text: "hi" },
        undoneTurns: 1,
        scope: "everything",
        files: [],
        others: [],
      }),
    );
    await client.previewRestore("s 1", 1);
    await client.previewRestore("s 1", 1, "everything");
    expect(sent.map((call) => call.path)).toEqual([
      "/sessions/s%201/restore?turn=1",
      "/sessions/s%201/restore?turn=1&scope=everything",
    ]);
  });

  it("reads an unknown turn as nothing to restore and a turn below one as invalid", async () => {
    const { restoreUnknownTurn, restoreMalformed } = await recorded();
    expect(await replaying(restoreUnknownTurn).client.restoreTurn("s1", 9)).toEqual({
      refused: "nothing",
      detail: "no turn 9 on this session's path",
    });
    expect(await replaying(restoreMalformed).client.restoreTurn("s1", 0)).toEqual({
      refused: "invalid",
      detail: 'the body must be { turn: a positive integer, scope?: "session" | "everything" }',
    });
  });
});

describe("the server's work and its graceful stop", () => {
  it("reads what is in flight and asks the server to stop, naming a host that cannot", async () => {
    const inFlight = {
      sessions: [{ id: "s1", title: "slow", working: true, queued: 1, asks: 0, children: 0 }],
      asks: 0,
      children: 0,
    };
    const woundDown = {
      sessions: [{ id: "s1", interrupted: true, setAside: [] }],
      asks: 0,
    };
    const { client, sent } = serverAnswering(({ path }) =>
      json(200, path === "/work" ? inFlight : woundDown),
    );
    expect(await client.work()).toEqual(inFlight);
    expect(await client.shutDown()).toEqual(woundDown);
    expect(sent.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /work",
      "POST /shutdown",
    ]);
    const unable = serverAnswering(() => json(503, { error: "not started by keywork serve" }));
    expect(await unable.client.work()).toBe("unreported");
    expect(await unable.client.shutDown()).toBe("unavailable");
  });
});

describe("the preset switch", () => {
  it("sends confirmed only when asked and tells a loosening refusal from a missing switch", async () => {
    const { client, sent } = serverAnswering(({ body }) => {
      const { name, confirmed } = body as { name: string; confirmed?: true };
      if (name === "careful")
        return json(501, { error: "this server was started without a preset switch" });
      if (confirmed !== true) return json(409, { error: "loosening needs confirmed: true" });
      return json(200, { from: "standard", to: name });
    });
    expect(await client.applyPreset("open")).toEqual({
      refused: "needs-confirmation",
      detail: "loosening needs confirmed: true",
    });
    expect(await client.applyPreset("open", true)).toEqual({ from: "standard", to: "open" });
    expect(await client.applyPreset("careful")).toEqual({
      refused: "unavailable",
      detail: "this server was started without a preset switch",
    });
    expect(sent.map((call) => call.body)).toEqual([
      { name: "open" },
      { name: "open", confirmed: true },
      { name: "careful" },
    ]);
    expect(sent.every((call) => call.path === "/preset" && call.method === "POST")).toBe(true);
  });
});

describe("a session's picture", () => {
  it("is read as its bytes and its kind, and one that is gone says so", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const { client, sent } = serverAnswering(({ path }) =>
      path.endsWith("/gone")
        ? json(404, { error: "no message of this session holds that picture" })
        : new Response(png, { status: 200, headers: { "content-type": "image/png" } }),
    );
    expect(await client.picture("s 1", "0f3a")).toEqual({ mediaType: "image/png", bytes: png });
    expect(await client.picture("s 1", "gone")).toBe("missing");
    expect(sent.map(({ method, path }) => [method, path])).toEqual([
      ["GET", "/sessions/s%201/images/0f3a"],
      ["GET", "/sessions/s%201/images/gone"],
    ]);
  });

  it("fails loudly on any other refusal", async () => {
    const { client } = serverAnswering(() => json(500, { error: "the picture could not be read" }));
    await expect(client.picture("s1", "0f3a")).rejects.toThrow("the picture could not be read");
  });
});

describe("the events filter", () => {
  async function pathsOpened(options: { session?: string }) {
    const paths: string[] = [];
    const controller = new AbortController();
    const client = keyworkClientOver(
      async (path) => {
        paths.push(path);
        return new Response("", { status: 200 });
      },
      { delay: async () => controller.abort() },
    );
    for await (const _ of client.events({ ...options, signal: controller.signal })) break;
    return paths;
  }

  it("asks for one session's envelopes beside the process-level ones", async () => {
    expect(await pathsOpened({})).toEqual(["/events"]);
    expect(await pathsOpened({ session: "s 1" })).toEqual(["/events?session=s+1"]);
  });
});
