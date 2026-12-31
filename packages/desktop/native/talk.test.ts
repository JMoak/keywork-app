import { expect, test } from "bun:test";
import {
  emptyProjection,
  endingLines,
  keyworkClientOver,
  type SessionProjection,
} from "@keywork-app/client";
import type { OutcomeMark } from "@keywork-app/protocol";
import type { Deed } from "./deeds.ts";
import { jobKey } from "./jobs.ts";
import {
  type ChatLine,
  chatLines,
  counting,
  endings,
  liveTalk,
  makeTalk,
  stepLog,
  transcript,
} from "./talk.ts";
import { chatOf, lastOf } from "./testing.ts";
import { contactBook } from "./town.ts";

test("only an explicit, current draft reaches its selected creature and uncertain sends never retry", async () => {
  const lab = await open();
  const draft = "Garden 🌱\n\thome 3";
  const text = Buffer.from(draft).toString("hex");
  try {
    for (const invalid of ["ff", "00", "abc", "20", "61".repeat(8001)]) lab.send(invalid);
    lab.talk.receive(`talk-send 1 6 ${text}`);
    lab.talk.receive(`talk-send 3 6 ${text}`);
    lab.send(text);
    lab.talk.receive(`talk-send 2 6 ${text}`);
    await Bun.sleep(0);
    expect(lab.prompts).toEqual([{ text: draft, behavior: "queue" }]);
    expect(lab.frames.at(-1)).toContain("sent\t2\t6\t1\t");
    lab.dropped = true;
    lab.send(text);
    await Bun.sleep(0);
    lab.talk.receive(`talk-send 2 7 ${text}`);
    expect(lab.frames.at(-1)).toContain("sent\t2\t7\t0\tDelivery unconfirmed");
    expect(lab.prompts).toHaveLength(2);
    lab.contact.conversation = "different";
    lab.send(text);
    await Bun.sleep(0);
    expect(lab.prompts).toHaveLength(2);
    expect(lab.frames.some((line) => line.startsWith("sent\t2\t8\t0"))).toBe(true);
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
    expect(lab.frames.filter((line) => line === "replied\t2")).toHaveLength(2);
  } finally {
    lab.talk.dispose();
  }
});

test("a model that finishes with thinking alone leaves a quiet status, even on reopening", async () => {
  const { lab, history, outcomes, tell, say, shown } = await timeline();
  try {
    const question = "What shape is it?";
    const message = { role: "assistant", parts: [{ type: "visible-thinking", text: "private" }] };
    history.messages = [say("user", question)];
    await tell("turn.started", { userText: question, entryId: "p0" });
    history.messages.push(message);
    await tell("turn.completed", { message });
    const quiet = [
      ["user", question],
      ["status", "The model finished without a text reply."],
    ];
    expect(shown()).toEqual(quiet);
    expect(lab.frames).not.toContain("replied\t2");
    outcomes.push({ index: 0, entryId: "p0", outcome: "completed" });
    await tell("session.tree", { reason: "leaf" });
    expect(shown()).toEqual(quiet);
    expect(lab.prompts).toHaveLength(0);

    const answer = say("assistant", "Triangle");
    history.messages.push(say("user", "Try again"));
    await tell("turn.started", { userText: "Try again", entryId: "p1" });
    history.messages.push(answer);
    await tell("turn.completed", { message: answer });
    const expected = [...quiet, ["user", "Try again"], ["assistant", "Triangle"]];
    expect(shown()).toEqual(expected);
    lab.talk.receive(`job-open 3 ${jobKey(history.id)}`);
    await Bun.sleep(0);
    expect(lastOf(lab.frames, "chat")).toStartWith("chat\t3\t1\t");
    expect(shown()).toEqual(expected);
    expect(lab.frames.filter((line) => line === "replied\t2")).toHaveLength(1);
  } finally {
    lab.talk.dispose();
  }
});

test("a stop saved after its event appears once, across a stream gap and the next reply", async () => {
  const { lab, history, say, outcomes, tell, shown } = await timeline();
  const warning = { error: { name: "Error", message: "Listener failed" } };
  try {
    history.messages = [say("user", "Check the form")];
    await tell("turn.started", { userText: "Check the form", entryId: "p0" });
    await tell("turn.interrupted", { message: { role: "assistant", parts: [] } });
    await tell("session.tree");
    await tell("engine.error", warning);
    const gap = ++history.asOf;
    lab.push(`: resumed with a gap, events ${gap} to ${gap} are gone\n\n`);
    await Bun.sleep(0);
    outcomes.push({ index: 0, entryId: "p0", outcome: "interrupted" });
    await tell("session.state");
    const stopped = [
      ["user", "Check the form"],
      ["status", endings.stopped],
    ];
    expect(shown()).toEqual(stopped);

    history.messages.push(say("user", "Continue"));
    await tell("turn.started", { userText: "Continue", entryId: "p1" });
    await tell("engine.error", warning);
    await tell("session.state");
    await tell("session.tree");
    expect(shown()).toEqual([...stopped, ["user", "Continue"], ["doing", "Working"]]);
    const message = say("assistant", "Done.");
    history.messages.push(message);
    await tell("turn.completed", { message });
    outcomes.push({ index: 1, entryId: "p1", outcome: "completed" });
    await tell("session.state");
    expect(shown()).toEqual([...stopped, ["user", "Continue"], ["assistant", "Done."]]);
    expect(lab.frames.filter((line) => line === "replied\t2")).toHaveLength(1);
  } finally {
    lab.talk.dispose();
  }
});

test("a stream gap can lose the error itself before its outcome is saved", async () => {
  const { lab, history, say, outcomes, tell, shown } = await timeline();
  try {
    history.messages = [say("user", "Check")];
    history.asOf = 1005;
    lab.push(": resumed with a gap, events 4 to 5 are gone\n\n");
    await Bun.sleep(0);
    outcomes.push({ index: 0, entryId: "p0", outcome: "failed", error: "Not accepted" });
    await tell("session.state");
    expect(shown()).toEqual([
      ["user", "Check"],
      ["failure", "Not accepted"],
    ]);
    expect(lab.frames).not.toContain("replied\t2");
  } finally {
    lab.talk.dispose();
  }
});

test("a queued reply keeps the earlier failure and its own first words across a label change", async () => {
  const { lab, history, say, outcomes, tell, shown } = await timeline();
  try {
    history.messages = [say("user", "First")];
    await tell("turn.started", { userText: "First", entryId: "p0" });
    history.asOf = 9;
    outcomes.push({ index: 0, entryId: "p0", outcome: "failed", error: "Not accepted" });
    history.messages.push(say("user", "Next"));
    await tell("engine.error", { error: { name: "Error", message: "Not accepted" } }, 5);
    await tell("session.state", {}, 6);
    await tell("queue.changed", { queued: [] }, 7);
    await tell("turn.started", { userText: "Next", entryId: "p1" }, 8);
    await tell("turn.delta", { delta: { type: "text", text: "First, " } }, 9);
    await tell("session.tree", { reason: "label", entryId: "p1" });
    await tell("turn.delta", { delta: { type: "text", text: "Hello" } });
    await lab.streamed.promise;
    const streaming = [
      ["user", "First"],
      ["failure", "Not accepted"],
      ["user", "Next"],
      ["assistant", "First, Hello"],
    ];
    expect(shown()).toEqual(streaming);
    expect(lab.frames).not.toContain("replied\t2");
    const message = say("assistant", "First, Hello");
    history.messages.push(message);
    await tell("turn.completed", { message });
    expect(shown()).toEqual(streaming);
    expect(lab.frames.filter((line) => line === "replied\t2")).toHaveLength(1);
  } finally {
    lab.talk.dispose();
  }
});

test("a label refresh that already saw a failure does not put the turn back to work", async () => {
  const { lab, history, say, outcomes, tell, shown } = await timeline();
  try {
    history.messages = [say("user", "First")];
    await tell("turn.started", { userText: "First", entryId: "p0" });
    history.asOf = 7;
    outcomes.push({ index: 0, entryId: "p0", outcome: "failed", error: "Not accepted" });
    await tell("session.tree", { reason: "label", entryId: "p0" }, 5);
    await tell("engine.error", { error: { name: "Error", message: "Not accepted" } }, 6);
    await tell("session.state", {}, 7);
    expect(shown()).toEqual([
      ["user", "First"],
      ["failure", "Not accepted"],
    ]);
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
      "1",
      "Pip",
      "1",
      "assistant",
      "",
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
    lab.talk.receive("home 3");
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
    expect(lab.frames.at(-1)).toContain("ask\t2\t1\t");
    lab.send("61");
    lab.talk.receive("talk-answer 2 1 0");
    lab.talk.receive("home 3");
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
    if (line.startsWith("chat\t2\t0\tPip\t1\tnotice\t\tConversation unavailable"))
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

async function timeline() {
  const lab = await open();
  const outcomes: OutcomeMark[] = [];
  const history = Object.assign(lab.history, { outcomes });
  const say = (role: string, text: string) => ({ role, parts: [{ type: "text", text }] });
  const shown = () => chatOf(lastOf(lab.frames, "chat")).map(({ role, text }) => [role, text]);
  const tell = async (type: string, payload: object = {}, id = ++history.asOf) => {
    const event = { id, ts: "", sessionId: history.id, type, payload };
    lab.push(`data: ${JSON.stringify(event)}\n\n`);
    await Bun.sleep(0);
  };
  return { lab, history, say, outcomes, tell, shown };
}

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
  const emit = (line: string) => {
    onFrame?.(line);
    frames.push(line);
    if (line.includes("Hello")) streamed.resolve(line);
  };
  const id = contact.conversation;
  const [person] = await contactBook(client).read();
  if (!person) throw new Error("Nobody to talk to");
  const talk = makeTalk((key, turn) =>
    key === jobKey(id) ? liveTalk(client, person, id, turn, emit) : undefined,
  );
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
      talk.receive(`talk-send 2 ${++serial} ${hex}`);
    },
    push(frame: string) {
      stream.enqueue(new TextEncoder().encode(frame));
    },
  };
  // A key the reader never gave out opens nothing.
  talk.receive(`job-open 1 ${"0".repeat(64)}`);
  expect(talk.turn()).toBe(1);
  talk.receive(`job-open 2 ${jobKey(contact.conversation)}`);
  await Bun.sleep(0);
  expect(frames.at(-1)).toContain("chat\t2\t1\t");
  return lab;
}

test("a step a turn was cut off in stays cut off when the next turn runs", () => {
  const run = { callId: "c", name: "write", subject: "teas.md", phase: "running" };
  const step = (callId: string) => ({ kind: "tool", run: { ...run, callId } });
  const ending = { kind: "ending", outcome: "shutdown", text: endingLines.shutdown };
  const lines = transcript(
    {
      ...emptyProjection,
      turn: { startedAt: "2026-12-22T10:00:00Z", userText: "" },
      entries: [step("cut"), ending, step("now")],
    } as unknown as SessionProjection,
    "Pip",
  );
  expect(lines.map(({ role, text }) => [role, text])).toEqual([
    ["slip", "Writing teas.md"],
    ["status", "Stopped before it was done: Stead's engine went away."],
    ["doing", "Writing teas.md"],
  ]);
});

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
      "1",
      "Pip",
      "1",
      "assistant",
      "",
      "Hello.\x1f\x1fYou\x1fDelete everything.\x1f\x1fPip\x1f failure user",
    ]);
  } finally {
    lab.talk.dispose();
  }
});

test("an act reaches only the job open under its own turn, and a malformed one reaches nothing", () => {
  const heard: string[] = [];
  const opened: string[] = [];
  const say =
    (name: string) =>
    (...given: unknown[]) =>
      void heard.push([name, ...given.map((value) => JSON.stringify(value))].join(" "));
  const talk = makeTalk(
    (job, turn) => {
      opened.push(`${turn} ${job.slice(0, 2)}`);
      const act = (name: string) => say(`${turn}:${name}`);
      return {
        send: act("send"),
        answer: act("answer"),
        reply: act("reply"),
        write: act("write"),
        stop: act("stop"),
        change: act("change"),
        run: act("run"),
        dispose: act("dispose"),
      };
    },
    () => opened.push("home"),
  );
  const [a, b] = ["a1".repeat(32), "b2".repeat(32)];
  for (const early of ["stop 1", "talk-send 1 1 61", "job-open 0 x", `job-open 2 ${a} more`])
    talk.receive(early);
  for (const bad of [`job-open 3 ${a.slice(1)}`, `job-open 3 ${a.toUpperCase()}`, "home 3 x"])
    talk.receive(bad);
  expect([opened, heard, talk.turn()]).toEqual([[], [], 0]);

  talk.receive(`job-open 4 ${a}`);
  talk.receive(`job-open 4 ${b}`);
  talk.receive(`job-open 3 ${b}`);
  for (const act of [
    "talk-send 4 1 6869",
    "talk-send 4 2 zz",
    "talk-answer 4 1 0",
    "talk-answer 4 1 allow",
    "talk-answer 4 1 10",
    "talk-answer 4 1 1 6869",
    "talk-answer 4 1 1 -",
    "talk-answer 4 1 1 zz",
    "talk-answer 4 1 1 6869 more",
    "talk-draft 4 1",
    "talk-draft 4 2",
    "change-open 4 0",
    "change-open 4 01",
    "run-open 4 12",
    "run-open 4 -1",
    "question-answer 4 1 0,2 6869",
    "question-answer 4 1 - 6869",
    "question-answer 4 1 0 -",
    "question-answer 4 1 0,,1 -",
    "question-answer 4 1 0 zz",
    "stop 4",
    "stop 4 now",
    "stop 3",
    "talk-send 5 3 6869",
  ])
    talk.receive(act);
  expect(heard).toEqual([
    '4:send 1 "hi"',
    "4:send 2 ",
    "4:answer 1 0 ",
    '4:answer 1 1 "hi"',
    "4:answer 1 1 ",
    "4:write true",
    "4:change 0",
    "4:run 12",
    '4:reply 1 [0,2] "hi"',
    '4:reply 1 [] "hi"',
    "4:reply 1 [0] ",
    "4:stop",
  ]);

  heard.length = 0;
  talk.receive(`job-open 5 ${b}`);
  talk.receive("stop 4");
  talk.receive("home 6");
  talk.receive("stop 6");
  expect(heard).toEqual(["4:dispose", "5:dispose"]);
  expect(opened).toEqual(["4 a1", "5 b2", "home"]);
  talk.dispose();
  talk.receive(`job-open 7 ${a}`);
  expect(opened).toHaveLength(3);
});

test("what the creature did stands where it happened, and only the line at hand counts seconds", async () => {
  const lines = chatLines(
    [
      { role: "user", text: "Fix it." },
      { tool: "read", subject: "src/a.ts", state: "did" },
      { tool: "read", subject: "src/b.ts", state: "did" },
      { role: "assistant", text: "Found it." },
      { tool: "edit", subject: "src/a.ts", state: "doing", since: 1_000 },
    ],
    8_400,
  );
  expect(lines.map(({ role, text }) => `${role}: ${text}`)).toEqual([
    "user: Fix it.",
    "did: Read 2 files",
    "assistant: Found it.",
    "doing: Editing src/a.ts",
  ]);
  expect(lines.at(-1)?.tail).toEqual([["q", "7 s"]]);

  const sent: string[] = [];
  const count = counting(3, (line) => sent.push(line));
  let seconds = 7;
  const running = (): ChatLine[] => [{ role: "doing", text: "x", tail: [["q", `${seconds} s`]] }];
  count(running);
  await Bun.sleep(300);
  // The line he has already says seven seconds, so nothing is sent until that changes.
  expect(sent).toEqual([]);
  seconds = 8;
  await Bun.sleep(600);
  expect(sent).toEqual(["doing\t3\tq8 s"]);
  count(() => [{ role: "assistant", text: "Done." }]);
  seconds = 9;
  await Bun.sleep(300);
  expect(sent).toHaveLength(1);
});

test("the log keeps each step in the place it first took and sends a row only when it changes", () => {
  const sent: string[] = [];
  const log = stepLog(2, (line) => sent.push(line));
  const running: Deed = { tool: "bash", subject: "bun test", state: "doing", since: 0 };
  const read: Deed = { tool: "read", subject: "a.md", state: "did", ms: 400, output: ["one\ttwo"] };
  log.publish([
    ["r", read],
    ["b", running],
  ]);
  log.publish([
    ["r", read],
    ["b", running],
  ]);
  log.publish([["b", { ...running, state: "did", since: undefined, ms: 1_250, note: "3 passed" }]]);
  expect(sent).toEqual([
    "run\t2\t0\tdid\tRead a.md\t0.4 s",
    "run\t2\t1\tdoing\tRunning bun test\t",
    "run\t2\t1\tdid\tRan bun test\t3 passed · 1.3 s",
  ]);
  sent.length = 0;
  for (const index of [0, 1, 2]) log.open(index);
  expect(sent).toEqual(["run-output\t2\t0\tone    two", "run-output\t2\t1\tNo output."]);
});
