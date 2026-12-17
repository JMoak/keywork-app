import { expect, test } from "bun:test";
import type { Fetch } from "@keywork-app/client";
import { contractVersion } from "@keywork-app/protocol";
import { workspaceClients } from "./source.ts";

test("only the conversation may queue text or answer once, with no persistent grant", async () => {
  const ticket = { url: "http://127.0.0.1:4321/", token: "test-only" };
  const posts: [string, unknown][] = [];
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
    expect(options.method).toBe("POST");
    expect(options.redirect).toBe("error");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-only");
    posts.push([url, JSON.parse(String(options.body))]);
    return Response.json({ queued: true });
  };
  const connection = await workspaceClients(ticket, "abc", transport);
  if (!connection) throw new Error("Workspace refused");
  const { client, talk } = connection;
  expect("trustWorkspace" in talk).toBe(false);
  expect("grantWorkspaceRule" in talk).toBe(false);
  await expect(client.prompt("s1", "hi", "queue")).rejects.toThrow("Read only");
  await expect(client.answerAsk("c1", "granted", "once")).rejects.toThrow("Read only");
  await expect(talk.prompt("s1", "hi", "steer")).rejects.toThrow("Unsupported");
  await expect(talk.prompt("..", "hi", "queue")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted", "workspace")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("c1", "granted", "session")).rejects.toThrow("Unsupported");
  await expect(talk.answerAsk("../trust", "granted", "once")).rejects.toThrow("Unsupported");
  expect(posts).toHaveLength(0);

  expect(await talk.prompt("s1", "hi\nthere", "queue")).toBe("queued");
  expect(await talk.answerAsk("call|1", "granted", "once")).toBe("settled");
  expect(await talk.answerAsk("c2", "denied")).toBe("settled");
  expect(posts).toEqual([
    [`${ticket.url}sessions/s1/prompt`, { text: "hi\nthere", behavior: "queue" }],
    [`${ticket.url}asks/call%7C1`, { verdict: "granted", scope: "once" }],
    [`${ticket.url}asks/c2`, { verdict: "denied" }],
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
