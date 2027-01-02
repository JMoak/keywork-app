import { expect, mock, test } from "bun:test";
import { feedItem } from "../../ui/src/feed/testing.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks, withPick } from "./kept.ts";
import { noDrafts, type Pictures } from "./pictures.ts";
import { choicesOf, hex, openedOn, until } from "./testing.ts";

function withWork() {
  const home = fakeHome();
  home.garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  home.kitchen.seat({ id: "menu", title: "Print the menu", creature: "moss", working: true });
  return home;
}

test("every job is listed with its creature, its project and how it stands, whichever server holds it", async () => {
  const home = withWork();
  home.items.push(
    feedItem("t", 1, { session: "times", creature: "pip", title: "The times", state: "earned" }),
  );
  const window = await openedOn(home);
  try {
    const told = () =>
      window.rows().map(({ title, project, short, state }) => [title, project, short, state]);
    expect(told().sort()).toEqual([
      ["Conversation with Moss", "At home", "Moss", "idle"],
      ["Conversation with Pip", "At home", "Pip", "idle"],
      ["Print the menu", "kitchen", "Moss", "working"],
      ["Show the times", "garden", "Pip", "delivered"],
    ]);
    // Neither an id nor a folder of the engine's reaches the window.
    expect(window.lines.join("\n")).not.toMatch(/pip-home|garden-id|test-only/);
    home.kitchen.requests({ sessionId: "menu", callId: "c1", tool: "bash", arguments: {} });
    await window.settle();
    expect(told()[0]).toEqual(["Print the menu", "kitchen", "Moss", "needs-you"]);
  } finally {
    window.dispose();
  }
});

test("a job is opened, spoken to and stopped on the server that holds it, and only that one is started", async () => {
  const home = withWork();
  home.kitchen.interrupted("menu");
  const window = await openedOn(home);
  try {
    expect([...home.open]).toEqual([home.home.root]);
    await window.say(`job-open 1 ${jobKey("times")}`);
    expect([...home.open]).toEqual([home.home.root, home.garden.root]);
    expect(home.garden.heardBy()).toBe(1);
    expect(window.last("job").split("\t").slice(3, 9)).toEqual([
      ...["Show the times", "garden", "main", "0"],
      ...["Claude", "Opus 5.6"],
    ]);
    await window.say(`talk-send 1 1 ${hex("And on Sundays?")}`);
    // That it was sent shows in the conversation, so there is nothing to say about it.
    expect(window.last("sent")).toBe("sent\t1\t1\t1\t");
    expect(window.last("job").split("\t")[6]).toBe("1");
    await window.say("stop 1");
    expect(home.garden.acts.map(([act]) => act)).toEqual([
      "POST /sessions/times/prompt",
      "POST /sessions/times/abort",
    ]);
    expect([...home.home.acts, ...home.kitchen.acts]).toEqual([]);
    await window.say("home 2");
    expect(home.garden.heardBy()).toBe(0);
  } finally {
    window.dispose();
  }
});

test("a project that does not answer keeps its rows, says so when opened, and holds up nothing else", async () => {
  const home = withWork();
  home.kitchen.answering = false;
  const window = await openedOn(home);
  try {
    expect(window.rows().map(({ title, state }) => [title, state])).toContainEqual([
      "Print the menu",
      "idle",
    ]);
    await window.say(`job-open 1 ${jobKey("menu")}`);
    expect(window.last("chat")).toBe(
      "chat\t1\t0\tMoss\t1\tnotice\t\tkitchen did not open: its engine did not start.",
    );
    expect(window.last("notice")).toBe("notice\t1\t\tretry");
    await window.say(`job-open 2 ${jobKey("times")}`);
    expect(window.last("chat")).toStartWith("chat\t2\t1\tPip\t");
  } finally {
    window.dispose();
  }
});

test("the pickers offer the programs' own models, efforts and modes, in their words and order", async () => {
  const home = withWork();
  const [codex, claude] = home.models.agents;
  if (!codex || !claude) throw new Error("Two programs are signed in");
  const gemma = { kind: "ollama", health: { state: "up" }, models: [{ id: "gemma" }] };
  home.models.market = [...home.models.market, gemma] as typeof home.models.market;
  home.models.agents.push(
    { ...claude, id: "other", label: "Other", standing: "missing", models: [] },
    { ...claude, id: "third", label: "Third", standing: "signed-out", detail: "Run `third in`" },
  );
  const window = await openedOn(home, {
    kept: { ...heldPicks(), now: { project: "garden-id", projects: {} } },
  });
  try {
    expect(window.picks()).toEqual([
      "project|garden|",
      "creature|Pip|",
      "agent|Codex|GPT-5.5",
      "effort|Medium|",
      "asks|Your own settings|",
    ]);
    expect(await window.list("agent")).toEqual([
      "Codex|GPT-5.5|For complex work|default|1",
      "Codex|GPT-5.5 mini|||0",
      "Claude|Opus 5.6|Most capable|default|0",
      "Claude|Haiku 4.5|||0",
      "ollama|gemma|||0",
      // What cannot be used is told and takes no press.
      "|Other|Not installed on this computer||2",
      "|Third|Run `third in`||2",
    ]);
    expect(await window.list("effort")).toEqual([
      ...["|Low|||0", "|Medium||default|1", "|High|||0", "|Xhigh|||0"],
    ]);
    expect(await window.list("asks")).toEqual([
      "|Your own settings||default|1",
      "|Auto|Works in this folder, and asks to go beyond it||0",
      "|Read only|||0",
    ]);
    expect(await window.list("project")).toEqual([
      "|garden|/work/garden||1",
      "|kitchen|/work/kitchen||0",
      "|No project|Stays with the creature at home||0",
      "|Choose a folder…|||0",
    ]);
  } finally {
    window.dispose();
  }
});

test("what he picks for the next job is kept for its project and program, and a model without efforts has no picker for them", async () => {
  const home = withWork();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  const next = () => window.picks().slice(2);
  try {
    await window.take("effort", 2);
    await window.take("asks", 1);
    await window.take("agent", 2);
    expect(next()).toEqual(["agent|Claude|Opus 5.6", "effort|High|", "asks|Your own settings|"]);
    await window.take("asks", 3);
    await window.take("agent", 3);
    expect(next()).toEqual(["agent|Claude|Haiku 4.5", "asks|Plan|"]);
    // Going back to a program finds it as he left it.
    await window.take("agent", 0);
    expect(next()).toEqual(["agent|Codex|GPT-5.5", "effort|High|", "asks|Auto|"]);
    // Another project takes the model along, and never the mode.
    await window.take("project", 1);
    expect(next()).toEqual(["agent|Codex|GPT-5.5", "effort|High|", "asks|Your own settings|"]);
    expect(kept.now.projects["garden-id"]).toEqual({
      program: "codex",
      programs: {
        codex: { model: "codex/gpt-5.5", effort: "high", mode: "auto" },
        claude: { model: "claude/haiku", effort: undefined, mode: "plan" },
      },
    });
  } finally {
    window.dispose();
  }
});

test("new work starts in the chosen project with what he picked, and the window goes into it", async () => {
  const home = withWork();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  try {
    await window.take("agent", 2);
    await window.take("effort", 3);
    await window.take("asks", 2);
    await window.say(`job-new 1 ${hex("Close on Mondays")}`);
    const [thread] = home.home.acts.filter(([act]) => act.endsWith("/threads"));
    expect(thread).toEqual([
      "POST /creatures/pip/projects/garden-id/threads",
      {
        requestId: expect.any(String),
        text: "Close on Mondays",
        model: "claude/opus",
        effort: "max",
        mode: "acceptEdits",
      },
    ]);
    expect(window.last("job").split("\t").slice(1, 9)).toEqual([
      ...["1", jobKey("pip-2-garden-id"), "Close on Mondays", "garden", "main", "1"],
      ...["Claude", "Opus 5.6"],
    ]);
    expect(window.last("chat")).toContain("\tuser\t\tClose on Mondays");
    expect(window.picks()).toEqual(["agent|Claude|Opus 5.6", "effort|Max|", "asks|Accept edits|"]);
  } finally {
    window.dispose();
  }
});

test("the same words sent again after a lost answer start one job, and a refusal is told in the engine's words", async () => {
  const home = withWork();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  let lost = true;
  const snapshot = await home.snapshot({ kept });
  const start = snapshot.setup?.startCreatureProjectThread;
  if (!snapshot.setup || !start) throw new Error("Nothing starts work");
  const setup = {
    ...snapshot.setup,
    startCreatureProjectThread: async (...given: Parameters<typeof start>) => {
      const answer = await start(...given);
      if (!lost) return answer;
      lost = false;
      throw new Error("The answer was lost");
    },
  };
  const window = await openedOn(home, { kept, setup });
  try {
    await window.say(`job-new 1 ${hex("Close on Mondays")}`);
    expect(window.last("notice")).toBe(
      "notice\t1\tThat project did not answer. Sending it again starts it only once.",
    );
    await window.say(`job-new 2 ${hex("Close on Mondays")}`);
    expect(window.last("job").split("\t")[3]).toBe("Close on Mondays");
    expect(home.garden.sessions.size).toBe(2);
    await window.say("home 3");
    home.garden.trusted = false;
    await window.say(`job-new 4 ${hex("Open on Sundays")}`);
    expect(window.last("notice")).toBe("notice\t4\tThis project is not trusted yet.");
  } finally {
    window.dispose();
  }
});

test("without a project the words go to the creature at home, with what he picked for it", async () => {
  const home = withWork();
  // What he used in a project last does not change how the creature works at home.
  const kept = heldPicks();
  kept.keep(withPick(kept.now, "garden-id", "codex", { model: "codex/gpt-5.5", effort: "low" }));
  kept.keep({ ...kept.now, project: null });
  const window = await openedOn(home, { kept });
  try {
    expect(window.picks().slice(0, 4)).toEqual([
      "project|No project|",
      "creature|Pip|",
      "agent|Claude|Opus 5.6",
      "effort|High|",
    ]);
    await window.take("effort", 0);
    await window.say(`job-new 1 ${hex("What is on today?")}`);
    expect(home.home.acts).toEqual([
      ["POST /sessions/pip-home/effort", { level: "low" }],
      ["POST /sessions/pip-home/prompt", { text: "What is on today?", behavior: "queue" }],
    ]);
    expect(window.last("job").split("\t").slice(1, 5)).toEqual([
      ...["1", jobKey("pip-home"), "Conversation with Pip", "At home"],
    ]);
  } finally {
    window.dispose();
  }
});

test("a folder he chooses becomes the project of the next job without another question", async () => {
  const home = withWork();
  // Setting it up gives a plain folder an identity of its own, under which it is opened again.
  const shed = home.folder("/work/shed", "plain-id");
  shed.reopensAs = "shed-id";
  shed.trusted = false;
  const window = await openedOn(home);
  try {
    await window.say("folder");
    expect(window.lines.at(-1)).toBe("folder\tChoose a folder for Pip to work in");
    const mark = window.lines.length;
    await window.say("folder -");
    expect(window.lines).toHaveLength(mark);
    await window.say(`folder ${hex("/work/shed")}`);
    expect(shed.acts).toEqual([["POST /workspace/trust", {}]]);
    expect(home.home.acts).toEqual([["PUT /creatures/pip/projects/shed-id", {}]]);
    expect(window.picks()[0]).toBe("project|shed|");
    await window.say(`job-new 1 ${hex("Sweep it")}`);
    expect(window.last("job").split("\t")[4]).toBe("shed");
    await window.say("home 2");
    await window.say(`folder ${hex("/work/nowhere")}`);
    expect(window.last("notice")).toBe(
      "notice\t2\tnowhere did not open: its engine did not start.",
    );
    expect(window.picks()[0]).toBe("project|shed|");
  } finally {
    window.dispose();
  }
});

test("a folder he opened the window with stands chosen, and is set up with its first job", async () => {
  const home = withWork();
  home.folder("/work/shed", "shed-id").trusted = false;
  const kept = Object.assign(heldPicks(), { named: "/work/shed" });
  const window = await openedOn(home, { kept });
  try {
    expect(window.picks()[0]).toBe("project|shed|");
    expect((await window.list("project"))[0]).toBe("|shed|/work/shed||1");
    await window.take("asks", 1);
    expect(home.open.has("/work/shed")).toBe(false);
    await window.say(`job-new 1 ${hex("Sweep it")}`);
    expect(window.last("job").split("\t").slice(3, 5)).toEqual(["Sweep it", "shed"]);
    expect(kept.now.project).toBe("shed-id");
    // What he picked for it before it was a project stays with it.
    await window.say("home 2");
    expect(window.picks().at(-1)).toBe("asks|Auto|");
  } finally {
    window.dispose();
  }
});

test("an open job takes another effort and mode at once, and another model when its turn is over", async () => {
  const home = withWork();
  home.garden.begins("times", "And on Sundays?");
  const window = await openedOn(home);
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.take("effort", 0);
    await window.take("asks", 1);
    await window.take("agent", 0);
    expect(window.last("notice")).toBe(
      "notice\t1\tIt goes on with GPT-5.5 once it is done with this.",
    );
    expect(window.picks()).toEqual([
      ...["agent|Codex|GPT-5.5", "effort|Low|", "asks|Your own settings|"],
    ]);
    expect(home.garden.sessions.get("times")?.model).toBe("claude/opus");
    home.garden.replies("times", "Ten to four.");
    await window.settle();
    expect(home.garden.sessions.get("times")).toMatchObject({
      ...{ model: "codex/gpt-5.5", effort: "low", mode: "default" },
    });
    expect(window.picks()[0]).toBe("agent|Codex|GPT-5.5");
  } finally {
    window.dispose();
  }
});

test("a model chosen during work gets the draft only when he sends it again after the change", async () => {
  const home = withWork();
  const garden = home.garden;
  garden.begins("times", "Check the board");
  const window = await openedOn(home);
  const draft = hex("For the new program");
  const prompts = () => garden.acts.filter(([act]) => act.endsWith("/prompt"));
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.take("agent", 0);
    const list = await window.list("agent");
    expect(list).toContain("Claude|Opus 5.6|Most capable|active|0");
    expect(list).toContain(
      "Codex|GPT-5.5|Recent conversation may follow · For complex work|next|1",
    );
    for (const [serial, send] of [
      [1, "talk-now"],
      [2, "talk-send"],
    ] as const) {
      await window.say(`${send} 1 ${serial} ${draft}`);
      expect(window.last("sent")).toBe(
        `sent\t1\t${serial}\t0\tWait for the model to change, then send again. Draft kept.`,
      );
    }
    expect(prompts()).toEqual([]);
    garden.replies("times", "Done");
    await window.settle();
    expect(garden.sessions.get("times")?.model).toBe("codex/gpt-5.5");
    expect(prompts()).toEqual([]);
    await window.say(`talk-send 1 3 ${draft}`);
    expect(window.last("sent")).toBe("sent\t1\t3\t1\t");
    expect(prompts()).toEqual([
      ["POST /sessions/times/prompt", { text: "For the new program", behavior: "queue" }],
    ]);
  } finally {
    window.dispose();
  }
});

test("the draft stays put until the model change is confirmed, even after the turn ends", async () => {
  const home = withWork();
  const garden = home.garden;
  garden.begins("times", "Check the board");
  const window = await openedOn(home);
  const changing = Promise.withResolvers<void>();
  const result = Promise.withResolvers<Response>();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.take("agent", 0);
    const answer = garden.answer;
    garden.answer = (at, options) => {
      if (at.pathname !== "/sessions/times/model") return answer(at, options);
      changing.resolve();
      return result.promise;
    };
    garden.replies("times", "Done");
    await changing.promise;
    await window.say(`talk-send 1 1 ${hex("For the new program")}`);
    expect(window.last("sent")).toContain("sent\t1\t1\t0\t");
    result.resolve(Response.json({ error: "That model went away." }, { status: 400 }));
    await until(window.lines, () => window.last("notice").endsWith("That model went away."));
    await window.settle();
    expect(window.picks()[0]).toBe("agent|Claude|Opus 5.6");
    expect(garden.acts.some(([act]) => act.endsWith("/prompt"))).toBe(false);
  } finally {
    result.resolve(Response.json({}, { status: 400 }));
    window.dispose();
  }
});

test("a busy answer that arrives after the turn ends cannot strand a model change", async () => {
  const home = withWork();
  const garden = home.garden;
  garden.begins("times", "Check the board");
  const window = await openedOn(home);
  const busy = Promise.withResolvers<void>();
  const deliver = Promise.withResolvers<void>();
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    const answer = garden.answer;
    garden.answer = async (at, options) => {
      const reading = await answer(at, options);
      if (at.pathname === "/sessions/times/model" && reading.status === 409) {
        busy.resolve();
        await deliver.promise;
      }
      return reading;
    };
    await window.take("agent", 0);
    await busy.promise;
    garden.replies("times", "Done");
    await window.settle();
    deliver.resolve();
    await window.settle();
    expect(garden.sessions.get("times")?.model).toBe("codex/gpt-5.5");
    expect(garden.acts.filter(([act]) => act.endsWith("/model"))).toHaveLength(2);
  } finally {
    deliver.resolve();
    window.dispose();
  }
});

test("starting from home never queues a new model's draft with the busy one", async () => {
  const home = withWork();
  home.home.begins("pip-home", "Check the board");
  const kept = heldPicks();
  kept.keep({ ...kept.now, project: null });
  const window = await openedOn(home, { kept });
  const draft = hex("For the next model");
  const prompts = () => home.home.acts.filter(([act]) => act.endsWith("/prompt"));
  try {
    await window.take("agent", 0);
    await window.say(`job-new 1 ${draft}`);
    expect(window.last("notice")).toBe(
      "notice\t1\tThis conversation is busy. Send again when it finishes. Draft kept.",
    );
    expect(prompts()).toEqual([]);
    home.home.replies("pip-home", "Done");
    await window.settle();
    expect(prompts()).toEqual([]);
    await window.say(`job-new 2 ${draft}`);
    expect(home.home.sessions.get("pip-home")?.model).toBe("codex/gpt-5.5");
    expect(prompts()).toEqual([
      ["POST /sessions/pip-home/prompt", { text: "For the next model", behavior: "queue" }],
    ]);
  } finally {
    window.dispose();
  }
});

test("a creature nobody has spoken to yet has no job", async () => {
  const home = fakeHome();
  home.home.seat({
    ...{ id: "pip-home", creature: "pip", kind: "conversation" },
    title: "(untitled session)",
  });
  const window = await openedOn(home);
  try {
    const titles = () => window.rows().map(({ title }) => title);
    expect(titles()).toEqual(["Conversation with Moss"]);
    await window.say(`job-new 1 ${hex("Good morning, Pip")}`);
    expect(titles()).toContain("Conversation with Pip");
  } finally {
    window.dispose();
  }
});

test("a refreshed list never gives an earlier press to a different program", async () => {
  const home = withWork();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  try {
    await window.take("agent", 3);
    expect(window.picks()[2]).toBe("agent|Claude|Haiku 4.5");
    await window.list("agent");
    const first = choicesOf(window.last("choices")).find(({ name }) => name === "GPT-5.5");
    expect(first).toBeDefined();
    home.models.agents.reverse();
    home.modelsChanged();
    await window.settle();
    await window.list("agent");
    expect(choicesOf(window.last("choices"))[0]?.group).toBe("Claude");
    await window.say(`choose 0 agent take ${first?.place}`);
    expect(window.picks()[2]).toBe("agent|Codex|GPT-5.5");

    await window.list("agent");
    const hidden = choicesOf(window.last("choices")).find(({ name }) => name === "Haiku 4.5");
    expect(hidden).toBeDefined();
    await window.say(`choose 0 agent open ${hex("gpt mini")}`);
    await window.say(`choose 0 agent take ${hidden?.place}`);
    expect(window.picks()[2]).toBe("agent|Codex|GPT-5.5");
  } finally {
    window.dispose();
  }
});

test("losing the selected model holds the next project draft until another is chosen", async () => {
  const home = withWork();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  const threads = () => home.home.acts.filter(([act]) => act.endsWith("/threads"));
  try {
    await window.take("agent", 2);
    home.models.agents = home.models.agents.map((agent) =>
      agent.id === "claude" ? { ...agent, standing: "signed-out", models: [] } : agent,
    );
    home.modelsChanged();
    await window.settle();
    const draft = hex("Review the spring beds");
    await window.say(`job-new 1 ${draft}`);
    expect(threads()).toEqual([]);
    expect(window.last("notice")).toContain("Ctrl+K");
    expect(window.picks()[2]).toContain("Claude|Unavailable");
    await window.take("agent", 0);
    expect(threads()).toEqual([]);
    await window.say(`job-new 2 ${draft}`);
    expect(threads().map(([, request]) => request)).toEqual([
      expect.objectContaining({ model: "codex/gpt-5.5", text: "Review the spring beds" }),
    ]);
  } finally {
    window.dispose();
  }
});

for (const job of ["new", "open"]) {
  test(`a model change while reading a picture keeps the draft for a ${job} job`, async () => {
    const home = withWork();
    const kept = heldPicks();
    kept.keep({ project: "garden-id", projects: {} });
    const reading = Promise.withResolvers<void>();
    const picture = Promise.withResolvers<Pictures>();
    const clear = mock(async () => {});
    const window = await openedOn(
      home,
      { kept },
      {
        ...noDrafts,
        read() {
          reading.resolve();
          return picture.promise;
        },
      },
    );
    try {
      if (job === "new") await window.take("agent", 2);
      else await window.say(`job-open 1 ${jobKey("times")}`);
      const action = job === "new" ? "job-new 1" : "talk-now 1 1";
      window.receive(`${action} ${hex("Review this")} ${hex("one.png")}`);
      await reading.promise;
      await window.take("agent", 0);
      picture.resolve({ images: [{ mediaType: "image/png", data: "AAAA" }], files: [], clear });
      await window.settle();
      expect(home.home.acts.filter(([act]) => act.endsWith("/threads"))).toEqual([]);
      expect(home.garden.acts.filter(([act]) => act.endsWith("/prompt"))).toEqual([]);
      expect(window.last(job === "new" ? "notice" : "sent")).toContain("Draft kept");
      expect(clear).not.toHaveBeenCalled();
    } finally {
      picture.resolve({ images: [], files: [], clear });
      window.dispose();
    }
  });
}

test("a first job starts on a plan with room left, and on the first when none has", async () => {
  const starting = async (codex: number, claude: number) => {
    const home = fakeHome();
    const spent = [codex, claude];
    home.models.agents = home.models.agents.map((agent, at) => ({
      ...agent,
      plan: {
        windows: [{ id: "week", label: "Weekly", usedPercent: spent[at] ?? 0 }],
        readAt: new Date().toISOString(),
      },
    }));
    const window = await openedOn(home, {
      kept: { ...heldPicks(), now: { project: "garden-id", projects: {} } },
    });
    try {
      return window
        .picks()
        .find((pick) => pick.startsWith("agent|"))
        ?.split("|")[1];
    } finally {
      window.dispose();
    }
  };
  expect(await starting(40, 71)).toBe("Codex");
  expect(await starting(96, 71)).toBe("Claude");
  expect(await starting(96, 93)).toBe("Codex");
});

test("nothing is chosen until every program has answered, and words sent before that wait for it", async () => {
  const home = withWork();
  const [codex, claude] = home.models.agents;
  if (!codex?.plan || !claude) throw new Error("No programs");
  const windows = codex.plan.windows.map((one) => ({ ...one, usedPercent: 96 }));
  const spent = { ...codex, plan: { ...codex.plan, windows } };
  const { plan: _unread, modes: _unsaid, ...about } = claude;
  home.models.agents = [spent, { ...about, standing: "unknown", models: [] }];
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  const threads = () => home.home.acts.filter(([act]) => act.endsWith("/threads"));
  try {
    expect(window.picks()).toContain("agent|Choose a model|");
    await window.say(`job-new 1 ${hex("Close on Mondays")}`);
    expect(threads()).toEqual([]);
    home.models.agents = [spent, claude];
    home.modelsChanged();
    await until(window.lines, () => threads().length === 1);
    expect(threads()[0]?.[1]).toMatchObject({ model: "claude/opus" });
  } finally {
    window.dispose();
  }
});

test("a creature is at work in the town while helpers it sent off are out", async () => {
  const home = withWork();
  const about = { session: "times", creature: "pip", title: "The times" };
  home.items.push(feedItem("t", 1, { ...about, state: "replied" }));
  home.garden.begins("times", "Send someone");
  const window = await openedOn(home);
  try {
    const town = () => window.last("town").split("\t").slice(4, 6);
    expect(town()).toEqual(["Pip", "Working"]);
    home.garden.replies("times", "They are back.");
    await window.settle();
    expect(town()).toEqual(["Pip", "Replied"]);
  } finally {
    window.dispose();
  }
});

test("an open job stays on show while its project's engine is away, and goes on once it is back", async () => {
  const home = withWork();
  const window = await openedOn(home);
  try {
    await window.say(`job-open 1 ${jobKey("menu")}`);
    home.garden.begins("times", "And on Sundays?");
    await window.say(`job-open 2 ${jobKey("times")}`);
    const chat = () => window.last("chat").split("\t");
    expect(chat()[2]).toBe("1");
    const said = chat().slice(4);
    home.garden.answering = false;
    home.garden.drops();
    await window.settle();
    expect(chat()[2]).toBe("0");
    expect(chat().slice(4)).toEqual(said);
    await window.say(`talk-send 2 1 ${hex("And at noon?")}`);
    expect(window.last("sent")).toBe("sent\t2\t1\t0\tNot sent. Stead's engine is starting again.");
    home.garden.answering = true;
    await Bun.sleep(1_500);
    expect(chat()[2]).toBe("1");
    expect(window.lines.some((line) => line.includes("unavailable"))).toBe(false);
  } finally {
    window.dispose();
  }
});

test("a row is never idle in the moment between the feed and the list", async () => {
  const home = withWork();
  const about = { session: "times", creature: "pip", state: "working" } as const;
  const longAgo = "2026-11-02T09:00:00.000Z";
  const times = home.garden.sessions.get("times");
  if (times) times.lastActivityAt = longAgo;
  const row = async (stateAt: string) => {
    home.items.splice(0, 9, feedItem("t", 1, { ...about, stateAt }));
    const window = await openedOn(home);
    try {
      return window.rows().find(({ title }) => title === "Show the times")?.state;
    } finally {
      window.dispose();
    }
  };
  expect(await row(new Date().toISOString())).toBe("working");
  expect(await row(longAgo)).toBe("idle");
});

test("a job that stopped by itself waits for him until he has looked at it", async () => {
  const home = withWork();
  const stateAt = new Date().toISOString();
  home.items.push(
    feedItem("t", 1, { session: "times", creature: "pip", state: "stopped", stateAt }),
  );
  const window = await openedOn(home);
  const group = () => window.rows().find(({ title }) => title === "Show the times")?.group;
  try {
    expect(group()).toBe("Needs you");
    await window.say(`job-open 1 ${jobKey("times")}`);
    // It keeps its place under his eyes, and goes back to its project when he leaves it.
    expect(group()).toBe("Needs you");
    await window.say("home 2");
    expect(group()).toBe("garden");
  } finally {
    window.dispose();
  }
});
