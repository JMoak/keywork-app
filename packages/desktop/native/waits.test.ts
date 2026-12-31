// A message sent while a creature works: the two ways it goes, what the engine then holds of it in
// sight, and taking it back. The engine is the home in memory, which says what waits as the real
// one does; the last tests meet the offline sample the same way.
import { afterAll, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import { type Practice, stretch } from "./practice.ts";
import { serverOf } from "./source.ts";
import {
  backFrame,
  type ChatLine,
  chatFrame,
  counting,
  endings,
  liveTalk,
  makeTalk,
  notTakenBack,
  sentWords,
  transcript,
  waitingLine,
  waitingWords,
} from "./talk.ts";
import {
  chatOf,
  eventually,
  handClock,
  heard,
  hex,
  lastOf,
  openedOn,
  pictureDesk,
} from "./testing.ts";
import { contactBook } from "./town.ts";

/** Where a `job` line says whether an agent program works the job. */
const programField = 11;

const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/**
 * A job of Pip's in the garden, at work, open in a window that keeps drafts and pictures. Claude
 * Code works it unless another `model` is named; `saysMore` makes the engine one that tells what
 * contract 1.49 tells.
 */
async function atWork({ saysMore = false, model = "claude/opus" } = {}) {
  const home = fakeHome();
  const { garden } = home;
  garden.saysMore = saysMore;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const desk = pictureDesk();
  made.push(desk.root);
  const window = await openedOn(home, { kept }, desk.drafts, desk.shelf);
  await window.say(`job-open 1 ${jobKey("times")}`);
  garden.begins("times", "Rebuild the form");
  await eventually(() => expect(window.last("chat")).toContain("Rebuild the form"));
  const prompts = () =>
    garden.acts.filter(([act]) => act === "POST /sessions/times/prompt").map(([, body]) => body);
  const taken = () => garden.acts.filter(([act]) => act.startsWith("DELETE ")).map(([act]) => act);
  /** The conversation's lines from his last said words on, each as its role, tail and words. */
  const foot = (count: number) =>
    chatOf(window.last("chat"))
      .slice(-count)
      .map(({ role, tail, text }) => [role, tail, text]);
  return { home, garden, window, prompts, taken, foot, ...desk };
}

const working = ["doing", expect.stringMatching(/^q\d+ s$/), "Working"];
const waits = (number: number) => `q${waitingWords.later}\x1es${number}`;

test("while a job works, his words go into the work now or wait until it is done, and the line by the box says which", async () => {
  const { garden, window, prompts, foot } = await atWork();
  try {
    // Into the work: the engine is asked to take them now, and the work at hand makes way.
    await window.say(`talk-now 1 1 ${hex("Use the short dates")}`);
    expect(prompts().at(-1)).toEqual({ text: "Use the short dates", behavior: "steer" });
    expect(window.last("sent")).toBe("sent\t1\t1\t1\tYour message goes into Pip's work now.");
    await eventually(() => expect(foot(2)).toEqual([["user", "", "Use the short dates"], working]));
    // To wait: the engine holds them, and they stand under the running line, marked.
    await window.say(`talk-send 1 2 ${hex("And sort the list")}`);
    expect(prompts().at(-1)).toEqual({ text: "And sort the list", behavior: "queue" });
    expect(window.last("sent")).toBe(
      "sent\t1\t2\t1\tYour message waits until Pip is done with this.",
    );
    await eventually(() =>
      expect(foot(2)).toEqual([working, ["waiting", waits(1), "And sort the list"]]),
    );
    // Its turn comes: it stands once, said, and nothing waits.
    garden.replies("times", "Short dates it is.");
    garden.takesNext("times");
    await eventually(() =>
      expect(foot(3)).toEqual([
        ["assistant", expect.any(String), "Short dates it is."],
        ["user", "", "And sort the list"],
        working,
      ]),
    );
    await window.settle();
    // On the way from waiting to said it never stood twice.
    for (const line of window.lines.filter((one) => one.startsWith("chat\t1\t")))
      expect(
        chatOf(line).filter(({ text }) => text === "And sort the list").length,
      ).toBeLessThanOrEqual(1);
    // A job at rest starts on his words whichever way they come, and there is nothing to say.
    garden.replies("times", "Sorted.");
    await eventually(() => expect(window.last("chat")).toContain("Sorted."));
    await window.say(`talk-now 1 3 ${hex("Thanks")}`);
    expect(prompts().at(-1)).toEqual({ text: "Thanks", behavior: "steer" });
    expect(window.last("sent")).toBe("sent\t1\t3\t1\t");
    garden.replies("times", "Any time.");
    await eventually(() => expect(window.last("chat")).toContain("Any time."));
    await window.say(`talk-send 1 4 ${hex("One more thing")}`);
    expect(prompts().at(-1)).toEqual({ text: "One more thing", behavior: "queue" });
    expect(window.last("sent")).toBe("sent\t1\t4\t1\t");
  } finally {
    window.dispose();
  }
});

test("while a job waits for his answer nothing goes into its work: his words wait until he has answered", async () => {
  const { garden, window, prompts, foot } = await atWork();
  try {
    garden.requests({
      ...{ sessionId: "times", callId: garden.nextCall(), tool: "bash" },
      arguments: { command: "bun test" },
    });
    await eventually(() => expect(window.last("ask")).toContain("bun test"));
    await window.say(`talk-now 1 1 ${hex("And the address")}`);
    expect(prompts().at(-1)).toEqual({ text: "And the address", behavior: "queue" });
    expect(window.last("sent")).toBe(
      "sent\t1\t1\t1\tYour message waits until Pip is done with this.",
    );
    await eventually(() => expect(foot(1)).toEqual([["waiting", waits(1), "And the address"]]));
  } finally {
    window.dispose();
  }
});

test("what waits stays in sight in the engine's order, and a message taken back leaves its list, the conversation and nothing else", async () => {
  const { garden, window, taken, foot, put, keptFolder } = await atWork();
  try {
    await window.say(`talk-send 1 1 ${hex("Sort the list")}`);
    const draft = put("1-1.png");
    await window.say(`talk-send 1 2 ${hex("As in this sketch")} ${hex(draft)}`);
    await heard(window.lines, "sent\t1\t2\t1\t");
    await eventually(() =>
      expect(foot(3)).toEqual([
        working,
        ["waiting", waits(1), "Sort the list"],
        ["waiting", `q${waitingWords.later}\x1eq1 picture\x1es2`, "As in this sketch"],
      ]),
    );
    // Its picture is at hand all the while: the draft, and then the kept file.
    await eventually(() => expect(existsSync(draft)).toBe(false));
    const [{ path = "" } = {}] = chatOf(window.last("chat")).at(-1)?.pictures ?? [];
    expect([path.startsWith(keptFolder), existsSync(path)]).toEqual([true, true]);

    // The latest is taken back: the engine is asked by the name it gave it, which the window
    // never saw, and the window hears that it went and where its picture is.
    const [first, second] = garden.queued("times").map(({ id }) => id);
    await window.say("talk-back 1 2");
    expect(taken()).toEqual([`DELETE /sessions/times/queue/${second}`]);
    expect(window.last("back")).toBe(`back\t1\t2\t1\t\t1\t${path}`);
    expect(foot(2)).toEqual([working, ["waiting", waits(1), "Sort the list"]]);
    expect(existsSync(path)).toBe(true);
    await window.settle();
    expect(foot(2)).toEqual([working, ["waiting", waits(1), "Sort the list"]]);

    // Taken back once is taken back: neither that number nor one never given reaches the engine.
    for (const number of [2, 7]) {
      await window.say(`talk-back 1 ${number}`);
      expect(window.last("back")).toBe(`back\t1\t${number}\t0\t${notTakenBack.gone}\t0`);
    }
    expect(taken()).toHaveLength(1);

    // Another window took the other back in the same moment: the engine says it holds no such
    // words, and the window is told so.
    const elsewhere = new URL(`${garden.url}/sessions/times/queue/${first}`);
    await garden.answer(elsewhere, { method: "DELETE" });
    window.receive("talk-back 1 1");
    await heard(window.lines, "back\t1\t1\t");
    expect(window.last("back")).toBe(`back\t1\t1\t0\t${notTakenBack.gone}\t0`);
    await eventually(() => expect(foot(1)).toEqual([working]));
    // The work itself was never touched.
    expect(garden.acts.some(([act]) => act.endsWith("/abort"))).toBe(false);
    expect(garden.sessions.get("times")?.working).toBe(true);
  } finally {
    window.dispose();
  }
});

test("only his own words wait in sight, those on their way into the work cannot be taken back, and a late act reaches nothing", async () => {
  const { garden, window, taken, foot } = await atWork();
  try {
    // The fake engine's steered words stay in its list here, as an agent program's do until it
    // has taken them.
    garden.steerEndsTheTurn = false;
    await window.say(`talk-now 1 1 ${hex("Use tabs")}`);
    garden.event("times", "queue.changed", {
      queued: [
        ...garden.queued("times"),
        {
          ...{ id: "t1", text: "The thread is done.", behavior: "queue" },
          origin: { kind: "creature", creature: "moss", thread: "t" },
        },
        {
          ...{ id: "p1", text: "It went on by itself.", behavior: "queue" },
          origin: { kind: "program", agent: "claude" },
        },
        { id: "v1", text: "From the phone", behavior: "queue", origin: { kind: "external" } },
      ],
    });
    await eventually(() =>
      expect(foot(3)).toEqual([
        working,
        ["waiting", `q${waitingWords.now}`, "Use tabs"],
        ["waiting", waits(1), "From the phone"],
      ]),
    );
    // No number, no taking back; and an act of a turn he has left, or one that is no number.
    for (const act of ["talk-back 1 0", "talk-back 1 x", "talk-back 1 1 1", "talk-back 9 1"])
      await window.say(act);
    await window.say("home 2");
    await window.say("talk-back 1 1");
    expect(taken()).toEqual([]);
    expect(window.lines.filter((line) => line.startsWith("back\t"))).toEqual([]);
  } finally {
    window.dispose();
  }
});

test("he leaves the job and comes back: what waits is in sight again, and what was taken up meanwhile is not", async () => {
  const { garden, window, foot } = await atWork();
  try {
    await window.say(`talk-send 1 1 ${hex("Sort the list")}`);
    await eventually(() => expect(foot(1)).toEqual([["waiting", waits(1), "Sort the list"]]));
    // The engine says what waits only as it changes, so the reader remembers it for him.
    await window.say("home 2");
    await window.say(`job-open 3 ${jobKey("times")}`);
    await eventually(() =>
      expect(foot(2)).toEqual([working, ["waiting", waits(1), "Sort the list"]]),
    );
    // Its turn comes while he is elsewhere: when he is back it is said, and waits no more.
    await window.say("home 4");
    garden.replies("times", "Rebuilt.");
    garden.takesNext("times");
    await window.settle();
    await window.say(`job-open 5 ${jobKey("times")}`);
    await eventually(() =>
      expect(foot(3)).toEqual([
        ["assistant", expect.any(String), "Rebuilt."],
        ["user", "", "Sort the list"],
        working,
      ]),
    );
    await window.settle();
    expect(chatOf(window.last("chat")).some(({ role }) => role === "waiting")).toBe(false);
  } finally {
    window.dispose();
  }
});

test("what the desk remembered is doubted: a job at rest holds nothing, and words he has said since were taken up", async () => {
  const { door, transport, garden, home } = fakeHome();
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const { talk } = await serverOf(garden.root, door, transport);
  const [pip] = await contactBook((await serverOf(home.root, door, transport)).client).read();
  if (!pip) throw new Error("Nobody to talk to");
  const remembered = [
    { id: "q1", text: "Sort the list", behavior: "queue" as const },
    { id: "q2", text: "And the address", behavior: "queue" as const },
  ];
  const opened = (workingSince: () => number | undefined) => {
    const lines: string[] = [];
    const told: unknown[] = [];
    const conversation = liveTalk(
      talk,
      pip,
      "times",
      1,
      (line) => lines.push(line),
      undefined,
      undefined,
      {
        workingSince,
        waited: { queued: remembered, at: 1 },
        waits: (held) => told.push(held.queued.map(({ id }) => id)),
      },
    );
    const waiting = () =>
      chatOf(lastOf(lines, "chat"))
        .filter(({ role }) => role === "waiting")
        .map(({ text }) => text);
    return { conversation, lines, told, waiting };
  };
  // Nothing is at work there: whatever waited has long been taken up.
  const rested = opened(() => undefined);
  try {
    await heard(rested.lines, "chat\t1\t1\t");
    expect(rested.waiting()).toEqual([]);
    expect(rested.told).toEqual([[]]);
  } finally {
    rested.conversation.dispose();
  }
  // It is at work on other words: both stand, as remembered.
  garden.begins("times", "Rebuild the form");
  const busy = opened(() => Date.now());
  try {
    await eventually(() => expect(busy.waiting()).toEqual(["Sort the list", "And the address"]));
    expect(busy.told).toEqual([]);
  } finally {
    busy.conversation.dispose();
  }
  // It took the first up while nobody listened, and is at work on it: only the second stands.
  garden.replies("times", "Rebuilt.");
  garden.begins("times", "Sort the list");
  const later = opened(() => Date.now());
  try {
    await eventually(() => expect(later.waiting()).toEqual(["And the address"]));
    expect(later.told).toEqual([["q2"]]);
    // The engine's own word settles it for good.
    garden.event("times", "queue.changed", { queued: [] });
    await eventually(() => expect(later.waiting()).toEqual([]));
    expect(later.told.at(-1)).toEqual([]);
  } finally {
    later.conversation.dispose();
  }
});

test("a turn that only made way for his words draws no line, live or read again, and a real stop says so plainly", async () => {
  const { garden, window, foot } = await atWork({ saysMore: true });
  const said = () => chatOf(window.last("chat")).map(({ role, text }) => [role, text]);
  try {
    const done = garden.steps("times", "bash", { command: "ping gate" });
    await eventually(() =>
      expect(foot(1)).toEqual([["doing", expect.any(String), "Running ping gate"]]),
    );
    garden.steerEndsTheTurn = false;
    await window.say(`talk-now 1 1 ${hex("And say kettle")}`);
    await eventually(() =>
      expect(foot(2)).toEqual([
        ["doing", expect.any(String), "Running ping gate"],
        ["waiting", `q${waitingWords.now}`, "And say kettle"],
      ]),
    );
    done("gate answered");
    garden.interrupted("times", true);
    expect(garden.takesNext("times")).toBe(true);
    const inTheWork = [
      ["user", "Rebuild the form"],
      ["did", "Ran ping gate"],
      ["user", "And say kettle"],
      ["doing", "Working"],
    ];
    await eventually(() => expect(said()).toEqual(inTheWork));
    await window.settle();
    expect(said()).toEqual(inTheWork);
    // Not one frame on the way said that anything stopped.
    const frames = window.lines.filter((line) => line.startsWith("chat\t1\t"));
    expect(frames.some((line) => /Stopped|interrupted/.test(line))).toBe(false);
    garden.replies("times", "kettle");
    const answered = [
      ["user", "Rebuild the form"],
      ["did", "Ran ping gate"],
      ["user", "And say kettle"],
      ["assistant", "kettle"],
    ];
    await eventually(() => expect(said()).toEqual(answered));
    // The history, read again, tells the same: the turn's own mark says it only made way.
    expect(garden.sessions.get("times")?.outcomes).toEqual([
      { index: 0, entryId: "p0", outcome: "interrupted", madeWay: true },
    ]);
    await window.say("home 2");
    await window.say(`job-open 3 ${jobKey("times")}`);
    await eventually(() => expect(said()).toEqual(answered));

    // He stops the work himself: that is an ending, and it says so in plain words.
    garden.begins("times", "Now the footer");
    await eventually(() => expect(window.last("chat")).toContain("Now the footer"));
    await window.say("stop 3");
    await eventually(() => expect(said().at(-1)).toEqual(["status", endings.stopped]));
    await window.say("home 4");
    await window.say(`job-open 5 ${jobKey("times")}`);
    await eventually(() =>
      expect(said().slice(-2)).toEqual([
        ["user", "Now the footer"],
        ["status", "Stopped before it was done."],
      ]),
    );
  } finally {
    window.dispose();
  }
});

test("stopping before a command runs marks it skipped in the conversation and log, even after reopening", async () => {
  const { garden, window, foot } = await atWork({ model: "ollama/llama3", saysMore: true });
  const callId = garden.nextCall();
  const call = {
    type: "tool-call",
    callId,
    name: "bash",
    arguments: { command: "bun test" },
  } as const;
  const skipped = (turn: number) => {
    expect(foot(2)).toEqual([
      ["slip", "qskipped\x1es0", "Wanted to run bun test"],
      ["status", "", endings.stopped],
    ]);
    expect(window.last("run")).toBe(`run\t${turn}\t0\tslip\tWanted to run bun test\tskipped`);
  };
  try {
    const job = garden.sessions.get("times");
    if (!job) throw new Error("Missing garden job");
    garden.event("times", "turn.delta", { delta: { type: "tool-call", call } });
    job.messages.push(
      { role: "assistant", parts: [call] },
      {
        role: "tool",
        parts: [
          { type: "tool-result", callId, output: "interrupted before execution", isError: true },
        ],
      },
    );
    await window.say("stop 1");
    await eventually(() => skipped(1));
    await window.say("home 2");
    await window.say(`job-open 3 ${jobKey("times")}`);
    await eventually(() => skipped(3));
    expect(window.lines.some((line) => line.includes("Ran bun test"))).toBe(false);
    await window.say("run-open 3 0");
    expect(window.last("run-output")).toBe("run-output\t3\t0\tinterrupted before execution");
  } finally {
    window.dispose();
  }
});

test("an engine that does not say a turn made way is drawn as it tells it, in plain words", async () => {
  // The engines released so far end the listening turn without saying why. The window has no
  // way to tell that from a stop, so the line stands; the engine's own word for it does not.
  const made = (text: string, outcome: "interrupted" | "failed" | "shutdown", madeWay = false) =>
    transcript(
      {
        entries: [
          { kind: "user", text: "Rebuild the form", replay: true },
          {
            ...{ kind: "ending", outcome, text, prompt: undefined, replay: true },
            ...(madeWay && { madeWay: true }),
          },
          { kind: "user", text: "And say kettle", replay: true },
        ],
      } as never,
      "Pip",
    ).map(({ role, text: words }) => [role, words]);
  const around = (line: string[]) => [
    ["user", "Rebuild the form"],
    line,
    ["user", "And say kettle"],
  ];
  expect(made("interrupted", "interrupted")).toEqual(
    around(["status", "Stopped before it was done."]),
  );
  expect(made("interrupted", "interrupted", true)).toEqual([
    ["user", "Rebuild the form"],
    ["user", "And say kettle"],
  ]);
  // A failure the engine gave no reason for; one it did give stands in its own words.
  expect(made("the turn failed", "failed")).toEqual(
    around(["failure", "It could not finish this."]),
  );
  expect(made("the provider fell over", "failed")).toEqual(
    around(["failure", "the provider fell over"]),
  );
  expect(made("the server stopped while this turn ran", "shutdown")).toEqual(
    around(["status", "Stopped before it was done: Stead's engine went away."]),
  );
  expect(Object.values(endings).join(" ")).not.toMatch(/turn|interrupt|server/i);
});

test("a step still running when the turn made way goes on, and one before a real stop was cut", () => {
  const run = { callId: "c", name: "bash", subject: "ping gate", phase: "running" };
  const step = (callId: string) => ({ kind: "tool", run: { ...run, callId } });
  const ending = (madeWay: boolean) => ({
    ...{ kind: "ending", outcome: "interrupted", text: "interrupted", replay: false },
    ...(madeWay && { madeWay: true }),
  });
  const lines = (madeWay: boolean) =>
    transcript(
      {
        turn: { startedAt: "2026-12-25T10:00:00Z", userText: "And say kettle" },
        entries: [step("first"), ending(madeWay), { kind: "user", text: "And say kettle" }],
      } as never,
      "Pip",
    ).map(({ role, text }) => [role, text]);
  expect(lines(true)).toEqual([
    ["doing", "Running ping gate"],
    ["user", "And say kettle"],
    ["doing", "Working"],
  ]);
  expect(lines(false)).toEqual([
    ["slip", "Running ping gate"],
    ["status", "Stopped before it was done."],
    ["user", "And say kettle"],
    ["doing", "Working"],
  ]);
});

test("an engine that says what waits is believed at every read: a message already waiting when the window opened shows at once", async () => {
  for (const saysMore of [true, false]) {
    const home = fakeHome();
    const { garden } = home;
    garden.saysMore = saysMore;
    garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
    garden.begins("times", "Rebuild the form");
    // Another window of his sent words to wait before this one was opened.
    const prompt = new URL(`${garden.url}/sessions/times/prompt`);
    const body = JSON.stringify({ text: "Sort the list", behavior: "queue" });
    await garden.answer(prompt, { method: "POST", body });
    const kept = heldPicks();
    kept.keep({ project: "garden-id", projects: {} });
    const window = await openedOn(home, { kept });
    try {
      await window.say(`job-open 1 ${jobKey("times")}`);
      await window.settle();
      const waiting = () =>
        chatOf(window.last("chat"))
          .filter(({ role }) => role === "waiting")
          .map(({ tail, text }) => [tail, text]);
      // An engine that does not say leaves it unseen until the list next changes.
      expect(waiting()).toEqual(saysMore ? [[waits(1), "Sort the list"]] : []);
      await window.say(`talk-send 1 1 ${hex("And the address")}`);
      await eventually(() =>
        expect(waiting()).toEqual([
          [waits(1), "Sort the list"],
          [waits(2), "And the address"],
        ]),
      );
      // Read again after it changed elsewhere, with no event heard of it: the read is the truth.
      if (saysMore) {
        await window.say("home 2");
        const [first] = garden.queued("times");
        await garden.answer(new URL(`${garden.url}/sessions/times/queue/${first?.id}`), {
          method: "DELETE",
        });
        await window.say(`job-open 3 ${jobKey("times")}`);
        await eventually(() => expect(waiting()).toEqual([[waits(1), "And the address"]]));
      }
    } finally {
      window.dispose();
    }
  }
});

test("an event newer than the history's read wins over what the read says waits", async () => {
  const { door, transport, garden, home } = fakeHome();
  garden.saysMore = true;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  garden.begins("times", "Rebuild the form");
  const { talk } = await serverOf(garden.root, door, transport);
  const [pip] = await contactBook((await serverOf(home.root, door, transport)).client).read();
  if (!pip) throw new Error("Nobody to talk to");
  // The first read of the history is held back while the desk hears, on another stream of the
  // same server, an event newer than that read will be.
  const held = Promise.withResolvers<void>();
  const slow = {
    ...talk,
    async session(id: string) {
      const detail = await talk.session(id);
      await held.promise;
      return detail;
    },
  };
  const lines: string[] = [];
  const conversation = liveTalk(
    slow,
    pip,
    "times",
    1,
    (line) => lines.push(line),
    undefined,
    undefined,
    {
      workingSince: () => Date.now(),
    },
  );
  const waiting = () =>
    chatOf(lastOf(lines, "chat"))
      .filter(({ role }) => role === "waiting")
      .map(({ text }) => text);
  try {
    await Bun.sleep(20);
    const newer = { id: "q9", text: "Heard since", behavior: "queue" as const };
    conversation.waits?.({ queued: [newer], at: 1_000 });
    held.resolve();
    await eventually(() => expect(waiting()).toEqual(["Heard since"]));
    // An older telling that comes late, from a stream that lags, undoes nothing.
    conversation.waits?.({ queued: [], at: 999 });
    await Bun.sleep(150);
    expect(waiting()).toEqual(["Heard since"]);
  } finally {
    conversation.dispose();
  }
});

test("his words go into the work only where an agent program takes them: a job the engine works itself only ever keeps them", async () => {
  // Claude Code works this one: the window is told so, and his words may go into its work.
  const programs = await atWork();
  try {
    expect(programs.window.last("job").split("\t")[programField]).toBe("1");
  } finally {
    programs.window.dispose();
  }
  // No program stands behind this model: the engine works the job itself, and sending into its
  // work would cut the step in flight. The window is told, and the reader holds the line too.
  const { garden, window, prompts, foot } = await atWork({ model: "ollama/llama3" });
  try {
    expect(window.last("job").split("\t")[programField]).toBe("0");
    const done = garden.steps("times", "bash", { command: "bun test" });
    await window.say(`talk-now 1 1 ${hex("Use the short dates")}`);
    expect(prompts().at(-1)).toEqual({ text: "Use the short dates", behavior: "queue" });
    expect(window.last("sent")).toBe(
      "sent\t1\t1\t1\tYour message waits until Pip is done with this.",
    );
    await eventually(() =>
      expect(foot(2)).toEqual([
        ["doing", expect.any(String), "Running bun test"],
        ["waiting", waits(1), "Use the short dates"],
      ]),
    );
    // Nothing was cut, and what waits can be taken back as anywhere.
    expect(garden.acts.some(([act]) => act.endsWith("/abort"))).toBe(false);
    expect(garden.sessions.get("times")?.working).toBe(true);
    await window.say("talk-back 1 1");
    expect(window.last("back")).toBe("back\t1\t1\t1\t\t0");
    done("ok");
  } finally {
    window.dispose();
  }
});

test("a history read in the middle of its work does not make the window forget that the job works", async () => {
  const { garden, window, foot } = await atWork();
  try {
    const done = garden.steps("times", "bash", { command: "bun test" });
    await eventually(() =>
      expect(foot(1)).toEqual([["doing", expect.stringMatching(/^q\d+ s/), "Running bun test"]]),
    );
    // The engine folds earlier messages away while it works: the history is read again, and the
    // history never says that a turn runs.
    garden.event("times", "session.tree", {});
    await window.settle();
    await Bun.sleep(150);
    expect(foot(1)).toEqual([["doing", expect.stringMatching(/^q\d+ s/), "Running bun test"]]);
    expect(window.last("run")).toStartWith("run\t1\t0\tdoing\tRunning bun test");
    // The step ends, and with no step at hand the running line stands.
    done(" 12 pass");
    await eventually(() =>
      expect(foot(2)).toEqual([
        ["did", expect.stringContaining("12 passed"), "Ran bun test"],
        working,
      ]),
    );
    // The same read after the work is over forgets it, as it should.
    garden.replies("times", "All green.");
    await eventually(() => expect(window.last("chat")).toContain("All green."));
    garden.event("times", "session.tree", {});
    await window.settle();
    await Bun.sleep(150);
    expect(chatOf(window.last("chat")).some(({ role }) => role === "doing")).toBe(false);
  } finally {
    window.dispose();
  }
});

test("the window's lines for the two ways and for taking back are read strictly", () => {
  const sent: unknown[][] = [];
  const back: number[] = [];
  const talk = makeTalk(() => ({
    send: (...given) => void sent.push(given),
    back: (number) => void back.push(number),
    answer() {},
    reply() {},
    write() {},
    stop() {},
    change() {},
    run() {},
    dispose() {},
  }));
  const file = "C:\\Stead\\native-drafts\\1-1.png";
  talk.receive(`job-open 1 ${jobKey("times")}`);
  talk.receive(`talk-send 1 1 ${hex("Later")}`);
  talk.receive(`talk-now 1 2 ${hex("Now")}`);
  talk.receive(`talk-now 1 3 - ${hex(file)}`);
  talk.receive(`talk-send 1 4 ${hex("Later")} ${hex(file)}`);
  // The line he always sent says no way: it waits, as it always did.
  expect(sent).toEqual([
    [1, "Later"],
    [2, "Now", [], "now"],
    [3, "", [file], "now"],
    [4, "Later", [file]],
  ]);
  for (const bad of [
    "talk-now 1 5",
    "talk-now 2 5 6869",
    "talk-now 1 0 6869",
    "talk-steer 1 5 6869",
    "talk-queue 1 5 6869",
    "talk-back 1",
    "talk-back 1 0",
    "talk-back 1 -1",
    "talk-back 1 1.5",
    "talk-back 1 one",
    "talk-back 1 1 2",
    "talk-back 2 1",
  ])
    talk.receive(bad);
  expect(sent).toHaveLength(4);
  expect(back).toEqual([]);
  talk.receive("talk-back 1 12");
  expect(back).toEqual([12]);
  talk.dispose();
});

test("waiting words stand under everything in the conversation's frame, and the running line counts on over them", async () => {
  const doing = (seconds: number): ChatLine => ({
    role: "doing",
    text: "Running bun test",
    tail: [["q", `${seconds} s`]],
  });
  const held = [
    waitingLine({ text: "Use tabs", pictures: [], way: "now" }),
    waitingLine({
      text: "As in this\nsketch",
      pictures: [{ path: "C:\\kept\\a.png", width: 640, height: 360 }],
      way: "later",
      number: 3,
    }),
  ];
  // A message on its way into the work has no number; one that waits has the one it is taken
  // back by, after its tail, where a step has its place in the log.
  expect(chatFrame(2, true, "Pip", [doing(7), ...held], () => 5).split("\t")).toEqual([
    ...["chat", "2", "1", "Pip", "3"],
    ...["doing", "q7 s", "Running bun test"],
    ...["waiting", "qgoes into the work now", "Use tabs"],
    ...["waiting", "qwaits until this is done\x1eq1 picture\x1es3", "As in this\x1fsketch"],
    ...["1", "2", "1", "C:\\kept\\a.png", "640", "360"],
  ]);
  // In a conversation they come after what is said, what is done and what is being done.
  const lines = transcript(
    {
      entries: [{ kind: "user", text: "Rebuild the form", replay: false }],
      turn: { startedAt: new Date().toISOString(), userText: "Rebuild the form" },
    } as never,
    "Pip",
    { waiting: [{ text: "Sort the list", pictures: [], way: "later", number: 1 }] },
  );
  expect(lines.map(({ role }) => role)).toEqual(["user", "doing", "waiting"]);
  expect(lines.at(-1)).toMatchObject({ text: "Sort the list", waits: 1 });

  const sent: string[] = [];
  const count = counting(2, (line) => sent.push(line));
  let seconds = 7;
  count(() => [doing(seconds), ...held]);
  seconds = 8;
  await Bun.sleep(600);
  expect(sent).toEqual(["doing\t2\tq8 s"]);
  count(() => []);
  // What the window hears of a message taken back: its number, whether it went, why not, how
  // many pictures it had and where those at hand are.
  expect(backFrame(2, 3, true, "", ["C:\\kept\\a.png", ""])).toBe(
    "back\t2\t3\t1\t\t2\tC:\\kept\\a.png",
  );
  expect(backFrame(2, 3, false, "Not\tthere\n")).toBe("back\t2\t3\t0\tNot there \t0");
});

test("nothing he reads about the two ways is in the engine's words", () => {
  const read = [
    sentWords("now", "Pip"),
    sentWords("later", "Moss"),
    ...Object.values(waitingWords),
    ...Object.values(notTakenBack),
  ];
  expect(read).toEqual([
    "Your message goes into Pip's work now.",
    "Your message waits until Moss is done with this.",
    "waits until this is done",
    "goes into the work now",
    "That message was no longer waiting. Nothing was taken back.",
    "Could not take it back. Check the conversation.",
  ]);
  for (const words of read) expect(words).not.toMatch(/steer|queue|turn|behaviou?r|prompt/i);
});

/**
 * The sample with a clock the test steps by hand: its creatures do nothing until the test lets
 * their time pass, so each is found at exactly the step the test is about, on any machine.
 */
function sample(practice: Practice) {
  const lines: string[] = [];
  const time = handClock();
  const stepped = { ...practice, clock: time.clock };
  const channel = session("", (line) => lines.push(line), undefined, undefined, stepped);
  channel.receive("refresh");
  // The running line's seconds and its step's place in the log are not what these tests are about.
  const foot = (count: number) =>
    chatOf(lastOf(lines, "chat"))
      .slice(-count)
      .map(({ role, tail, text }) => [role, role === "doing" ? "" : tail, text]);
  /** Whether the open conversation's running line says this. */
  const doing = (words: string) =>
    chatOf(lastOf(lines, "chat")).some(({ role, text }) => role === "doing" && text === words);
  return { ...channel, lines, foot, doing, pass: time.pass };
}

test("the sample takes his words both ways, keeps what waits in sight and gives back what he takes back", async () => {
  const { lines, receive, dispose, foot, doing, pass } = sample({});
  try {
    await Bun.sleep(0);
    receive(`job-open 1 ${jobKey("sample-times")}`);
    // At rest in all but name, it starts on his words, and there is nothing to say of the way.
    receive(`talk-now 1 1 ${hex("And the address")}`);
    expect(lastOf(lines, "sent")).toBe("sent\t1\t1\t1\t");
    // It reads, and stays at that until the test lets its time go on.
    expect(doing("Reading invitation.md")).toBe(false);
    pass(stretch.read);
    expect(doing("Reading invitation.md")).toBe(true);
    // Now it works. Words sent to wait are held, numbered, in their order; the sample's numbers
    // run through all its jobs, and Moss's job holds the first.
    receive(`talk-send 1 2 ${hex("Make the heading larger")}`);
    expect(lastOf(lines, "sent")).toBe(
      "sent\t1\t2\t1\tYour message waits until Pip is done with this.",
    );
    receive(`talk-send 1 3 ${hex("And the footer smaller")}`);
    expect(foot(3)).toEqual([
      ["doing", "", "Reading invitation.md"],
      ["waiting", waits(2), "Make the heading larger"],
      ["waiting", waits(3), "And the footer smaller"],
    ]);
    // The latest is taken back, and only that; what Moss's job holds is not this job's to take.
    receive("talk-back 1 3");
    expect(lastOf(lines, "back")).toBe("back\t1\t3\t1\t\t0");
    for (const number of [3, 1]) {
      receive(`talk-back 1 ${number}`);
      expect(lastOf(lines, "back")).toBe(`back\t1\t${number}\t0\t${notTakenBack.gone}\t0`);
    }
    expect(foot(2)).toEqual([
      ["doing", "", "Reading invitation.md"],
      ["waiting", waits(2), "Make the heading larger"],
    ]);
    // Words sent into the work are said at once, over what still waits, and it works on.
    receive(`talk-now 1 4 ${hex("Use the short dates")}`);
    expect(lastOf(lines, "sent")).toBe("sent\t1\t4\t1\tYour message goes into Pip's work now.");
    expect(foot(2)).toEqual([
      ["user", "qnow", "Use the short dates"],
      ["waiting", waits(2), "Make the heading larger"],
    ]);
    // When it is done with that, what waited is said in its turn and waits no more.
    const said = () =>
      lines.some(
        (line) =>
          line.startsWith("chat\t") &&
          chatOf(line).some(
            ({ role, text }) => role === "user" && text === "Make the heading larger",
          ),
      );
    expect(said()).toBe(false);
    // Its time passes a step of its reply at a time, until it has taken up what waited.
    for (let steps = 0; steps < 2_000 && !said(); steps++) pass(stretch.stream);
    expect(said()).toBe(true);
    expect(chatOf(lastOf(lines, "chat")).some(({ role }) => role === "waiting")).toBe(false);
    expect(lastOf(lines, "job").split("\t")[6]).toBe("1");
  } finally {
    dispose();
  }
});

test("the sample stands at the step the test's clock put it, however long the machine then takes", async () => {
  const { lines, receive, dispose, foot, doing, pass } = sample({});
  try {
    await Bun.sleep(0);
    receive(`job-open 1 ${jobKey("sample-times")}`);
    receive(`talk-now 1 1 ${hex("And the address")}`);
    pass(stretch.read);
    expect(doing("Reading invitation.md")).toBe(true);
    // A machine that sleeps here for longer than the sample's whole reply would take by the
    // real clock finds it where it was: not a line has come meanwhile.
    const said = lines.length;
    await Bun.sleep(250);
    expect(lines.length).toBe(said);
    expect(foot(1)).toEqual([["doing", "", "Reading invitation.md"]]);
    // Its next step comes with its own moment, and not a moment sooner.
    pass(stretch.check - stretch.read - 1);
    expect(doing("Reading invitation.md")).toBe(true);
    pass(1);
    expect(doing("Running bun test")).toBe(true);
  } finally {
    dispose();
  }
});

test("the sample has a job no agent program works: it is told so, and words sent while it works only ever wait", async () => {
  const { lines, receive, dispose, foot, doing, pass } = sample({ busy: true });
  const program = () => lastOf(lines, "job").split("\t")[programField];
  try {
    await Bun.sleep(0);
    // Claude Code works the first; the engine works the other itself, on this computer's model.
    receive(`job-open 1 ${jobKey("sample-busy-1")}`);
    expect(lastOf(lines, "job").split("\t").slice(7, 9)).toEqual(["Claude", "Opus 5.6"]);
    expect(program()).toBe("1");
    receive(`job-open 2 ${jobKey("sample-busy-6")}`);
    expect(lastOf(lines, "job").split("\t").slice(6, 9)).toEqual([
      ...["1", "This computer", "Small local model"],
    ]);
    expect(program()).toBe("0");
    // It starts on his words, and then it works: whatever the window asks, they wait.
    receive(`talk-send 2 1 ${hex("How many are left on plot 9?")}`);
    pass(stretch.read);
    expect(doing("Reading invitation.md")).toBe(true);
    receive(`talk-now 2 2 ${hex("And on plot 10?")}`);
    expect(lastOf(lines, "sent")).toMatch(/^sent\t2\t2\t1\tYour message waits until \S+ is done/);
    expect(foot(2)).toEqual([
      ["doing", "", "Reading invitation.md"],
      ["waiting", waits(3), "And on plot 10?"],
    ]);
  } finally {
    dispose();
  }
});

test("the samples open with words that wait, so the window's stills and its own check meet them", async () => {
  const quiet = sample({});
  try {
    await Bun.sleep(0);
    quiet.receive(`job-open 1 ${jobKey("sample-sundays")}`);
    expect(quiet.foot(2)).toEqual([
      ["doing", "", "Running bun test hours"],
      ["waiting", waits(1), "Keep Saturday's hours as they are."],
    ]);
    // He stops the work: what waited behind it is taken up next, as the engine takes it.
    quiet.receive("stop 1");
    expect(quiet.foot(2)).toEqual([
      ["status", "", "You stopped the work."],
      ["user", "qnow", "Keep Saturday's hours as they are."],
    ]);
    quiet.pass(stretch.read);
    expect(quiet.doing("Reading invitation.md")).toBe(true);
    expect(lastOf(quiet.lines, "job").split("\t")[6]).toBe("1");
  } finally {
    quiet.dispose();
  }
  const busy = sample({ busy: true });
  try {
    await Bun.sleep(0);
    busy.receive(`job-open 1 ${jobKey("sample-busy-1")}`);
    const held = chatOf(lastOf(busy.lines, "chat")).filter(({ role }) => role === "waiting");
    expect(held.map(({ tail, text, pictures }) => [tail, text, pictures])).toEqual([
      [waits(1), "Count the places for the evening walk too.", []],
      [
        `q${waitingWords.later}\x1eq1 picture\x1es2`,
        "And mark the plots that are full, as on this sketch.",
        // Its file is written with the sample's other pictures once a window has a folder;
        // until then it has none.
        [{ path: expect.stringMatching(/^$|sketch\.png$/), width: 360, height: 360 }],
      ],
    ]);
  } finally {
    busy.dispose();
  }
});
