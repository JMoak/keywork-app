import { expect, test } from "bun:test";
import type { Fetch } from "@keywork-app/client";
import { contractVersion } from "@keywork-app/protocol";
import { fakeHome } from "./fake-home.ts";
import { serverOf, workspaceClients } from "./source.ts";

test("only the conversation may send text the two ways, take back what waits, answer once, stop, or choose its model and effort", async () => {
  const ticket = { url: "http://127.0.0.1:4321/", token: "test-only" };
  const posts: [string, unknown][] = [];
  const taken: string[] = [];
  const controller = new AbortController();
  let stream: RequestInit | undefined;
  const transport: Fetch = async (url, options = {}) => {
    if (url === `${ticket.url}doc`) {
      return Response.json({
        info: {
          title: "keywork",
          version: "0",
          workspace: { identity: "abc" },
          "x-keywork-contract": contractVersion,
        },
      });
    }
    if (url === `${ticket.url}events?session=s1`) {
      stream = options;
      controller.abort();
      return new Response();
    }
    expect(options.redirect).toBe("error");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-only");
    // The one act that is no POST takes back words that wait, and carries nothing.
    if (options.method === "DELETE") {
      expect(options.body).toBeUndefined();
      taken.push(url);
      return Response.json({ queued: [] });
    }
    expect(options.method).toBe("POST");
    posts.push([url, options.body ? JSON.parse(String(options.body)) : undefined]);
    return Response.json({ queued: true });
  };
  const connection = await workspaceClients(ticket, "abc", transport);
  if (!connection) throw new Error("Workspace refused");
  const { client, talk } = connection;
  expect("trustWorkspace" in talk).toBe(false);
  expect("grantWorkspaceRule" in talk).toBe(false);
  await expect(client.prompt("s1", "hi", "queue")).rejects.toThrow("Read only");
  await expect(client.answerAsk("c1", "granted", "once")).rejects.toThrow("Read only");
  // His words go the two ways the window sends them, and no third: nothing here sets waiting
  // words aside for new ones, and nothing is said without a way.
  for (const way of ["now", "interrupt", "", undefined, 1, ["steer"]])
    await expect(talk.prompt("s1", "hi", way as never)).rejects.toThrow("Unsupported");
  for (const way of ["queue", "steer"] as const) {
    await expect(talk.prompt("..", "hi", way)).rejects.toThrow("Unsupported");
    await expect(talk.prompt("s1", " ", way)).rejects.toThrow("Unsupported");
  }
  // Words that wait are taken back by the conversation and the name the engine gave them, and
  // by nothing that could be another address.
  for (const [conversation, item] of [
    ["..", "q1"],
    ["s1", ".."],
    ["a/b", "q1"],
    ["s1", "a/b"],
    ["s1", "a?b"],
    ["s1", "a%b"],
    ["s1", "a\\b"],
  ] as const)
    await expect(talk.cancelQueued?.(conversation, item)).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted", "workspace")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted", "session")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("../trust", "granted", "once")).rejects.toThrow("Unsupported");
  // Stopping and choosing reach the open conversation and nothing beside it.
  for (const refused of [
    () => talk.abort?.(".."),
    () => talk.abort?.("a/b"),
    () => talk.setModel?.("s1", ""),
    () => talk.setModel?.("s1", "claude/opus 5"),
    () => talk.setModel?.("s1", "x".repeat(401)),
    () => talk.setModel?.("../s1", "claude/opus"),
    () => talk.setEffort?.("s1", "endless" as "high"),
    () => talk.setEffort?.("a?b", "high"),
  ])
    await expect(refused()).rejects.toThrow("Unsupported");
  // Neither the order of what waits nor setting it aside for new words is the window's.
  for (const beyond of [
    ...["compact", "undo", "fork", "inject", "revertChanges", "createCreature"],
    ...["sendNow", "moveQueued"],
  ])
    expect(beyond in talk).toBe(false);
  expect(posts).toHaveLength(0);
  expect(taken).toHaveLength(0);

  expect(await talk.prompt("s1", "hi\nthere", "queue")).toBe("queued");
  expect(await talk.prompt("s1", "and this", "steer")).toBe("queued");
  expect(await talk.cancelQueued?.("s1", "q|1")).toEqual({ queued: [] });
  expect(taken).toEqual([`${ticket.url}sessions/s1/queue/q%7C1`]);
  expect(await talk.answerAsk("call|1", "granted", "once")).toBe("settled");
  expect(await talk.answerAsk("c2", "denied")).toBe("settled");
  await talk.abort?.("s1");
  await talk.setModel?.("s1", "claude/opus-5-6");
  await talk.setEffort?.("s1", "high");
  expect(posts).toEqual([
    [`${ticket.url}sessions/s1/prompt`, { text: "hi\nthere", behavior: "queue" }],
    [`${ticket.url}sessions/s1/prompt`, { text: "and this", behavior: "steer" }],
    [`${ticket.url}asks/call%7C1`, { verdict: "granted", scope: "once" }],
    [`${ticket.url}asks/c2`, { verdict: "denied" }],
    [`${ticket.url}sessions/s1/abort`, undefined],
    [`${ticket.url}sessions/s1/model`, { reference: "claude/opus-5-6" }],
    [`${ticket.url}sessions/s1/effort`, { level: "high" }],
  ]);
  const events = talk.events({
    session: "s1",
    since: 19,
    signal: controller.signal,
    pause: async () => {
      throw new Error("Session events did not reach the expected transport");
    },
  });
  await events[Symbol.asyncIterator]().next();
  expect(stream?.signal).toBe(controller.signal);
  expect(new Headers(stream?.headers).get("last-event-id")).toBe("19");
});

test("a program's own answers, a creature, a folder and a job are the only other things sent", async () => {
  const { door, transport, garden, home } = fakeHome();
  const at = await serverOf(home.root, door, transport);
  const project = await serverOf(garden.root, door, transport);
  const start = { requestId: "r1", text: "Close on Mondays", model: "claude/opus", mode: "plan" };
  const choice = { id: "allow-1", label: "Yes, and don't ask again", verdict: "granted" } as const;
  for (const refused of [
    () => project.talk.setMode?.("..", "plan"),
    () => project.talk.setMode?.("s1", " "),
    () => project.talk.answerWith?.("..", choice),
    () => project.talk.answerWith?.("c1", { ...choice, id: "" }),
    () => at.setup.createCreature({ name: " " }),
    () => at.setup.createCreature({ name: "Fern", workshop: "container" } as never),
    () => at.setup.updateCreature("pip", { grants: ["everything"] } as never),
    () => at.setup.bindCreatureProject("..", "garden-id"),
    () => at.setup.startCreatureProjectThread("pip", "garden-id", { ...start, text: "" }),
    () => at.setup.startCreatureProjectThread("pip", "a/b", start),
  ])
    await expect(refused()).rejects.toThrow("Unsupported");
  expect([...home.acts, ...garden.acts]).toEqual([]);

  garden.seat({ id: "s1", title: "Times", creature: "pip" });
  for (const callId of ["c1", "c2", "c3"])
    garden.requests({ sessionId: "s1", callId, tool: "bash", arguments: {} });
  await project.setup.trustWorkspace();
  await project.talk.setMode?.("s1", "plan");
  await project.talk.answerWith?.("c1", choice);
  await project.talk.answerWith?.("c2", { ...choice, id: "deny", verdict: "denied" }, "Not now");
  await project.talk.answerQuestions?.("c3", { hours: ["All day"] });
  expect(garden.acts).toEqual([
    ["POST /workspace/trust", {}],
    ["POST /sessions/s1/mode", { mode: "plan" }],
    ["POST /asks/c1", { verdict: "granted", choice: "allow-1" }],
    ["POST /asks/c2", { verdict: "denied", choice: "deny", note: "Not now" }],
    ["POST /asks/c3", { verdict: "granted", answers: { hours: ["All day"] } }],
  ]);
  await at.setup.createCreature({ name: "Fern", skin: "folio" });
  await at.setup.bindCreatureProject("fern", "garden-id");
  await at.setup.startCreatureProjectThread("fern", "garden-id", start);
  expect(home.acts).toEqual([
    ["POST /creatures", { name: "Fern", skin: "folio" }],
    ["PUT /creatures/fern/projects/garden-id", {}],
    ["POST /creatures/fern/projects/garden-id/threads", start],
  ]);
});

test("a server that is not the folder's own, or speaks another contract, is never spoken to", async () => {
  const { door, transport, garden } = fakeHome();
  const elsewhere = { ...door, identity: async () => "another-id" };
  await expect(serverOf(garden.root, elsewhere, transport)).rejects.toThrow("did not answer");
  expect(garden.acts).toEqual([]);
});
