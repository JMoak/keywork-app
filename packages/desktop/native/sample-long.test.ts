import { expect, test } from "bun:test";
import { session } from "./bridge.ts";
import { jobKey } from "./jobs.ts";
import { bookingFiles } from "./sample-long-files.ts";
import { lastOf, rowsOf } from "./testing.ts";

const job = jobKey("sample-booking-form");

/** The busy sample, as the window meets it. */
async function busy() {
  const lines: string[] = [];
  const practice = { busy: true, pace: 0 };
  const channel = session("", (line) => lines.push(line), undefined, undefined, practice);
  channel.receive("refresh");
  await Bun.sleep(0);
  return { ...channel, lines };
}

/** The lines of a `chat` line, each as its role, its tail and its words. */
function said(line: string) {
  const [, , , , count, ...fields] = line.split("\t");
  return Array.from({ length: Number(count) }, (_, i) => {
    const [role = "", tail = "", text = ""] = fields.slice(i * 3, i * 3 + 3);
    return { role, tail, text: text.replaceAll("\x1f", "\n") };
  });
}

/** The lines between a fence that opens with this word and the one that closes it. */
function fenced(markdown: string, word: string) {
  const lines = markdown.split("\n");
  const from = lines.indexOf(`\`\`\`${word}`);
  return from < 0 ? [] : lines.slice(from + 1, lines.indexOf("```", from + 1));
}

test("the busy day's newest delivery is Wren's long job on the garden's site", async () => {
  const { lines, receive, dispose } = await busy();
  try {
    const { rows, total } = rowsOf(lastOf(lines, "jobs"));
    // It stands where one of the day's short jobs stood, so the day is as full as it was: its
    // thirty-six, and the four that wait with a request each.
    expect(total).toBe("40");
    const row = rows.find(({ key }) => key === job);
    expect(row).toMatchObject({
      ...{ title: "Rebuild the booking form", project: "garden-site", short: "Wren" },
      // The third of home's lists is Delivered today, and its first row is place 0.
      ...{ state: "delivered", list: "3", place: "0" },
    });
    expect(rows.filter(({ list, place }) => list === "3" && place === "0")).toHaveLength(1);
    receive(`job-open 1 ${job}`);
    expect(lastOf(lines, "job").split("\t").slice(3, 7)).toEqual([
      ...["Rebuild the booking form", "garden-site", "wren/booking-form", "0"],
    ]);
  } finally {
    dispose();
  }
});

test("its conversation is a long run: his words, steps that fold, a failure mended, a long answer and a second exchange", async () => {
  const { lines, receive, dispose } = await busy();
  try {
    receive(`job-open 1 ${job}`);
    const chat = lastOf(lines, "chat");
    const talk = said(chat);
    // All of it reaches the window: nothing is cut from the top, and it is within what it reads.
    expect(talk.length).toBeLessThan(512);
    expect(talk.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThan(30_000);

    // His first message: two paragraphs with a short list between them.
    const [first] = talk;
    expect(first?.role).toBe("user");
    const [opening = "", list = "", closing = ""] = first?.text.split("\n\n") ?? [];
    expect(opening).toStartWith("The booking form on the visit page");
    expect(list.split("\n")).toHaveLength(3);
    expect(list.split("\n").every((line) => line.startsWith("- "))).toBe(true);
    expect(closing).toEndWith("once nothing uses it any more.");

    const steps = talk.filter(({ role }) => role === "did" || role === "slip");
    expect(steps.map(({ text }) => text)).toContain("Read 6 files");
    expect(steps.some(({ text }) => /^Read 2 files, searched once$/.test(text))).toBe(true);
    expect(steps.some(({ text }) => text === "Searched 3 times")).toBe(true);
    // Edits say how many lines they changed.
    const edits = steps.filter(({ text }) => /^(Edited|Wrote) /.test(text));
    expect(edits.length).toBeGreaterThanOrEqual(7);
    for (const { tail } of edits) {
      // After the counts stands where the log keeps the step, which the window does not show.
      const [plus = "", minus = "", place = "", ...more] = tail.split("\x1e");
      expect([/^a\+\d+$/.test(plus), /^c-\d+$/.test(minus), more]).toEqual([true, true, []]);
      expect(place).toMatch(/^s\d+$/);
    }
    // One run of the tests failed, and the same run passed once it was mended.
    const runs = talk.filter(({ text }) => text === "Ran bun test test/booking/form.test.tsx");
    // Each says how it came out, the failed one in a word; and where the log keeps it.
    expect(runs.map(({ role, tail }) => [role, tail])).toEqual([
      ["slip", "q2 failed\x1es18"],
      ["did", "q9 passed\x1es22"],
    ]);

    // The answer, in Markdown, with everything a long one has.
    const replies = talk.filter(({ role }) => role === "assistant");
    const answer = replies.map(({ text }) => text).sort((a, b) => b.length - a.length)[0] ?? "";
    const answered = answer.split("\n");
    expect(answered.length).toBeGreaterThanOrEqual(250);
    expect(answered.length).toBeLessThan(340);
    expect(answered.filter((line) => line.startsWith("## ")).length).toBeGreaterThan(5);
    expect(answered.filter((line) => line.startsWith("### ")).length).toBeGreaterThan(5);
    const table = answered.filter((line) => line.startsWith("|"));
    // A heading row, the rule under it, and six rows of four columns.
    expect(table).toHaveLength(8);
    expect(table.every((row) => row.split("|").length === 6)).toBe(true);
    expect(answered.filter((line) => line.startsWith("```"))).toEqual([
      ...["```ts", "```", "```css", "```", "```sh", "```"],
    ]);
    expect(fenced(answer, "ts").length).toBeWithin(36, 46);
    expect(fenced(answer, "css").length).toBeWithin(12, 19);
    expect(fenced(answer, "sh").length).toBeWithin(6, 11);
    expect(answered.some((line) => /^\d+\. /.test(line))).toBe(true);
    expect(answered.some((line) => line.startsWith("- "))).toBe(true);
    expect(answered.some((line) => line.startsWith("  - "))).toBe(true);
    expect(answered.some((line) => line.startsWith("   - "))).toBe(true);
    expect(answer).toMatch(/\*\*[^*]+\*\*/);
    expect(answer).toMatch(/(^|[^*])\*[^*\n]+\*([^*]|$)/);
    expect(answer).toMatch(/`[^`\n]+`/);
    expect(answered.at(-5)).toBe("## Summary");
    // Every link to a place in a file leads to a line that file has.
    const links = [...answer.matchAll(/\[([^\]]+):(\d+)\]\(([^)#]+)#L(\d+)\)/g)];
    expect(links.length).toBeGreaterThanOrEqual(8);
    for (const [, shown, line, path, target] of links) {
      const file = bookingFiles.find((one) => one.path === path);
      expect([shown, line]).toEqual([path, target]);
      expect(file?.after?.split("\n")[Number(line) - 1]?.trim()).toBeTruthy();
    }

    // After it, a short second exchange: his question, one step, one paragraph.
    const after = talk.slice(talk.findIndex(({ text }) => text === answer) + 1);
    expect(after.map(({ role }) => role)).toEqual(["user", "did", "assistant"]);
    expect(after[0]?.text).toEndWith("The old one at least sent the form.");
    expect(after[2]?.text).not.toContain("\n");
    expect(after[2]?.text.length).toBeGreaterThan(300);
  } finally {
    dispose();
  }
});

test("its steps fill the log, each with what it printed, and the failed run shows the failure", async () => {
  const { lines, receive, dispose } = await busy();
  try {
    receive(`job-open 1 ${job}`);
    const rows = lines.filter((line) => line.startsWith("run\t1\t")).map((row) => row.split("\t"));
    expect(rows.length).toBeGreaterThanOrEqual(25);
    expect(rows.map(([, , index]) => Number(index))).toEqual(rows.map((_, index) => index));
    const output = (index: number) => {
      receive(`run-open 1 ${index}`);
      const [, , at, text = ""] = lastOf(lines, "run-output").split("\t");
      expect(at).toBe(String(index));
      return text.split("\x1f");
    };
    // Reads, searches, edits and commands, and nothing that printed nothing.
    const kinds = new Set(rows.map(([, , , , words = ""]) => words.split(" ")[0]));
    expect([...kinds].sort()).toEqual(["Edited", "Looked", "Ran", "Read", "Searched", "Wrote"]);
    for (const [, , index] of rows) expect(output(Number(index))).not.toEqual(["No output."]);

    const slips = rows.filter(([, , , state]) => state === "slip");
    expect(slips).toHaveLength(1);
    const [, , failed, , words, note] = slips[0] ?? [];
    expect([words, note]).toEqual(["Ran bun test test/booking/form.test.tsx", "2 failed · 3.4 s"]);
    const printed = output(Number(failed));
    expect(printed.length).toBeWithin(25, 45);
    expect(printed.filter((line) => line.startsWith("✗ "))).toHaveLength(2);
    expect(printed.filter((line) => line.startsWith("Expected: "))).toHaveLength(2);
    expect(printed).toContain('Received: "A walk takes 8 people at most."');
    expect(printed).toContain(" 2 fail");
    // The lines it shows around each failure are the test file's own.
    const test = bookingFiles.find(({ path }) => path === "test/booking/form.test.tsx");
    const source = test?.after?.split("\n") ?? [];
    const shown = printed.flatMap((line) => /^(\d+) \| (.*)$/.exec(line)?.slice(1, 3) ?? []);
    expect(shown.length).toBe(12);
    for (let at = 0; at < shown.length; at += 2)
      expect(source[Number(shown[at]) - 1]).toBe(shown[at + 1] ?? "");
    // The same run passes after the two edits that follow it.
    const later = rows.slice(Number(failed) + 1).map(([, , , state, step]) => `${state} ${step}`);
    expect(later.slice(0, 4)).toEqual([
      "did Searched for MAX_PARTY",
      "did Edited src/booking/validate.ts",
      "did Edited src/booking/form.tsx",
      "did Ran bun test test/booking/form.test.tsx",
    ]);
    expect(output(Number(failed) + 4)).toContain(" 9 pass");
  } finally {
    dispose();
  }
});

test("it changed six files by a few hundred lines, one of them new and one deleted", async () => {
  const { lines, receive, dispose } = await busy();
  try {
    receive(`job-open 1 ${job}`);
    const [, , , added, deleted, count, ...fields] = lastOf(lines, "changes").split("\t");
    expect(count).toBe("6");
    const files = Array.from({ length: 6 }, (_, i) => {
      const [path = "", plus = "", minus = ""] = fields.slice(i * 4, i * 4 + 3);
      return { path, added: Number(plus), deleted: Number(minus) };
    });
    expect(files.map(({ path }) => path)).toEqual(bookingFiles.map(({ path }) => path));
    const sum = (of: (file: (typeof files)[number]) => number) =>
      files.reduce((total, file) => total + of(file), 0);
    expect([sum((file) => file.added), sum((file) => file.deleted)]).toEqual([
      Number(added),
      Number(deleted),
    ]);
    expect(Number(added) + Number(deleted)).toBeWithin(300, 900);
    // The side panel shows every line of a new file as added and of a deleted one as removed.
    const kindsOf = (index: number) => {
      receive(`change-open 1 ${index}`);
      const [, , , at, rows, ...cells] = lastOf(lines, "change").split("\t");
      expect([at, cells.length]).toEqual([String(index), Number(rows) * 4]);
      return new Set(cells.filter((_, cell) => cell % 4 === 0));
    };
    const fresh = files.findIndex(({ deleted }) => deleted === 0);
    const gone = files.findIndex(({ added }) => added === 0);
    expect([files[fresh]?.path, files[gone]?.path]).toEqual([
      "src/booking/validate.ts",
      "src/booking/legacy-form.js",
    ]);
    expect([bookingFiles[fresh]?.before, bookingFiles[gone]?.after]).toEqual([null, null]);
    expect([[...kindsOf(fresh)], [...kindsOf(gone)]]).toEqual([["+"], ["-"]]);
    // A file that was edited shows what stayed beside what went and what came.
    expect([...kindsOf(2)].sort()).toEqual([" ", "+", "-"]);
    // What the answer's table says of each file is what the panel counts.
    const chat = said(lastOf(lines, "chat")).map(({ text }) => text);
    const table = chat.join("\n").split("\n");
    for (const { path, added: plus, deleted: minus } of files) {
      const row = table.find((line) => line.startsWith(`| \`${path}\` |`)) ?? "";
      const counted = [plus ? `+${plus}` : "", minus ? `−${minus}` : ""].filter(Boolean).join(" ");
      expect(row.split("|")[3]?.trim()).toBe(counted);
    }
    expect(table.at(-1)).toBeDefined();
    expect(chat.join("\n")).toContain(`6 files changed, +${added} −${deleted}.`);
  } finally {
    dispose();
  }
});
