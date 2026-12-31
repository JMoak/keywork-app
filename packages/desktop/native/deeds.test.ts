import { expect, test } from "bun:test";
import type { ToolRun } from "@keywork-app/client";
import {
  type Deed,
  deedLines,
  deedOf,
  deedWords,
  logOutput,
  logRow,
  secondsWords,
  wantsWords,
} from "./deeds.ts";

const did = (tool: string, subject: string, more: Partial<Deed> = {}): Deed => ({
  tool,
  subject,
  state: "did",
  ...more,
});

test("a skipped read stays separate from the files that were actually read", () => {
  const skipped = deedOf({
    callId: "b",
    name: "read",
    subject: "b.ts",
    phase: "skipped",
    detail: ["skipped after a refusal"] as readonly string[],
  } as ToolRun);
  const deeds = [did("read", "a.ts"), skipped, did("read", "c.ts")];
  expect(deedLines(deeds, 0).map(({ role, text }) => [role, text])).toEqual([
    ["did", "Read a.ts"],
    ["slip", "Wanted to read b.ts"],
    ["did", "Read c.ts"],
  ]);
  expect(skipped.note).toBe("skipped");
  expect(skipped.output).toEqual(["skipped after a refusal"]);
});

test("reads and searches in a row fold into one line, and anything else ends the run", () => {
  const words = (deeds: Deed[]) =>
    deedLines(deeds, 0).map(({ text, tail }) => [text, ...tail.map(([, words]) => words)]);
  expect(words([did("read", "src/times.ts")])).toEqual([["Read src/times.ts"]]);
  expect(
    words([
      did("read", "src/times.ts"),
      did("read", "src/plan.ts"),
      did("read", "src/plan.ts"),
      did("grep", "doors"),
    ]),
  ).toEqual([["Read 2 files, searched once", "times, plan"]]);
  expect(words(["a", "b", "c", "d", "e"].map((name) => did("read", `src/${name}.ts`)))).toEqual([
    ["Read 5 files", "a, b, c and 2 more"],
  ]);
  expect(words([did("grep", "doors"), did("glob", "*.ts")])).toEqual([["Searched 2 times"]]);
  expect(
    words([
      did("read", "a.ts"),
      did("bash", "bun test", { note: "12 passed" }),
      did("read", "b.ts"),
    ]),
  ).toEqual([["Read a.ts"], ["Ran bun test", "12 passed"], ["Read b.ts"]]);
  // A read that is still going, or that failed, is never folded away.
  expect(
    deedLines(
      [
        did("read", "a.ts"),
        did("read", "b.ts", { state: "slip" }),
        did("read", "c.ts", { state: "doing", since: 0 }),
      ],
      61_000,
    ).map(({ role, text, tail }) => [role, text, tail[0]?.[1]]),
  ).toEqual([
    ["did", "Read a.ts", undefined],
    ["slip", "Read b.ts", "did not work"],
    ["doing", "Reading c.ts", "1 min 1 s"],
  ]);
});

test("an edit says what it added and removed, each in its own tone", () => {
  expect(deedLines([did("edit", "src/a.ts", { added: 18, deleted: 4 })], 0)).toEqual([
    {
      role: "did",
      text: "Edited src/a.ts",
      tail: [
        ["a", "+18"],
        ["c", "-4"],
      ],
    },
  ]);
});

test("a deed's words are plain, whole and unable to forge a line", () => {
  expect(deedWords(did("web_search", "opening hours"))).toBe("Searched the web for opening hours");
  expect(deedWords(did("weave", "a scarf"))).toBe("Used weave a scarf");
  expect(deedWords(did("bash", "echo one\n\trun\t2\t0"))).toBe("Ran echo one run 2 0");
  expect(logRow(2, 0, did("bash", "a", { note: "x\ty\nz" }))).toBe("run\t2\t0\tdid\tRan a\tx y z");
  expect([999, 59_999, 60_000, 125_000, -5].map(secondsWords)).toEqual([
    "0 s",
    "59 s",
    "1 min 0 s",
    "2 min 5 s",
    "0 s",
  ]);
  const long = Array.from({ length: 2_005 }, (_, i) => `line ${i}`);
  const shown = logOutput(1, 0, did("bash", "a", { output: long }))
    .split("\t")[3]
    ?.split("\x1f");
  expect(shown).toHaveLength(2_001);
  expect(shown?.slice(0, 2)).toEqual(["The last 2000 of 2005 lines.", "line 5"]);
});

test("the engine's word on a step becomes how it stands, and an allowed step carries no mark", () => {
  const run = (more: Partial<ToolRun>) =>
    deedOf({ callId: "c", name: "bash", subject: "bun test", phase: "done", ...more } as ToolRun);
  expect(run({ durationMs: 900, detail: ["", " 12 pass", " 0 fail"] })).toMatchObject({
    state: "did",
    ms: 900,
    note: "12 passed",
  });
  expect(run({ detail: ["ok"] }).note).toBeUndefined();
  expect(run({ phase: "running", startedAt: "2026-12-22T10:00:00Z", durationMs: 5 })).toMatchObject(
    {
      state: "doing",
      since: Date.parse("2026-12-22T10:00:00Z"),
      ms: undefined,
    },
  );
  expect(run({ phase: "asking" })).toMatchObject({ state: "doing", note: "waits for you" });
  expect(run({ phase: "refused" })).toMatchObject({ state: "slip", note: "not allowed" });
  expect(run({ phase: "failed", exitNote: "exit 1" })).toMatchObject({
    state: "slip",
    note: "exit 1",
  });
  expect(run({ stopped: true })).toMatchObject({ state: "slip", note: "stopped" });
});

test("a step that waits for his answer says what it wants to do, and never that it does it", () => {
  const run = (more: object) =>
    deedOf({
      callId: "c",
      name: "bash",
      subject: "printf 'matcha' >> teas.txt",
      ...more,
    } as ToolRun);
  // While its request waits the step has not begun.
  const asking = run({ phase: "asking" });
  expect(deedWords(asking)).toBe("Wants to run printf 'matcha' >> teas.txt");
  expect(asking).toMatchObject({ state: "doing", note: "waits for you" });
  // A program's own step is told as started while its request still waits: it waits all the same.
  const started = run({ phase: "running", startedAt: "2026-12-22T10:00:00Z", ask: {} });
  expect(deedWords(started)).toBe("Wants to run printf 'matcha' >> teas.txt");
  expect(started.note).toBe("waits for you");
  // Allowed, it runs and then has run; with no request it was running all along.
  expect(deedWords(run({ phase: "running" }))).toBe("Running printf 'matcha' >> teas.txt");
  expect(deedWords(run({ phase: "done" }))).toBe("Ran printf 'matcha' >> teas.txt");
  // Refused, it never ran, and says so.
  const refused = run({ phase: "refused" });
  expect(deedWords(refused)).toBe("Wanted to run printf 'matcha' >> teas.txt");
  expect(refused).toMatchObject({ state: "slip", note: "not allowed" });
  // A conversation opened after its turn began has not heard the turn start, and takes it for
  // over. A step whose request waits is not over for that: it still wants, and never "stopped".
  const late = deedOf(
    { callId: "c", name: "bash", subject: "bun test", phase: "running" } as ToolRun,
    undefined,
    true,
    true,
  );
  expect(late).toMatchObject({ state: "doing", note: "waits for you" });
  expect(deedWords(late)).toBe("Wants to run bun test");
  // Without a request, a step that never ended in a turn that is over was cut off with it.
  const cut = deedOf(
    { callId: "c", name: "bash", subject: "bun test", phase: "running" } as ToolRun,
    undefined,
    true,
  );
  expect(cut).toMatchObject({ state: "slip", note: "stopped" });
  // Every kind of step has its own words for what it would do.
  const wants = (name: string, subject: string) =>
    deedWords(deedOf({ callId: "c", name, subject, phase: "asking" } as ToolRun));
  expect(wants("edit", "src/menu.tsx")).toBe("Wants to edit src/menu.tsx");
  expect(wants("write", "notes.md")).toBe("Wants to write notes.md");
  expect(wants("read", "a.md")).toBe("Wants to read a.md");
  expect(wants("web_fetch", "https://example.com")).toBe("Wants to open https://example.com");
  expect(wantsWords("grep", "matcha")).toBe("Wants to search for matcha");
  // A change of files a program has not listed yet is that, with its folder where it names one.
  expect(wants("file_change", "C:/work/shed")).toBe("Wants to change files in C:/work/shed");
  expect(wants("file_change", "")).toBe("Wants to change files");
  const change = (phase: string) =>
    deedWords(
      deedOf({ callId: "c", name: "file_change", subject: "C:/work/shed", phase } as ToolRun),
    );
  expect(change("refused")).toBe("Wanted to change files in C:/work/shed");
  expect(change("running")).toBe("Changing files in C:/work/shed");
  expect(change("done")).toBe("Changed files in C:/work/shed");
  // A tool the window has no words for is named as the program names it.
  expect(wants("mcp__teas__list", "")).toMatch(/^Wants to use /);
});

test("a command is told by what it does, without the folder it goes to first", () => {
  const run = { callId: "c", name: "bash", subject: "cd tea-shop && cat teas.txt", phase: "done" };
  expect(deedWords(deedOf(run as ToolRun))).toBe("Ran cat teas.txt");
  expect(deedWords(deedOf({ ...run, subject: "cd tea-shop" } as ToolRun))).toBe("Ran cd tea-shop");
});

test("a step that never ended reads as stopped once its turn is over", () => {
  const run = { callId: "c", name: "bash", subject: "bun test", phase: "running" } as ToolRun;
  expect(deedOf(run, undefined, true)).toMatchObject({ state: "slip", note: "stopped" });
  expect(deedOf(run)).toMatchObject({ state: "doing" });
  // A request that outlived a restart still waits for him.
  expect(deedOf({ ...run, phase: "asking" }, undefined, true)).toMatchObject({
    state: "doing",
    note: "waits for you",
  });
});
