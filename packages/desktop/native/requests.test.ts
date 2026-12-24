import { expect, test } from "bun:test";
import type { OfferedAnswer } from "@keywork-app/protocol";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { hex, openedOn } from "./testing.ts";

const codexChoices: readonly OfferedAnswer[] = [
  { id: "accept", label: "Yes, proceed", verdict: "granted" },
  {
    id: "acceptForSession",
    label: "Yes, and don't ask again",
    note: "For this session",
    verdict: "granted",
  },
  { id: "decline", label: "No, continue without it", verdict: "denied" },
  { id: "cancel", label: "No, and stop", verdict: "denied" },
];

/** A job of Pip's in the garden, open in the window. */
async function opened() {
  const home = fakeHome();
  const { garden } = home;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const window = await openedOn(home);
  await window.say(`job-open 1 ${jobKey("times")}`);
  const ask = () => window.last("ask").split("\t");
  return { home, garden, window, ask };
}

test("a request shows why the program asks and its choices in their order, and gives back the one he took", async () => {
  const { garden, window, ask } = await opened();
  try {
    garden.begins("times", "Run the tests");
    garden.requests({
      ...{ sessionId: "times", callId: "c1", tool: "bash" },
      ...{
        arguments: { command: "bun test" },
        reason: "It needs\nthe network",
        choices: codexChoices,
      },
    });
    await window.settle();
    expect(ask().slice(4)).toEqual([
      ...["asks to run", "bun test", "0", "4"],
      ...["y", "Yes, proceed", ""],
      ...["a", "Yes, and don't ask again", "For this session"],
      ...["n", "No, continue without it", ""],
      ...["b", "No, and stop", ""],
      "It needs the network",
    ]);
    expect(ask()[3]).not.toContain("Allow once");
    await window.say(`talk-answer 1 ${ask()[2]} 1`);
    expect(garden.acts).toEqual([
      ["POST /asks/c1", { verdict: "granted", choice: "acceptForSession" }],
    ]);
    expect(ask()).toHaveLength(4);
    expect(window.lines.filter((line) => line.startsWith("notice\t"))).toEqual([]);
  } finally {
    window.dispose();
  }
});

test("what he wrote goes along with a no, and with nothing else", async () => {
  const { garden, window, ask } = await opened();
  const request = (callId: string, choices?: readonly OfferedAnswer[]) =>
    garden.requests({
      ...{ sessionId: "times", callId, tool: "read", arguments: { path: "a.md" } },
      ...(choices && { choices }),
    });
  try {
    request("c1", codexChoices);
    await window.settle();
    await window.say(`talk-answer 1 ${ask()[2]} 0 ${hex("Only the first")}`);
    request("c2", codexChoices);
    await window.settle();
    await window.say(`talk-answer 1 ${ask()[2]} 2 ${hex("Use the other file")}`);
    request("c3");
    await window.settle();
    await window.say(`talk-answer 1 ${ask()[2]} 1 ${hex("Not now")}`);
    request("c4");
    await window.settle();
    await window.say(`talk-answer 1 ${ask()[2]} 1 -`);
    expect(garden.acts.map(([, body]) => body)).toEqual([
      { verdict: "granted", choice: "accept" },
      { verdict: "denied", choice: "decline", note: "Use the other file" },
      { verdict: "denied", note: "Not now" },
      { verdict: "denied" },
    ]);
  } finally {
    window.dispose();
  }
});

test("a change it asks for stands in the side panel while it asks, and a withdrawn request takes both away", async () => {
  const { garden, window, ask } = await opened();
  try {
    const own = window.last("changes").split("\t");
    expect(own.slice(6)).toEqual(["src/a.ts", "2", "1", ""]);
    garden.requests({
      ...{ sessionId: "times", callId: "c1", tool: "edit", choices: codexChoices },
      arguments: { path: "hours.md" },
      preview: { path: "hours.md", before: "Closed\nMonday\n", after: "Ten to four\nMonday\n" },
    });
    await window.settle();
    expect(ask().slice(4, 6)).toEqual(["asks to edit", "hours.md"]);
    expect(window.last("changes").split("\t").slice(6)).toEqual([
      ...["hours.md", "1", "1", "waits for you", "1"],
    ]);
    await window.say("change-open 1 0");
    expect(window.last("change").split("\t").slice(4)).toEqual([
      "3",
      ...["-", "1", "0", "Closed"],
      ...["+", "0", "1", "Ten to four"],
      ...[" ", "2", "2", "Monday"],
    ]);
    garden.settles("c1");
    await window.settle();
    expect(ask()).toHaveLength(4);
    expect(window.last("changes").split("\t").slice(6)).toEqual(own.slice(6));
    expect(garden.acts).toEqual([]);
    expect(window.lines.some((line) => line.startsWith("notice\t"))).toBe(false);
  } finally {
    window.dispose();
  }
});

test("what the running turn asks comes before a request that waited through a restart", async () => {
  const { garden, window, ask } = await opened();
  const about = { sessionId: "times", tool: "write" };
  try {
    garden.requests({ ...about, callId: "old", arguments: { path: "old.md" }, carried: true });
    await window.settle();
    expect(ask()[5]).toBe("old.md");
    garden.requests({ ...about, callId: "new", arguments: { path: "new.md" } });
    await window.settle();
    expect(ask()[5]).toBe("new.md");
    garden.settles("new");
    await window.settle();
    expect(ask()[5]).toBe("old.md");
  } finally {
    window.dispose();
  }
});

test("a question is asked one card at a time and answered by its own ids, and a withdrawn one leaves", async () => {
  const { garden, window } = await opened();
  const question = () => window.last("question").split("\t");
  const questions = [
    {
      id: "hours",
      text: "Which hours?",
      choices: [{ label: "10 to 4", detail: "As on Saturday" }, { label: "All day" }],
    },
    {
      id: "who",
      text: "Who should know?",
      header: "Tell",
      choices: [{ label: "Members" }],
      many: true,
      free: true,
    },
  ];
  const request = (callId: string) =>
    garden.requests({ sessionId: "times", callId, tool: "ask_user", arguments: {}, questions });
  try {
    request("q1");
    await window.settle();
    expect(question().slice(3)).toEqual([
      ...["Question 1 of 2", "", "Which hours?", "0", "0", "2"],
      ...["10 to 4", "As on Saturday", "All day", ""],
    ]);
    await window.say(`question-answer 1 ${question()[2]} 1 -`);
    await window.say(`question-answer 1 ${question()[2]} 0 ${hex("the gate")}`);
    expect(garden.acts).toEqual([
      [
        "POST /asks/q1",
        { verdict: "granted", answers: { hours: ["All day"], who: ["Members", "the gate"] } },
      ],
    ]);
    expect(question()).toHaveLength(3);
    request("q2");
    await window.settle();
    expect(question()).toHaveLength(13);
    garden.settles("q2");
    await window.settle();
    expect(question()).toHaveLength(3);
    expect(window.last("ask")).toBe("");
  } finally {
    window.dispose();
  }
});

test("a helper that is still out can ask when no turn runs, and Stop reaches it", async () => {
  const { garden, window, ask } = await opened();
  const running = () => window.last("job").split("\t")[6];
  try {
    garden.begins("times", "Look around");
    garden.replies("times", "I sent a scout.", {}, { stillOut: true });
    garden.sessions.set("scout", {
      ...garden.sessions.get("times"),
      id: "scout",
      parentSession: "times",
    } as never);
    await window.settle();
    // Its reply is over and no turn runs, but the job is still at work.
    expect(window.last("chat").split("\t").at(-1)).toBe("I sent a scout.");
    expect(running()).toBe("1");
    garden.requests({
      sessionId: "scout",
      callId: "c1",
      tool: "bash",
      arguments: { command: "ls" },
    });
    await window.settle();
    expect(window.rows()[0]).toMatchObject({ title: "Show the times", state: "needs-you" });
    expect(ask().slice(4, 6)).toEqual(["asks to run", "ls"]);
    garden.requests({
      sessionId: "times",
      callId: "c2",
      tool: "bash",
      arguments: { command: "pwd" },
    });
    garden.settles("c1");
    await window.settle();
    expect(ask().slice(4, 6)).toEqual(["asks to run", "pwd"]);
    await window.say("stop 1");
    expect(garden.acts.at(-1)).toEqual(["POST /sessions/times/abort", {}]);
    expect(running()).toBe("0");
  } finally {
    window.dispose();
  }
});

test("a turn a program went on with by itself shows its line quietly, and is work like any other", async () => {
  const { garden, window } = await opened();
  try {
    garden.begins("times", "Run the tests");
    garden.replies("times", "They run in the background.");
    garden.begins("times", "“scout” is back", { kind: "program", agent: "claude" });
    await window.settle();
    expect(window.last("job").split("\t")[6]).toBe("1");
    expect(window.rows()[0]?.state).toBe("working");
    garden.replies("times", "All 31 passed.");
    await window.settle();
    const [, , , , count, ...fields] = window.last("chat").split("\t");
    const said = Array.from({ length: Number(count) }, (_, i) => [
      fields[i * 3],
      fields[i * 3 + 2],
    ]);
    expect(said).toEqual([
      ["user", "Run the tests"],
      ["assistant", "They run in the background."],
      ["status", "“scout” is back"],
      ["assistant", "All 31 passed."],
    ]);
  } finally {
    window.dispose();
  }
});

test("a job opened in the middle of its work says that it works, until it is over", async () => {
  const { garden, window } = await opened();
  try {
    await window.say("home 2");
    garden.begins("times", "Run the tests");
    await window.say(`job-open 3 ${jobKey("times")}`);
    expect(window.last("chat")).toContain("\tdoing\t");
    garden.replies("times", "Done.");
    await window.settle();
    expect(window.last("chat")).not.toContain("\tdoing\t");
    expect(window.last("replied")).toBe("replied\t3");
  } finally {
    window.dispose();
  }
});

test("a program's step that is told as started while its request waits reads as wanting, and its clock stands still", async () => {
  // As a real engine told it with Claude Code: the step is in the history and started, and the
  // request for the same call stands in the list of what waits. Nothing runs until he answers.
  const { garden, window, ask } = await opened();
  const step = (kind: string) =>
    window.lines.filter((line) => line.startsWith(`${kind}\t1\t`)).at(-1) ?? "";
  try {
    garden.begins("times", "Add jasmine to the list");
    const command = "printf 'jasmine\\n' >> teas.txt; Get-Content teas.txt";
    const callId = garden.nextCall();
    const done = garden.steps("times", "bash", { command });
    await window.settle();
    // With no request it runs, and its seconds count.
    expect(step("run").split("\t").slice(3, 5)).toEqual(["doing", `Running ${command}`]);
    expect(window.last("chat")).toContain(`doing\tq0 s\x1es0\tRunning ${command}`);

    garden.requests({ sessionId: "times", callId, tool: "bash", arguments: { command } });
    await window.settle();
    expect(ask().slice(4, 6)).toEqual(["asks to run", command]);
    // The same step, now as one that waits: in the log and in the conversation.
    expect(step("run").split("\t").slice(3)).toEqual([
      "doing",
      `Wants to run ${command}`,
      "waits for you",
    ]);
    expect(window.last("chat")).toContain(`doing\tqwaits for you\x1es0\tWants to run ${command}`);
    expect(window.last("chat")).not.toContain("Running printf");
    // Its clock stands still: no line counts seconds for it.
    const before = window.lines.length;
    await Bun.sleep(600);
    expect(window.lines.slice(before).filter((line) => line.startsWith("doing\t"))).toEqual([]);

    // Allowed, it runs.
    await window.say(`talk-answer 1 ${ask()[2]} 0`);
    await window.settle();
    expect(step("run").split("\t")[4]).toBe(`Running ${command}`);
    done("jasmine");
  } finally {
    window.dispose();
  }
});

test("a file edit that waits reads as wanting too, and a request the engine names by another call marks the newest step of its tool", async () => {
  const { garden, window } = await opened();
  const chat = () => window.last("chat");
  try {
    garden.begins("times", "Sort the list");
    garden.steps("times", "read", { path: "teas.txt" })("oolong");
    garden.steps("times", "edit", { path: "teas.txt" });
    // The engine tells of the request under an id no step has.
    garden.requests({
      ...{ sessionId: "times", callId: "elsewhere", tool: "edit" },
      arguments: { path: "teas.txt" },
    });
    await window.settle();
    expect(chat()).toContain("Wants to edit teas.txt");
    expect(chat()).not.toContain("Editing teas.txt");
    // What is done stays done.
    expect(chat()).toContain("Read teas.txt");
  } finally {
    window.dispose();
  }
});

test("a job opened while its turn is under way never shows a running or waiting step as stopped", async () => {
  // As it happened with a real engine: the job was made and its turn began before the window
  // had opened its conversation, so the window never heard the turn start.
  const home = fakeHome();
  const { garden } = home;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  garden.begins("times", "Add genmaicha to the list");
  const command = "printf 'genmaicha\\n' >> teas.txt && cat teas.txt";
  const callId = garden.nextCall();
  garden.steps("times", "bash", { command });
  garden.requests({ sessionId: "times", callId, tool: "bash", arguments: { command } });
  const window = await openedOn(home);
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.settle();
    const chat = window.last("chat");
    const run = window.lines.filter((line) => line.startsWith("run\t1\t")).at(-1) ?? "";
    // The step waits for his answer: it has not begun, and it is not over.
    expect(run.split("\t").slice(3)).toEqual(["doing", `Wants to run ${command}`, "waits for you"]);
    expect(chat).toContain(`doing\tqwaits for you\x1es0\tWants to run ${command}`);
    expect(chat).not.toContain("stopped");
    expect(chat).not.toContain("slip");
  } finally {
    window.dispose();
  }
});

test("a step that runs with no request, in a job opened while its turn is under way, is not shown as stopped either", async () => {
  const home = fakeHome();
  const { garden } = home;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  garden.begins("times", "Run the tests");
  garden.steps("times", "bash", { command: "bun test" });
  const window = await openedOn(home);
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.settle();
    const run = window.lines.filter((line) => line.startsWith("run\t1\t")).at(-1) ?? "";
    expect(run.split("\t").slice(3, 5)).toEqual(["doing", "Running bun test"]);
    expect(window.last("chat")).not.toContain("stopped");
  } finally {
    window.dispose();
  }
});
