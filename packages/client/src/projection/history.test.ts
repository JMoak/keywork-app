import type { SessionDetail } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { historyEnvelopes, replayBase } from "./history.ts";
import { crateDeliveredLine, projectAll } from "./project.ts";
import { emptyProjection } from "./types.ts";

const detail: SessionDetail = {
  id: "s1",
  title: "echo",
  createdAt: "2026-09-06T12:00:00.000Z",
  lastActivityAt: "2026-09-06T12:05:00.000Z",
  messageCount: 4,
  cwd: "/work",
  live: false,
  asOf: 12,
  messages: [
    { role: "user", parts: [{ type: "text", text: "echo one" }] },
    {
      role: "assistant",
      parts: [
        { type: "tool-call", callId: "c1", name: "bash", arguments: { command: "echo one" } },
      ],
    },
    {
      role: "tool",
      parts: [{ type: "tool-result", callId: "c1", output: "one\n", isError: false }],
    },
    {
      role: "assistant",
      parts: [
        { type: "visible-thinking", text: "ok" },
        { type: "text", text: "done" },
      ],
    },
  ],
};

describe("historyEnvelopes", () => {
  it("replays stored messages as replay-flagged envelopes that project like the live stream did", () => {
    const envelopes = historyEnvelopes(detail);
    expect(envelopes.every((envelope) => envelope.payload.replay === true)).toBe(true);
    expect(envelopes.map((envelope) => envelope.type)).toEqual([
      "turn.started",
      "turn.delta",
      "tool.started",
      "tool.finished",
      "turn.delta",
      "turn.delta",
      "turn.completed",
    ]);
    const state = projectAll(emptyProjection, envelopes);
    expect(state.entries.map((entry) => entry.kind)).toEqual([
      "user",
      "tool",
      "thinking",
      "assistant",
    ]);
    expect(state.entries[1]).toMatchObject({
      run: { phase: "done", replay: true, durationMs: undefined, detail: ["one"] },
    });
    expect(state.entries[3]).toMatchObject({ text: "done", settled: true, replay: true });
    expect(state.usage.turns).toBe(0);
    expect(state.turn).toBeUndefined();
  });

  it("keeps a framed prompt, the creature's own instructions, out of the transcript, live and after a reload", () => {
    const frame = "You are Vey, the keeper's creature, and this is your first thread.";
    const origin = { kind: "creature", creature: "vey", thread: "s2" } as const;
    const introduced: SessionDetail = {
      ...detail,
      id: "s2",
      messages: [
        { role: "user", parts: [{ type: "text", text: frame }] },
        { role: "assistant", parts: [{ type: "text", text: "I am Vey." }] },
      ],
      reports: [
        { index: 0, entryId: "e1", at: detail.createdAt, text: frame, origin, kind: "frame" },
      ],
    };
    const reloaded = projectAll(emptyProjection, historyEnvelopes(introduced));
    expect(reloaded.entries.map((entry) => entry.kind)).toEqual(["assistant"]);
    const live = projectAll(emptyProjection, [
      {
        id: 1,
        ts: detail.createdAt,
        sessionId: "s2",
        type: "extension.notice",
        payload: {
          extension: "creature",
          level: "info",
          message: frame,
          detail: { origin, kind: "frame" },
        },
      },
      {
        id: 2,
        ts: detail.createdAt,
        sessionId: "s2",
        type: "turn.started",
        payload: { userText: frame, entryId: "e2", origin },
      },
    ]);
    expect(live.entries).toEqual([]);
    expect(live.turn).toMatchObject({ userText: frame, origin });
  });

  it("draws a turn the engine began once a host was let through as that answer, never as words the keeper wrote, live and after a reload", () => {
    const frame =
      "the keeper let you read from raw.githubusercontent.com from now on · try it again";
    const reach = { kind: "reach", host: "raw.githubusercontent.com", sends: false } as const;
    const said = (role: "user" | "assistant", text: string) =>
      ({ role, parts: [{ type: "text", text }] }) as const;
    const followed: SessionDetail = {
      ...detail,
      messages: [said("user", "read it"), said("assistant", "Refused."), said("user", frame)],
      reports: [
        {
          index: 2,
          entryId: "e3",
          at: detail.createdAt,
          text: frame,
          origin: reach,
          kind: "frame",
        },
      ],
    };
    const prompts = (state: ReturnType<typeof projectAll>) =>
      state.entries.flatMap((entry) =>
        entry.kind === "user" ? [[entry.text, entry.origin?.kind]] : [],
      );
    const reloaded = projectAll(emptyProjection, historyEnvelopes(followed));
    expect(prompts(reloaded)).toEqual([
      ["read it", undefined],
      [frame, "reach"],
    ]);
    const envelope = (id: number, type: string, payload: object) =>
      ({ id, ts: detail.createdAt, sessionId: "s1", type, payload }) as never;
    const live = projectAll(emptyProjection, [
      envelope(1, "turn.started", { userText: "read it" }),
      envelope(2, "turn.completed", {
        message: said("assistant", "Refused."),
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
      envelope(3, "extension.notice", {
        extension: "creature",
        level: "info",
        message: frame,
        detail: { origin: reach, entryId: "e3", kind: "frame" },
      }),
      envelope(4, "turn.started", { userText: frame, entryId: "e4", origin: reach }),
      envelope(5, "turn.interrupted", { message: { role: "assistant", parts: [] } }),
    ]);
    expect(prompts(live)).toEqual([
      ["read it", undefined],
      [frame, "reach"],
    ]);
    expect(live.entries.at(-1)).toMatchObject({ kind: "ending", prompt: undefined });
  });

  it("never offers the words a program went on with as a prompt to send again", () => {
    const origin = { kind: "program", agent: "claude" } as const;
    const envelope = (id: number, type: string, payload: object) =>
      ({ id, ts: detail.createdAt, sessionId: "s1", type, payload }) as never;
    const live = projectAll(emptyProjection, [
      envelope(1, "turn.started", { userText: "bun test completed", origin }),
      envelope(2, "turn.interrupted", { message: { role: "assistant", parts: [] } }),
    ]);
    expect(live.entries.at(-1)).toMatchObject({ kind: "ending", prompt: undefined });
  });

  it("replays how each turn ended after its last message, so a reload keeps failures and stops", () => {
    const said = (role: "user" | "assistant", text: string) =>
      ({ role, parts: [{ type: "text", text }] }) as const;
    const ended: SessionDetail = {
      ...detail,
      messages: [
        said("user", "fail the provider fell over"),
        said("user", "slow"),
        said("assistant", "Starting to answer and then"),
        said("user", "slow 300 100"),
        said("user", "say hello"),
        said("assistant", "Hello."),
      ],
      outcomes: [
        { index: 0, entryId: "p1", outcome: "failed", error: "the provider fell over" },
        { index: 1, entryId: "p2", outcome: "interrupted" },
        { index: 3, entryId: "p3", outcome: "shutdown" },
        { index: 4, entryId: "p4", outcome: "completed" },
      ],
    };
    const state = projectAll(replayBase(ended), historyEnvelopes(ended));
    const line = (entry: (typeof state.entries)[number]) =>
      entry.kind === "ending" ? `${entry.outcome}: ${entry.text} ← ${entry.prompt}` : entry.kind;
    expect(state.entries.map(line)).toEqual([
      "user",
      "failed: the provider fell over ← fail the provider fell over",
      "user",
      "assistant",
      "interrupted: interrupted ← slow",
      "user",
      "shutdown: the server stopped while this turn ran ← slow 300 100",
      "user",
      "assistant",
    ]);
    expect(state.entries[0]).toMatchObject({ kind: "user", entryId: "p1" });
    expect(state.entries.every((entry) => entry.kind !== "ending" || entry.replay)).toBe(true);
  });

  it("tells again that a turn only made way for words sent into the work, and of no other ending", () => {
    const said = (role: "user" | "assistant", text: string) =>
      ({ role, parts: [{ type: "text", text }] }) as const;
    const readAgain: SessionDetail = {
      ...detail,
      messages: [
        said("user", "ping the gate"),
        said("user", "and say kettle"),
        said("assistant", "kettle"),
        said("user", "stop there"),
        said("user", "fail"),
        said("user", "slow"),
      ],
      outcomes: [
        { index: 0, entryId: "p1", outcome: "interrupted", madeWay: true },
        { index: 1, entryId: "p2", outcome: "completed" },
        { index: 3, entryId: "p3", outcome: "interrupted" },
        // The mark means something on an interruption alone.
        { index: 4, entryId: "p4", outcome: "failed", error: "it fell over", madeWay: true },
        { index: 5, entryId: "p5", outcome: "shutdown", madeWay: true },
      ],
    };
    const envelopes = historyEnvelopes(readAgain);
    const interruptions = envelopes.filter(({ type }) => type === "turn.interrupted");
    expect(interruptions.map(({ payload }) => "madeWay" in payload)).toEqual([true, false, false]);
    const state = projectAll(replayBase(readAgain), envelopes);
    const endings = state.entries.flatMap((entry) =>
      entry.kind === "ending" ? [[entry.outcome, entry.prompt, entry.madeWay]] : [],
    );
    expect(endings).toEqual([
      ["interrupted", "ping the gate", true],
      ["interrupted", "stop there", undefined],
      ["failed", "fail", undefined],
      ["shutdown", "slow", undefined],
    ]);
    // The same history from an engine that does not say (contract 1.48) marks none.
    const silent: SessionDetail = {
      ...readAgain,
      outcomes: (readAgain.outcomes ?? []).map(({ madeWay: _, ...mark }) => mark),
    };
    const before = projectAll(replayBase(silent), historyEnvelopes(silent));
    expect(before.entries.some((entry) => entry.kind === "ending" && entry.madeWay)).toBe(false);
  });

  it("keeps the delivered line on a turn read again that delivered, and gives none to a plain reply", () => {
    const said = (role: "user" | "assistant", text: string) =>
      ({ role, parts: [{ type: "text", text }] }) as const;
    const own = { kind: "creature", creature: "hal", thread: detail.id } as const;
    const label = (index: number, entryId: string, text: string) =>
      ({ index, entryId, at: detail.createdAt, text, origin: own }) as const;
    const readAgain: SessionDetail = {
      ...detail,
      messages: [
        said("user", "good morning"),
        said("assistant", "Good morning."),
        said("user", "write the list"),
        said("assistant", "I wrote the list."),
      ],
      outcomes: [
        { index: 0, entryId: "p1", outcome: "completed", delivery: null },
        { index: 2, entryId: "p2", outcome: "completed", delivery: "5d0c1f6a9b3e7a41" },
      ],
      reports: [label(2, "r1", "Good morning."), label(4, "r2", "I wrote the list.")],
    };
    const state = projectAll(replayBase(readAgain), historyEnvelopes(readAgain));
    expect(
      state.entries.map((entry) => (entry.kind === "notice" ? entry.text : entry.kind)),
    ).toEqual(["user", "assistant", "user", "assistant", crateDeliveredLine]);
  });

  it("gives replayed envelopes negative ids so they never advance the resume point", () => {
    const state = projectAll(emptyProjection, historyEnvelopes(detail));
    expect(state.lastEventId).toBeLessThan(0);
  });
});
