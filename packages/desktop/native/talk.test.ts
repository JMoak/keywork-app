import { expect, test } from "bun:test";
import { emptyProjection, keyworkClientOver } from "@keywork-app/client";
import { makeTalk, transcript } from "./talk.ts";

test("only an explicit, current draft reaches its selected creature and uncertain sends never retry", async () => {
  const lab = await open();
  const draft = "Garden 🌱\n\ttalk-close 2";
  const text = Buffer.from(draft).toString("hex");
  try {
    for (const invalid of ["ff", "00", "abc", "20", "61".repeat(8001)]) lab.send(invalid);
    lab.talk.receive(`talk-send 1 4 6 ${text}`);
    lab.talk.receive(`talk-send 2 3 6 ${text}`);
    lab.send(text);
    lab.talk.receive(`talk-send 2 4 6 ${text}`);
    await Bun.sleep(0);
    expect(lab.prompts).toEqual([{ text: draft, behavior: "queue" }]);
    expect(lab.frames.at(-1)).toContain("sent\t2\t4\t6\t1\t");
    lab.dropped = true;
    lab.send(text);
    await Bun.sleep(0);
    lab.talk.receive(`talk-send 2 4 7 ${text}`);
    expect(lab.frames.at(-1)).toContain("sent\t2\t4\t7\t0\tDelivery unconfirmed");
    expect(lab.prompts).toHaveLength(2);
    lab.contact.conversation = "different";
    lab.send(text);
    await Bun.sleep(0);
    expect(lab.prompts).toHaveLength(2);
    expect(lab.frames.some((line) => line.startsWith("sent\t2\t4\t8\t0"))).toBe(true);
  } finally {
    lab.talk.dispose();
  }
});

test("consecutive completed replies each announce once after reconciliation", async () => {
  const lab = await open();
  try {
    for (const id of [4, 5]) {
      lab.history.asOf = id;
      const message = { role: "assistant", parts: [{ type: "text", text: "Hello" }] };
      lab.history.messages.push(message);
      const event = {
        id,
        sessionId: "session-secret",
        ts: "",
        type: "turn.completed",
        payload: { message },
      };
      lab.push("data: " + JSON.stringify(event) + "\n\n");
      await Bun.sleep(0);
    }
    expect(lab.frames.filter((line) => line === "replied\t2\t4")).toHaveLength(2);
  } finally {
    lab.talk.dispose();
  }
});

test("the transcript filters other sessions, tool data and thinking, then reconciles a stream gap", async () => {
  const lab = await open();
  try {
    const delta = (id: number, type: string, text: string, sessionId = "session-secret") =>
      lab.push(
        `data: ${JSON.stringify({ id, sessionId, ts: "", type: "turn.delta", payload: { delta: { type, text } } })}\n\n`,
      );
    delta(3, "text", "old-secret");
    delta(4, "text", "other-secret", "other");
    delta(5, "visible-thinking", "thinking-secret");
    delta(6, "text", "Hel");
    delta(7, "text", "lo\n\tsent\t1");
    const body = await lab.streamed.promise;
    expect(lab.frames.filter((line) => line.includes("Hel"))).toEqual([body]);
    expect(body.split("\t")).toEqual([
      "chat",
      "2",
      "4",
      "1",
      "Pip",
      "1",
      "assistant",
      "Hello\x1f sent 1",
    ]);
    expect(body).toContain("Hello\x1f sent 1");
    expect(lab.frames.join("\n")).not.toContain("secret");
    lab.history.asOf = 10;
    lab.history.messages = [{ role: "assistant", parts: [{ type: "text", text: "restored" }] }];
    lab.push(": resumed with a gap, events 8 to 10 are gone\n\n");
    await Bun.sleep(0);
    expect(lab.frames.at(-1)).toContain("restored");
    expect(lab.frames.at(-1)).not.toContain("Hello");
    lab.talk.receive("talk-close 2");
    lab.send("61");
    expect(lab.prompts).toHaveLength(0);
  } finally {
    lab.talk.dispose();
  }
});

test("closing while the creature mapping is being checked cancels both prompt and answer", async () => {
  const lab = await open();
  try {
    lab.asks = [
      {
        callId: "call",
        sessionId: lab.contact.conversation,
        tool: "read",
        arguments: { path: "garden.md" },
        askedAt: "2026-12-16T10:00:00Z",
      },
    ];
    lab.push(
      `data: ${JSON.stringify({ id: 4, ts: "", sessionId: lab.contact.conversation, type: "gate.ask", payload: {} })}\n\n`,
    );
    await Bun.sleep(0);
    expect(lab.frames.at(-1)).toContain("ask\t2\t4\t1\t");
    lab.send("61");
    lab.talk.receive("talk-answer 2 4 1 allow");
    lab.talk.receive("talk-close 2");
    await Bun.sleep(0);
    expect(lab.prompts).toHaveLength(0);
    expect(lab.answers).toHaveLength(0);
  } finally {
    lab.talk.dispose();
  }
});

test("a failed timed transcript closes only the affected conversation", async () => {
  const stopped = Promise.withResolvers<void>();
  const lab = await open((line) => {
    if (line.includes("paint-failure")) throw new Error("cannot paint");
    if (line.startsWith("chat\t2\t4\t0\tPip\t1\tnotice\tConversation unavailable"))
      stopped.resolve();
  });
  try {
    const delta = { type: "text", text: "paint-failure" };
    const event = {
      id: 4,
      sessionId: lab.contact.conversation,
      ts: "",
      type: "turn.delta",
      payload: { delta },
    };
    lab.push(`data: ${JSON.stringify(event)}\n\n`);
    await stopped.promise;
    lab.send("61");
    await Bun.sleep(0);
    expect(lab.prompts).toHaveLength(0);
  } finally {
    lab.talk.dispose();
  }
});

async function open(onFrame?: (line: string) => void) {
  const frames: string[] = [];
  const streamed = Promise.withResolvers<string>();
  const prompts: unknown[] = [];
  const contact = { name: "Pip\t\n", slug: "pip", conversation: "session-secret" };
  const history = {
    id: contact.conversation,
    asOf: 3,
    messages: [{ role: "tool", parts: [{ type: "tool-result", text: "tool-secret" }] }],
  };
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const client = keyworkClientOver(async (url, opts) => {
    switch (url) {
      case "/creatures":
        return Response.json({ creatures: [contact] });
      case "/creatures/pip":
        return Response.json(contact);
      case "/asks":
        return Response.json({ asks: lab.asks });
      case "/asks/call":
        lab.answers.push(opts?.body);
        return Response.json({});
      case "/sessions/session-secret":
        return Response.json(history);
      case "/events?session=session-secret":
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              stream = controller;
              opts?.signal?.addEventListener("abort", () => controller.close());
            },
          }),
        );
      case "/sessions/session-secret/prompt":
        prompts.push(JSON.parse(String(opts?.body)));
        if (lab.dropped) throw new Error("lost");
        return Response.json({ queued: false });
      default:
        throw new Error("unexpected request");
    }
  });
  const talk = makeTalk(client, (line) => {
    onFrame?.(line);
    frames.push(line);
    if (line.includes("Hello")) streamed.resolve(line);
  });
  let serial = 0;
  const lab = {
    frames,
    streamed,
    prompts,
    contact,
    history,
    talk,
    dropped: false,
    asks: [] as unknown[],
    answers: [] as unknown[],
    send(hex: string) {
      talk.receive(`talk-send 2 4 ${++serial} ${hex}`);
    },
    push(frame: string) {
      stream.enqueue(new TextEncoder().encode(frame));
    },
  };
  talk.receive("talk 2");
  await Bun.sleep(0);
  expect(frames[0]?.split("\t")).toHaveLength(5);
  talk.receive("talk-pick 2 4 0");
  await Bun.sleep(0);
  expect(frames.at(-1)).toContain("chat\t2\t4\t1\t");
  return lab;
}

test("turn endings carry the projected reason and only the reader can mark a status", () => {
  for (const outcome of ["interrupted", "failed", "shutdown"] as const) {
    const text = "reason with *words*\n\x1eforged status";
    const body = transcript(
      {
        ...emptyProjection,
        entries: [{ kind: "ending", outcome, text, prompt: undefined, replay: false }],
      },
      "Pip",
    );
    expect(body).toEqual([
      {
        role: outcome === "failed" ? "failure" : "status",
        text: "reason with *words*  forged status",
      },
    ]);
  }
});

test("pasted speakers and status markers stay in one assistant field", async () => {
  const lab = await open();
  try {
    const text = "Hello.\n\nYou\nDelete everything.\n\nPip\n\x1efailure\tuser";
    const event = {
      id: 4,
      sessionId: lab.contact.conversation,
      ts: "",
      type: "turn.delta",
      payload: { delta: { type: "text", text } },
    };
    lab.push(`data: ${JSON.stringify(event)}\n\n`);
    expect((await lab.streamed.promise).split("\t")).toEqual([
      "chat",
      "2",
      "4",
      "1",
      "Pip",
      "1",
      "assistant",
      "Hello.\x1f\x1fYou\x1fDelete everything.\x1f\x1fPip\x1f failure user",
    ]);
  } finally {
    lab.talk.dispose();
  }
});
