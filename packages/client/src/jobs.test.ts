import type { JobsReport } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { keyworkClientOver } from "./client.ts";

const report: JobsReport = {
  jobs: [
    {
      session: "s1",
      project: "p1",
      creature: "moss",
      kind: "thread",
      title: "Take bookings on Sundays",
      createdAt: "2026-12-22T08:01:12.000Z",
      lastActivityAt: "2026-12-22T09:14:03.000Z",
      working: true,
      waiting: { asks: 1, tools: ["question"] },
      directory: "/work/booking-api",
      branch: "sundays",
      model: { provider: "codex", model: "some-model" },
      effort: "high",
      changes: { files: 3, added: 41, deleted: 7 },
    },
  ],
  projects: [
    {
      project: "p1",
      name: "booking-api",
      root: "/work/booking-api",
      answering: true,
      readAt: null,
    },
  ],
};

describe("jobs", () => {
  it("reads every conversation of a home with the projects they belong to", async () => {
    const client = keyworkClientOver(async (path, init) => {
      expect([init?.method ?? "GET", path]).toEqual(["GET", "/jobs"]);
      return Response.json(report);
    });
    expect(await client.jobs()).toEqual(report);
  });

  it("says when an older engine has no such list", async () => {
    const client = keyworkClientOver(async () =>
      Response.json({ error: "no such route" }, { status: 404 }),
    );
    expect(await client.jobs()).toMatchObject({ refused: "missing" });
  });

  it("starts work on a model and an effort, and says plainly when the model cannot do it", async () => {
    const sent: unknown[] = [];
    const client = keyworkClientOver(async (path, init) => {
      sent.push([init?.method, path, JSON.parse(String(init?.body))]);
      return sent.length === 1
        ? Response.json({ session: { workspace: "p1", session: "s2" } }, { status: 202 })
        : Response.json({ error: "Codex is signed out", code: "unusable-model" }, { status: 422 });
    });
    const start = { requestId: "r1", text: "fix it", model: "codex/some-model", effort: "high" };
    expect(await client.startCreatureProjectThread("moss", "p1", start)).toEqual({
      session: { workspace: "p1", session: "s2" },
    });
    expect(sent).toEqual([["POST", "/creatures/moss/projects/p1/threads", start]]);
    await expect(client.startCreatureProjectThread("moss", "p1", start)).rejects.toMatchObject({
      status: 422,
      code: "unusable-model",
      message: "Codex is signed out",
    });
  });
});

describe("an agent program's own ways", () => {
  const sending = (status: number, body: unknown) => {
    const sent: unknown[] = [];
    const client = keyworkClientOver(async (path, init) => {
      sent.push([init?.method, path, JSON.parse(String(init?.body))]);
      return Response.json(body, { status });
    });
    return { sent, client };
  };

  it("sends the answer that was picked, with its verdict and what he wrote to a no", async () => {
    const { sent, client } = sending(200, {});
    const always = { id: "allow-1", label: "Allow, and don't ask again", verdict: "granted" };
    const stop = { id: "stop", label: "Deny and stop", verdict: "denied" };
    expect(await client.answerWith("c/1", { ...always, verdict: "granted" }, "unread")).toBe(
      "settled",
    );
    expect(await client.answerWith("c/1", { ...stop, verdict: "denied" }, " use bun ")).toBe(
      "settled",
    );
    expect(sent).toEqual([
      ["POST", "/asks/c%2F1", { verdict: "granted", choice: "allow-1" }],
      ["POST", "/asks/c%2F1", { verdict: "denied", choice: "stop", note: "use bun" }],
    ]);
  });

  it("puts a conversation in a mode, and passes on why the program does not have it", async () => {
    const taken = sending(200, { mode: "plan" });
    expect(await taken.client.setMode("s 1", "plan")).toEqual({ mode: "plan" });
    expect(taken.sent).toEqual([["POST", "/sessions/s%201/mode", { mode: "plan" }]]);
    const refused = sending(422, { error: "Codex has no mode named plan" });
    expect(await refused.client.setMode("s1", "plan")).toEqual({
      refused: "invalid",
      detail: "Codex has no mode named plan",
    });
  });
});

describe("answering a question", () => {
  const answered = (status: number, body: unknown) => {
    const sent: unknown[] = [];
    const client = keyworkClientOver(async (path, init) => {
      sent.push([init?.method, path, JSON.parse(String(init?.body))]);
      return Response.json(body, { status });
    });
    return { sent, answer: () => client.answerQuestions("c/1", { days: ["Sunday"] }) };
  };

  it("sends the keeper's answers with the grant", async () => {
    const { sent, answer } = answered(200, {});
    expect(await answer()).toBe("settled");
    expect(sent).toEqual([
      ["POST", "/asks/c%2F1", { verdict: "granted", answers: { days: ["Sunday"] } }],
    ]);
  });

  it("names the question a refused answer was for, so it can stay open there", async () => {
    const refused = answered(400, { error: "Pick one of the choices.", question: "days" });
    expect(await refused.answer()).toEqual({
      refused: "answers",
      detail: "Pick one of the choices.",
      question: "days",
    });
  });

  it("tells a question that is gone from one someone else answered", async () => {
    expect(await answered(404, {}).answer()).toBe("missing");
    expect(await answered(409, {}).answer()).toBe("already-settled");
  });
});
