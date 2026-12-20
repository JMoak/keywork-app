import { describe, expect, it } from "vitest";
import { keyworkClientOver } from "./client.ts";

describe("model connections", () => {
  it("sends a write-only key once in the body and preserves the saved and effective choices", async () => {
    let calls = 0;
    const saved = {
      connection: {
        name: "mill",
        endpoint: "https://mill.test",
        verifiedAt: "now",
        models: ["a", "b"],
      },
      choices: ["mill/a"],
      cannotTalk: ["mill/b"],
      starting: { model: "mill/a", configured: null },
      models: { nodes: [] },
    };
    const client = keyworkClientOver(async (path, init) => {
      calls++;
      expect([init?.method, path]).toEqual(["POST", "/models/connections"]);
      expect(JSON.parse(String(init?.body))).toEqual({
        target: "custom",
        name: "mill",
        endpoint: "https://mill.test",
        key: "test-only",
      });
      return Response.json(saved);
    });
    const result = await client.connectModel({
      target: "custom",
      name: "mill",
      endpoint: "https://mill.test",
      key: "test-only",
    });
    expect(result).toEqual(saved);
    expect(calls).toBe(1);
  });

  it("keeps field refusals distinct and drops secrets from refusals and transport errors", async () => {
    for (const status of [422, 500, 0]) {
      const client = keyworkClientOver(async () => {
        if (!status) throw new Error("could not send test-only");
        return Response.json(
          { refused: "verification", field: "key", error: "refused test-only" },
          { status },
        );
      });
      const answer = await client.connectModel({ target: "openai", key: "test-only" });
      expect(answer).toMatchObject({ refused: status === 422 ? "verification" : "failed" });
      if (status === 422) expect(answer).toMatchObject({ field: "key" });
      expect(JSON.stringify(answer)).not.toContain("test-only");
    }
  });

  it("keeps a refusal without a field and discards unrecognized field values", async () => {
    for (const field of [undefined, "test-only"]) {
      const client = keyworkClientOver(async () =>
        Response.json({ refused: "draft", field, error: "check the draft" }, { status: 422 }),
      );
      expect(await client.connectModel({ target: "custom", key: "test-only" })).toEqual({
        refused: "draft",
        error: "check the draft",
      });
    }
  });

  it("reports a failed starting-model write when the response is lost or unreadable", async () => {
    for (const unreadable of [false, true]) {
      const client = keyworkClientOver(async () => {
        if (unreadable) return new Response("interrupted");
        throw new Error("private transport detail");
      });
      expect(await client.chooseStartingModel({ model: "mill/a" })).toEqual({
        refused: "failed",
        detail: "could not confirm the starting model",
      });
    }
  });

  it("keeps an explicit null previous value and distinguishes conflicts from an unusable model", async () => {
    const client = keyworkClientOver(async (path, init) => {
      expect([init?.method, path]).toEqual(["PUT", "/models/starting"]);
      const choice = JSON.parse(String(init?.body));
      if (choice.previous === null)
        return Response.json({ error: "changed", configured: "mill/b" }, { status: 409 });
      if (choice.model === "mill/silent")
        return Response.json({ error: "cannot talk" }, { status: 422 });
      return Response.json({ model: choice.model });
    });
    expect(await client.chooseStartingModel({ model: "mill/a", previous: null })).toEqual({
      error: "changed",
      configured: "mill/b",
    });
    expect(await client.chooseStartingModel({ model: "mill/silent" })).toEqual({
      error: "cannot talk",
    });
    expect(await client.chooseStartingModel({ model: "mill/a", previous: "mill/b" })).toEqual({
      model: "mill/a",
    });
  });
});
