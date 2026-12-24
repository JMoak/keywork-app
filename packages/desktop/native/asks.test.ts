import { expect, test } from "bun:test";
import type { OfferedAnswer, PendingAsk } from "@keywork-app/protocol";
import { type AskClient, askFrame, askParts, makeAsks } from "./asks.ts";

const write: PendingAsk = {
  sessionId: "garden",
  callId: "call-1",
  tool: "write",
  arguments: { path: "invite.md", content: "Doors at six.\n" },
  askedAt: "2026-12-16T17:00:00.000Z",
  preview: { path: "invite.md", before: "Doors at five.\n", after: "Doors at six.\n" },
};

/** The places of the engine's two answers in the list a request is shown with. */
const allow = 0;
const deny = 1;

function fixture(initial: PendingAsk[] = [write]) {
  let pending = initial;
  const sent: Parameters<AskClient["answerAsk"]>[] = [];
  const frames: string[] = [];
  const client: AskClient = {
    asks: async () => pending,
    async answerAsk(...args) {
      sent.push(args);
      pending = pending.filter((ask) => ask.callId !== args[0]);
      return "settled";
    },
  };
  const review = makeAsks(client, "garden", 3, (frame) => frames.push(frame));
  return {
    ...review,
    sent,
    frames,
    client,
    replace: (next: PendingAsk[]) => {
      pending = next;
    },
  };
}

test("a review targets one conversation and one call even when the user answers twice", async () => {
  const other = { ...write, sessionId: "other", callId: "c0", arguments: { path: "private" } };
  const next = { ...write, callId: "call-2", carried: true };
  const review = fixture([other, write, next]);
  await review.refresh();
  await review.refresh();
  expect(review.frames).toHaveLength(1);
  expect(review.frames[0]).toStartWith("ask\t3\t1\t");
  expect(review.frames[0]).toContain("Doors at five.");
  expect(review.frames[0]).toContain("Doors at six.");
  expect(review.frames[0]).not.toContain("private");
  await Promise.all([review.answer(1, allow), review.answer(1, deny)]);
  expect(review.frames[1]).toBe("ask\t3\t2\t");
  expect(review.frames.at(-1)).toContain("before a restart");
  await review.answer(1, allow);
  await review.answer(3, deny);
  expect(review.sent).toEqual([
    ["call-1", "granted", "once"],
    ["call-2", "denied"],
  ]);
  expect(review.frames.slice(-2)).toEqual(["ask\t3\t4\t", "notice\t3\tDenied."]);
});

test("the same call ID cannot authorize a changed, transferred, ambiguous or revoked action", async () => {
  const foreign = { ...write, sessionId: "other" };
  for (const next of [
    [{ ...write, arguments: { path: "changed" } }],
    [{ ...write, preview: { path: "invite.md", before: null, after: "replaced" } }],
    [{ ...write, askedAt: "2026-12-16T18:00:00.000Z" }],
    [foreign],
    [write, foreign],
    [],
  ]) {
    const review = fixture();
    await review.refresh();
    review.replace(next);
    await review.answer(1, allow);
    expect(review.sent).toHaveLength(0);
    expect(review.frames[1]).toBe("ask\t3\t2\t");
    expect(review.frames[2]).toContain("No answer was sent");
  }
});

test("a new event or closing the conversation cancels an in-flight recheck", async () => {
  for (const close of [true, false]) {
    const review = fixture();
    await review.refresh();
    const recheck = Promise.withResolvers<readonly PendingAsk[]>();
    review.client.asks = () => recheck.promise;
    const answering = review.answer(1, allow);
    if (close) review.dispose();
    else await review.refresh();
    recheck.resolve([write]);
    await answering;
    expect(review.sent).toHaveLength(0);
    if (close) expect(review.frames).toHaveLength(2);
  }
});

test("a request that hides, lacks or overfills something is shown as it is, stays answerable and cannot inject a frame", async () => {
  const { preview: _, ...noPreview } = write;
  const long = `${"x".repeat(12000)}.md`;
  for (const [ask, holds] of [
    [noPreview, "asks to write invite.md"],
    [{ ...write, arguments: { path: "a\u202eb.md" } }, "a<U+202E>b.md"],
    [{ ...write, arguments: { path: long } }, "This is as much as fits here."],
    [{ ...write, tool: "mcp__garden__water" }, "invite.md"],
    [{ ...write, askedAt: "now\nask\t3\t1\tchanged" }, "Asked just now"],
  ] as const) {
    const review = fixture([ask]);
    await review.refresh();
    expect(review.frames).toHaveLength(1);
    const [frame = ""] = review.frames;
    expect(frame).toStartWith("ask\t3\t1\t");
    expect(frame).toContain(holds);
    expect(frame).not.toMatch(/[\n\r\u202e]|changed/);
    expect((frame.split("\t")[3] ?? "").length).toBeLessThanOrEqual(12_000);
    await review.answer(1, allow);
    expect(review.sent).toEqual([["call-1", "granted", "once"]]);
  }
});

test("a lost answer response never triggers a second submission", async () => {
  const review = fixture();
  await review.refresh();
  review.client.answerAsk = async (...args) => {
    review.sent.push(args);
    throw new Error("network interrupted");
  };
  await review.answer(1, allow);
  await review.answer(1, allow);
  expect(review.sent).toEqual([["call-1", "granted", "once"]]);
  expect(review.frames.join("\n")).toContain("could not be confirmed");
});

test("a request from ahead of the local clock never exposes a wire timestamp", async () => {
  const review = fixture([{ ...write, askedAt: "9999-01-01T01:10:00Z" }]);
  await review.refresh();
  expect(review.frames[0]).toContain("just now");
  expect(review.frames[0]).not.toContain("9999-01-01");
});

test("the question names the subject and file lines cannot impersonate sheet headings", async () => {
  const review = fixture([
    {
      ...write,
      arguments: { path: "invite.md", content: "Before\nAfter\n", mode: 420 },
      preview: { path: "invite.md", before: null, after: "Before\nAfter\n" },
    },
  ]);
  await review.refresh();
  const fields = review.frames[0]?.split("\t");
  expect(fields).toHaveLength(14);
  const sheet = fields?.[3]?.split("\x1f");
  // Under the file's own name the sheet goes on: what else the call carries, and the new text.
  const under = sheet?.slice((sheet?.indexOf("│ invite.md") ?? 0) + 1) ?? [];
  expect(fields?.slice(4)).toEqual([
    "asks to write",
    "invite.md",
    String(under.filter((line) => line.trim() !== "").length),
    // The engine offers its own two answers, and nothing that would outlast this call.
    "2",
    ...["y", "Allow once", ""],
    ...["n", "Deny", ""],
  ]);
  expect(Number(fields?.[6])).toBeGreaterThan(6);
  expect(sheet?.[0]).toBe("asks to write invite.md");
  expect(sheet?.filter((line) => line === "After")).toHaveLength(1);
  expect(sheet).toContain("│ Before");
  expect(sheet).toContain("│ After");
  expect(sheet).toContain("│ │ 420");
  expect(sheet).not.toContain("Arguments");
});

test("command reviews preserve shell operators and show the entire command", async () => {
  const { preview: _, ...base } = write;
  const command = "bun test && echo ready";
  const review = fixture([{ ...base, tool: "bash", arguments: { command } }]);
  await review.refresh();
  expect(review.frames[0]).toContain("asks to run bun test && echo ready");
  expect(review.frames[0]).toContain("│ bun test && echo ready");
});

test("the card is sent the whole of what is asked, however long, and the sheet's first line names it", async () => {
  const { preview: _, ...base } = write;
  const command = `echo ${"a".repeat(600)}`;
  const run = fixture([{ ...base, tool: "bash", arguments: { command } }]);
  await run.refresh();
  const asked = run.frames[0]?.split("\t") ?? [];
  // Nothing of it is cut on the way: the window wraps it and offers the rest behind a press.
  expect(asked[5]).toBe(command);
  expect(asked[6]).toBe("0");
  expect(asked[3]).toContain(`│ ${command}`);
  // The one line that names it for a screen reader and the lists keeps its start.
  expect(asked[3]?.split("\x1f")[0]).toBe(`asks to run ${command.slice(0, 479)}…`);

  // A long path is whole too; the line that names it keeps its end, where the file's name is.
  const path = `${"deep/".repeat(120)}notes.md`;
  const read = fixture([{ ...base, tool: "read", arguments: { path } }]);
  await read.refresh();
  const file = read.frames[0]?.split("\t") ?? [];
  expect(file[5]).toBe(path);
  expect(file[3]?.split("\x1f")[0]).toBe(`asks to read …${path.slice(-479)}`);
  expect(file[3]).toContain(`│ ${path}`);

  // A command of several lines keeps them, each its own.
  const script = "cat > list.csv <<'EOF'\nwalk,places\nmorning,12\nEOF\nbun run seed.ts list.csv";
  const many = fixture([{ ...base, tool: "bash", arguments: { command: script } }]);
  await many.refresh();
  expect(many.frames[0]?.split("\t")[5]?.split("\x1f")).toEqual(script.split("\n"));
});

test("a change of files Codex has not listed is asked as that, in its folder, with Codex's own answers", async () => {
  const { preview: _, ...base } = write;
  const reason = "The files are outside the folder this conversation may write in.";
  const choices: OfferedAnswer[] = [
    { id: "accept", label: "Allow", verdict: "granted" },
    { id: "acceptForSession", label: "Allow for this session", verdict: "granted" },
    { id: "decline", label: "Decline", verdict: "denied" },
    { id: "cancel", label: "Stop", verdict: "denied" },
  ];
  const change = { ...base, tool: "file_change", reason, choices };
  const root = "C:\\work\\booking-api";
  const run = fixture([{ ...change, arguments: { root } }]);
  await run.refresh();
  const asked = run.frames[0]?.split("\t") ?? [];
  const sheet = asked[3]?.split("\x1f") ?? [];
  // The line that names it, why it is asked, and the folder whole under its own heading.
  expect(sheet[0]).toBe(`asks to change files in ${root}`);
  expect(sheet).toContain(reason);
  expect(sheet.slice(-3)).toEqual(["", "Folder", `│ ${root}`]);
  // On the card: "asks to change files in", and the folder in the box, with nothing more behind.
  expect(asked.slice(4, 7)).toEqual(["asks to change files in", root, "0"]);
  // Never as a tool of some other name, and never with its folder said twice.
  expect(asked.join("\t")).not.toMatch(/file.change|asks to use|Tool/);
  expect(asked[3]?.split(root)).toHaveLength(3);
  // Codex's own answers, in its order.
  expect(asked[7]).toBe("4");
  expect([8, 11, 14, 17].map((at) => asked[at + 1])).toEqual(choices.map(({ label }) => label));
  // The first that allows and the first that declines take y and n; his words go with the n.
  expect([8, 11, 14, 17].map((at) => asked[at])).toEqual(["y", "a", "n", "b"]);
  expect(asked.at(-1)).toBe(reason);

  // With no folder named, it is a change of files, and the card still says what is asked.
  const bare = fixture([{ ...change, arguments: {} }]);
  await bare.refresh();
  const plain = bare.frames[0]?.split("\t") ?? [];
  expect(plain[3]?.split("\x1f")[0]).toBe("asks to change files");
  expect(plain.slice(4, 7)).toEqual(["asks to change", "files", "0"]);
  expect(plain[3]).not.toMatch(/Folder|Tool|file.change/);
});

test("the reader sends a request's verb phrase and subject apart so the window never splits them", () => {
  const sheet = (question: string, ...under: string[]) => [question, ...under].join("\x1f");
  expect(askParts("asks to read invitation.md")).toEqual(["asks to read", "invitation.md", 0]);
  expect(askParts("asks to run bun test && echo done")).toEqual([
    "asks to run",
    "bun test && echo done",
    0,
  ]);
  expect(askParts("Review request?")).toEqual(["asks", "Review request?", 0]);
  // What it is about stands whole under the sheet's first heading, in its own lines, and what
  // the sheet has beyond that is counted.
  expect(
    askParts(
      sheet("asks to run bun test…", "Asked 10:00", "", "Command", "│ bun test", "│ --watch"),
    ),
  ).toEqual(["asks to run", "bun test\x1f--watch", 0]);
  expect(
    askParts(
      sheet(
        ...["asks to edit a.md", "Asked 10:00", "", "File", "│ a.md"],
        ...["", "Before", "│ one", "", "After", "│ two"],
      ),
    ),
  ).toEqual(["asks to edit", "a.md", 4]);
  // A line of the file that looks like a heading is not one: only the first heading counts.
  expect(
    askParts(sheet("asks to write a.md", "", "File", "│ a.md", "", "After", "│ ", "│ Command")),
  ).toEqual(["asks to write", "a.md", 3]);
  expect(askFrame(2, 4, "asks to read a.md\x1fline two").split("\t")).toEqual([
    "ask",
    "2",
    "4",
    "asks to read a.md\x1fline two",
    "asks to read",
    "a.md",
    "0",
    "0",
  ]);
  // A closed request carries no parts.
  expect(askFrame(2, 5, "")).toBe("ask\t2\t5\t");
});

test("a place that holds no answer sends nothing and leaves the request standing", async () => {
  const review = fixture();
  await review.refresh();
  for (const place of [2, 9, -1, 0.5]) await review.answer(1, place);
  expect(review.sent).toHaveLength(0);
  expect(review.frames).toHaveLength(1);
  await review.answer(1, deny);
  expect(review.sent).toEqual([["call-1", "denied"]]);
});
