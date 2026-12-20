import { expect, test } from "bun:test";
import type { PendingAsk } from "@keywork-app/protocol";
import { type AskClient, makeAsks } from "./asks.ts";

const write: PendingAsk = {
  sessionId: "garden",
  callId: "call-1",
  tool: "write",
  arguments: { path: "invite.md", content: "Doors at six.\n" },
  askedAt: "2026-12-16T17:00:00.000Z",
  preview: { path: "invite.md", before: "Doors at five.\n", after: "Doors at six.\n" },
};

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
  const review = makeAsks(client, "garden", 3, 4, (frame) => frames.push(frame));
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
  expect(review.frames[0]).toStartWith("ask\t3\t4\t1\t");
  expect(review.frames[0]).toContain("Doors at five.");
  expect(review.frames[0]).toContain("Doors at six.");
  expect(review.frames[0]).not.toContain("private");
  await Promise.all([review.answer(1, "allow"), review.answer(1, "deny")]);
  expect(review.frames[1]).toBe("ask\t3\t4\t2\t");
  expect(review.frames.at(-1)).toContain("before a restart");
  await review.answer(1, "allow");
  await review.answer(3, "deny");
  expect(review.sent).toEqual([
    ["call-1", "granted", "once"],
    ["call-2", "denied"],
  ]);
  expect(review.frames.slice(-2)).toEqual(["ask\t3\t4\t4\t", "notice\t3\t4\tDenied."]);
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
    await review.answer(1, "allow");
    expect(review.sent).toHaveLength(0);
    expect(review.frames[1]).toBe("ask\t3\t4\t2\t");
    expect(review.frames[2]).toContain("No answer was sent");
  }
});

test("a new event or closing the conversation cancels an in-flight recheck", async () => {
  for (const close of [true, false]) {
    const review = fixture();
    await review.refresh();
    const recheck = Promise.withResolvers<readonly PendingAsk[]>();
    review.client.asks = () => recheck.promise;
    const answering = review.answer(1, "allow");
    if (close) review.dispose();
    else await review.refresh();
    recheck.resolve([write]);
    await answering;
    expect(review.sent).toHaveLength(0);
    if (close) expect(review.frames).toHaveLength(2);
  }
});

test("an incomplete or misleading review requires the full app and cannot inject a frame", async () => {
  const { preview: _, ...noPreview } = write;
  for (const ask of [
    noPreview,
    { ...write, arguments: { path: "a\u202eb.md" } },
    { ...write, arguments: { path: "x".repeat(12000) } },
    { ...write, tool: "other" },
    { ...write, askedAt: "now\nask\t3\t4\t1\tchanged" },
  ]) {
    const review = fixture([ask]);
    await review.refresh();
    await review.answer(1, "allow");
    expect(review.frames).toEqual(["notice\t3\t4\tA request needs the full Stead app for review."]);
    expect(review.sent).toHaveLength(0);
  }
});

test("a lost answer response never triggers a second submission", async () => {
  const review = fixture();
  await review.refresh();
  review.client.answerAsk = async (...args) => {
    review.sent.push(args);
    throw new Error("network interrupted");
  };
  await review.answer(1, "allow");
  await review.answer(1, "allow");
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
  const sheet = review.frames[0]?.split("\t").at(-1)?.split("\x1f");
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
