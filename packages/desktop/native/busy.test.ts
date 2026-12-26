import { expect, test } from "bun:test";
import { session } from "./bridge.ts";
import { jobKey } from "./jobs.ts";
import { type Practice, stretch } from "./practice.ts";
import { sampleCommand, sampleRequest, sampleSnapshot } from "./sample.ts";
import { sampleReason } from "./sample-work.ts";
import { eventually, handClock, lastOf, rowsOf, until } from "./testing.ts";

/**
 * The sample with a clock the test steps by hand: nothing its creatures wait for happens until
 * the test lets that much of their time pass, so what a test finds does not hang on how fast the
 * machine is.
 */
function sample(practice: Practice) {
  const lines: string[] = [];
  const time = handClock();
  const stepped = { ...practice, clock: time.clock };
  const channel = session("", (line) => lines.push(line), undefined, undefined, stepped);
  channel.receive("refresh");
  return { ...channel, lines, pass: time.pass };
}

test("a busy day fills every state, and its long request settles only in the sample", async () => {
  const { items } = sampleSnapshot(1, true);
  expect(items.length).toBe(145);
  expect(new Set(items.map((item) => item.creature)).size).toBe(16);
  expect(new Set(items.map((item) => item.state))).toEqual(
    new Set(["working", "needs-you", "delivered", "replied", "stopped", "earned"]),
  );
  expect(items.filter((item) => item.stale)).toHaveLength(3);
  expect(sampleCommand.length).toBeGreaterThan(200);
  for (const [place, end] of [
    [0, "did"],
    [2, "slip"],
  ] as const) {
    const { lines, receive, dispose } = sample({ busy: true, pace: 0 });
    try {
      await Bun.sleep(0);
      expect(lines.some((line) => line.startsWith("town\t1\t16\t"))).toBe(true);
      const { rows, total } = rowsOf(lastOf(lines, "jobs"));
      // The day's thirty-six, and the four that wait with a request each.
      expect(total).toBe("40");
      expect(new Set(rows.map((row) => row.project)).size).toBe(6);
      expect(new Set(rows.map((row) => row.creature)).size).toBe(16);
      expect(new Set(rows.map((row) => row.key)).size).toBe(40);
      expect(rows.filter((row) => row.state === "needs-you")).toHaveLength(5);
      expect(new Set(rows.map((row) => row.state))).toEqual(
        new Set(["needs-you", "working", "delivered", "replied", "stopped"]),
      );
      expect(rows[0]).toMatchObject({ key: jobKey("sample-busy-0"), group: "Needs you" });

      receive(`job-open 1 ${rows[0]?.key}`);
      const history = lastOf(lines, "chat").split("\t");
      // Sixty-four rounds: his words, the read, the answer. Then the step that waits for him.
      expect(history[4]).toBe("193");
      expect(history.join("").length).toBeGreaterThan(6000);
      const ask = lastOf(lines, "ask").split("\t");
      expect(ask.slice(0, 3)).toEqual(["ask", "1", "1"]);
      expect(ask[3]).toContain(`│ ${sampleCommand}`);
      expect(ask[3]).toContain("No command will run.");
      // The card is sent the whole command too, and the sheet has nothing beyond it.
      expect(ask[4]).toBe("asks to run");
      expect(ask[5]).toBe(sampleCommand);
      expect(ask[6]).toBe("0");
      // The step stands in the conversation and the log as one that waits, not one that runs.
      const waiting = lines.filter((line) => /^run\t1\t64\t/.test(line));
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toStartWith("run\t1\t64\tdoing\tWants to run bun test garden/paths/");
      expect(waiting[0]).toEndWith("\twaits for you");
      expect(lastOf(lines, "chat")).toContain("Wants to run bun test garden/paths/");
      expect(lastOf(lines, "chat")).not.toContain("Running bun test");

      receive(`talk-answer 1 1 ${place}`);
      receive(`talk-answer 1 1 ${place}`);
      expect(lines.filter((line) => line.startsWith("ask\t1\t2\t"))).toEqual(["ask\t1\t2\t"]);
      const answered = lines.filter((line) => /^run\t1\t64\t/.test(line)).slice(1);
      expect(answered).toHaveLength(1);
      // Allowed it ran; refused it never did, and says what it wanted.
      const words = end === "slip" ? "Wanted to run " : "Ran ";
      expect(answered[0]).toStartWith(`run\t1\t64\t${end}\t${words}`);
      const after = rowsOf(lastOf(lines, "jobs")).rows;
      expect(after.find(({ key }) => key === rows[0]?.key)).toMatchObject({
        state: "working",
        needs: "0",
      });

      const other = rows.find((row) => row.state === "delivered");
      receive(`job-open 2 ${other?.key}`);
      expect(lines.filter((line) => line.startsWith("ask\t2\t"))).toHaveLength(0);
    } finally {
      dispose();
    }
  }
});

test("a question and a request stand in the rail and the town until each is answered once", async () => {
  // What the town alone draws from in its own tests still carries one real ask.
  const { items } = sampleSnapshot(1, false, true);
  expect(items[0]?.creature).toBe("Moss");
  expect(items[0]?.state).toBe("needs-you");
  expect(items[0]?.needs).toEqual({ kind: "ask", callId: sampleRequest.callId, tool: "read" });
  expect(items[0]?.line?.text).toBe("asks to read invitation.md");
  expect(sampleSnapshot(1, false, false).items.map((item) => item.state)).toEqual([
    "delivered",
    "delivered",
    "delivered",
  ]);

  for (const [place, answered] of [
    [0, "did\tRan bun add @date-fns/tz\t1.2 s"],
    [1, "did\tRan bun add @date-fns/tz\t1.2 s"],
    [2, "slip\tWanted to run bun add @date-fns/tz\tnot allowed"],
  ] as const) {
    const { lines, receive, dispose, pass } = sample({ request: true });
    const row = (title: string) =>
      rowsOf(lastOf(lines, "jobs")).rows.find((one) => one.title.startsWith(title));
    try {
      await Bun.sleep(0);
      // Nobody is asking yet: Moss walks over a moment after the sample opens.
      const first = rowsOf(lastOf(lines, "jobs")).rows;
      expect(first.some((one) => one.state === "needs-you")).toBe(false);
      // What stopped today and has not been looked at waits for him all the same.
      expect(first.filter((one) => one.needs === "1").map((one) => one.state)).toEqual(["stopped"]);
      expect(lines.some((line) => line.startsWith("jobs\t2\t"))).toBe(false);
      pass(stretch.question);
      expect(row("Take bookings")).toMatchObject({
        short: "Moss",
        state: "needs-you",
        needs: "1",
        group: "Needs you",
        list: "1",
      });
      // Seven fields a resident; Moss is the second. The town is told a moment after the rail,
      // once its creatures are read again.
      await eventually(() =>
        expect(lastOf(lines, "town").split("\t").slice(11, 14)).toEqual([
          "Moss",
          "Needs you",
          "Take bookings on Sundays",
        ]),
      );
      // It waits in the rail. Nothing opens over whatever he reads.
      expect(lines.some((line) => line.startsWith("question\t"))).toBe(false);

      receive(`job-open 1 ${jobKey("sample-times")}`);
      expect(lines.some((line) => line.startsWith("ask\t"))).toBe(false);
      // It asks a moment after he opens it, and not before that moment has passed.
      pass(stretch.ask - 1);
      expect(lines.some((line) => line.startsWith("ask\t"))).toBe(false);
      pass(1);
      const ask = (lines.find((line) => line.startsWith("ask\t1\t1\t")) ?? "").split("\t");
      expect(ask[3]?.split("\x1f")).toEqual([
        "asks to run bun add @date-fns/tz",
        "Offline sample. No command will run.",
        "",
        "Command",
        "│ bun add @date-fns/tz",
      ]);
      // The program's own choices for it, and none of ours.
      expect(ask.slice(4)).toEqual([
        "asks to run",
        "bun add @date-fns/tz",
        "0",
        "3",
        ...["y", "Yes", ""],
        ...["a", "Yes, and don't ask again", ""],
        ...["n", "No", ""],
        sampleReason,
      ]);
      // He is reading it, so its row does not leave the place he pressed.
      expect(row("Show the times")).toMatchObject({ state: "needs-you", group: "garden-site" });

      receive("talk-answer 1 2 0");
      receive("talk-answer 1 1 3");
      expect(lines.some((line) => line.startsWith("ask\t1\t2\t"))).toBe(false);
      receive(`talk-answer 1 1 ${place}`);
      receive(`talk-answer 1 1 ${place}`);
      expect(lines.filter((line) => line.startsWith("ask\t1\t2\t"))).toEqual(["ask\t1\t2\t"]);
      // The step that waited is the one that was then taken, or not.
      expect(lines.filter((line) => line.startsWith("run\t1\t9\t"))).toEqual([
        "run\t1\t9\tdoing\tWants to run bun add @date-fns/tz\twaits for you",
        `run\t1\t9\t${answered}`,
      ]);
      expect(row("Show the times")?.state).toBe("working");

      // Moss's questions open only with its job, and go for good once they are answered.
      receive(`job-open 2 ${jobKey("sample-sundays")}`);
      expect(lastOf(lines, "question").split("\t").slice(0, 4)).toEqual([
        "question",
        "2",
        "1",
        "Question 1 of 2",
      ]);
      receive("question-answer 2 1 0 -");
      receive("question-answer 2 2 0,1 -");
      expect(lastOf(lines, "question")).toBe("question\t2\t3");
      expect(row("Take bookings")).toMatchObject({ state: "working", needs: "0" });
      const mark = lines.length;
      receive("home 3");
      receive(`job-open 4 ${jobKey("sample-sundays")}`);
      pass(stretch.question);
      expect(lines.slice(mark).some((line) => /^(question|ask)\t/.test(line))).toBe(false);
    } finally {
      dispose();
    }
  }
});

test("the busy day's requests are like the real ones: long answers, thirty lines, a file, a folder", async () => {
  const hex = (text: string) => Buffer.from(text, "utf8").toString("hex");
  const { lines, receive, dispose } = sample({ busy: true, pace: 0 });
  const open = (turn: number, id: string) => {
    receive(`job-open ${turn} ${jobKey(id)}`);
    return lastOf(lines, "ask").split("\t");
  };
  try {
    await Bun.sleep(0);
    const waiting = rowsOf(lastOf(lines, "jobs")).rows.filter((row) => row.state === "needs-you");
    expect(waiting.map((row) => row.title)).toEqual([
      "Check the garden paths",
      "Add matcha to the tea list",
      "Fill the open day's walks",
      "Close the menu after a choice",
      "Round the catalogue's prices",
    ]);

    // Five answers in the program's own order, of which two are long: a command's pattern, and
    // a folder's path of some ninety letters. Each goes to the window whole.
    const tea = open(1, "sample-ask-tea");
    expect(tea.slice(4, 8)).toEqual([
      "asks to run",
      "printf 'matcha\\n' >> teas.txt && cat teas.txt",
      "0",
      "5",
    ]);
    const answers = [0, 1, 2, 3, 4].map((at) => tea.slice(8 + at * 3, 11 + at * 3));
    expect(answers.map(([key]) => key)).toEqual(["y", "a", "b", "n", "c"]);
    expect(answers.map(([, label]) => label?.split(" ").slice(0, 2).join(" "))).toEqual([
      "Allow",
      "Allow, and",
      "Allow, and",
      "Deny",
      "Deny and",
    ]);
    const [, pattern = ""] = answers[1] ?? [];
    const [, folder = ""] = answers[2] ?? [];
    expect(pattern).toBe(
      "Allow, and don't ask again about commands like `printf 'matcha\\n' >> teas.txt && cat teas.txt` in this conversation",
    );
    const path = /C:\\\S+/.exec(folder)?.[0] ?? "";
    expect(path.length).toBeGreaterThanOrEqual(85);
    expect(path.length).toBeLessThanOrEqual(95);
    expect(folder.endsWith(" in this conversation")).toBe(true);
    expect(tea.join("\t")).not.toContain("…");
    // The step over the card waits, in the words of one that has not begun.
    expect(lastOf(lines, "chat")).toContain("Wants to run printf 'matcha\\n' >> teas.txt");
    // A no with his words: the step never ran, and his words are what he says next.
    receive(`talk-answer 1 1 3 ${hex("Use teas-2026.txt")}`);
    expect(lastOf(lines, "ask")).toBe("ask\t1\t2\t");
    const told = lastOf(lines, "chat");
    expect(told).toContain("Wanted to run printf 'matcha\\n' >> teas.txt && cat teas.txt");
    expect(told).toContain("not allowed");
    expect(told).toContain("Use teas-2026.txt");

    // A command of thirty lines, each of them sent, with the answers and the notes Codex gives.
    const walks = open(2, "sample-ask-open-day");
    const command = walks[5]?.split("\x1f") ?? [];
    expect(command).toHaveLength(30);
    expect([command[0], command[29]]).toEqual([
      "cat > open-day.csv <<'EOF'",
      "bun run scripts/open-day.ts open-day.csv --dry-run",
    ]);
    expect(walks.slice(6, 8)).toEqual(["0", "4"]);
    expect([0, 1, 2, 3].map((at) => walks.slice(8 + at * 3, 11 + at * 3))).toEqual([
      ["y", "Allow", ""],
      [
        "a",
        "Allow for this session",
        "Codex does not ask about this command again in this session.",
      ],
      ["n", "Decline", "Codex goes on without it."],
      ["b", "Stop", "Declines it and ends this turn."],
    ]);
    expect(walks[20]).toMatch(/^The script writes to the booking list/);
    // It is a job of the model whose program gives those answers.
    expect(lastOf(lines, "job").split("\t")).toContain("ChatGPT");

    // A change to a file: the card names the file, and the sheet has its old and new text.
    const menu = open(3, "sample-ask-menu");
    expect(menu.slice(4, 6)).toEqual(["asks to edit", "src/menu.tsx"]);
    expect(Number(menu[6])).toBeGreaterThan(10);
    expect(menu[3]).toContain("useOutsidePress");
    expect(menu.slice(7, 9)).toEqual(["4", "y"]);
    // What it would change shows beside it, as asked and not yet done.
    const changes = lastOf(lines, "changes").split("\t");
    expect(changes.slice(3, 7)).toEqual(["3", "2", "1", "src/menu.tsx"]);
    expect(changes.at(-1)).toBe("1");

    // Codex asks leave to change files it has not listed: a change of files in a folder, and
    // never a tool of some other name.
    const prices = open(4, "sample-ask-prices");
    const priceLists = "C:\\Users\\keeper\\work\\seed-catalogue\\prices";
    expect(prices[3]?.split("\x1f")).toEqual([
      `asks to change files in ${priceLists}`,
      "Offline sample. No file will change.",
      "",
      "Folder",
      `│ ${priceLists}`,
    ]);
    expect(prices.slice(4, 8)).toEqual(["asks to change files in", priceLists, "0", "4"]);
    expect(prices.at(-1)).toMatch(/^The price lists are outside the folder/);
    expect(prices.join("\t")).not.toMatch(/file.change|a tool/i);
    expect(lastOf(lines, "chat")).toContain(`Wants to change files in ${priceLists}`);
    receive("talk-answer 4 1 0");
    expect(lastOf(lines, "chat")).toContain(`Changed files in ${priceLists}`);
  } finally {
    dispose();
  }
});

test("a new person's first window has one creature, no jobs and nothing it does not know", async () => {
  const { lines, receive, dispose } = sample({ empty: true });
  try {
    await Bun.sleep(0);
    expect(rowsOf(lastOf(lines, "jobs"))).toEqual({
      revision: "1",
      total: "0",
      empty: "No jobs yet.",
      rows: [],
    });
    // One creature in the town, with its seven fields and no work to name.
    const town = lastOf(lines, "town").split("\t");
    expect(town).toHaveLength(3 + 7);
    expect(town.slice(4, 7)).toEqual(["Pip", "At home", ""]);
    const controls = lastOf(lines, "controls").split("\t");
    expect(controls.slice(3, 11)).toEqual([
      ...["project", "My first project", "", "1"],
      // With one creature there is nobody else to choose.
      ...["creature", "Pip", "", "0"],
    ]);
    // His first words become the first job, opened under the turn he gave.
    receive(`job-new 1 ${Buffer.from("Plan the spring beds").toString("hex")}`);
    await until(lines, (line) => line.startsWith("chat\t1\t"));
    expect(lastOf(lines, "job").split("\t").slice(1, 5)).toEqual([
      "1",
      jobKey("sample-new-1"),
      "Plan the spring beds",
      "My first project",
    ]);
    expect(rowsOf(lastOf(lines, "jobs")).rows).toMatchObject([
      { title: "Plan the spring beds", state: "working", short: "Pip", list: "2" },
    ]);
  } finally {
    dispose();
  }
});
