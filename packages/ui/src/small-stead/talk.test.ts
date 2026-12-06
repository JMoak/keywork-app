import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { feedItem, inState } from "../feed/testing.ts";
import { createTalkLine, sayTo, standingOf, stillAwaited } from "./talk.ts";

function line(holding: boolean) {
  const heard: string[] = [];
  let holds = holding;
  const talk = createRoot(() =>
    createTalkLine({
      holdsKeyboard: () => holds,
      keyboard: (hold) => {
        holds = hold;
        heard.push(hold ? "takes the keyboard" : "gives the keyboard back");
      },
      send: (creature, text) => heard.push(`to ${creature}: ${text}`),
    }),
  );
  return { talk, heard };
}

describe("the line that opens at a creature", () => {
  it("takes the keyboard from his other work for its length and gives it back on Escape", () => {
    const { talk, heard } = line(false);
    talk.open("wren");
    expect(talk.at()).toBe("wren");
    talk.typed("did the te");
    talk.close();
    expect(talk.at()).toBeUndefined();
    expect(heard).toEqual(["takes the keyboard", "gives the keyboard back"]);
    expect(talk.draftFor("wren")).toBe("did the te");
  });

  it("leaves the keyboard with the window when the window already had it", () => {
    const { talk, heard } = line(true);
    talk.open("wren");
    talk.typed("  did the tests pass?  ");
    talk.send();
    expect(heard).toEqual(["to wren: did the tests pass?"]);
    expect(talk.draftFor("wren")).toBe("");
  });

  it("sends nothing for an empty line, and moves to another creature without taking the keyboard twice", () => {
    const { talk, heard } = line(false);
    talk.open("wren");
    talk.open("pip");
    talk.send();
    expect(talk.at()).toBeUndefined();
    expect(heard).toEqual(["takes the keyboard", "gives the keyboard back"]);
  });

  it("closes without asking for the keyboard again when he has gone to another window", () => {
    const { talk, heard } = line(false);
    talk.open("wren");
    talk.typed("half a thou");
    talk.lostTheKeyboard();
    expect(talk.at()).toBeUndefined();
    expect(heard).toEqual(["takes the keyboard"]);
    expect(talk.draftFor("wren")).toBe("half a thou");
  });
});

describe("what he types", () => {
  it("goes to the creature's own conversation, taken now", async () => {
    const sent: unknown[] = [];
    const said = await sayTo(
      {
        conversationOf: async (creature) => `conversation-${creature}`,
        prompt: async (session, text, how) => {
          sent.push([session, text, how]);
          return "started";
        },
      },
      "wren",
      " did the tests pass? ",
    );
    expect(said).toEqual({ ok: true });
    expect(sent).toEqual([["conversation-wren", "did the tests pass?", "steer"]]);
  });

  it("says why in plain words when it could not be sent", async () => {
    const refusing = {
      conversationOf: async () => "conversation-wren",
      prompt: async () => {
        throw new Error("No model is connected.");
      },
    };
    expect(await sayTo(refusing, "wren", "hello")).toEqual({
      ok: false,
      said: "Not sent. No model is connected.",
    });
    const homeless = {
      conversationOf: async () => undefined,
      prompt: async () => "started" as const,
    };
    expect((await sayTo(homeless, "wren", "hello")).ok).toBe(false);
  });
});

describe("a creature he spoke to", () => {
  it("is awaited until the work that answers him has settled, whatever the engine's clock reads", () => {
    const before = feedItem("old", 9, { state: "delivered" });
    const spoken = { was: standingOf(before), at: 0 };
    const turn = feedItem("turn", 2);
    expect(stillAwaited({ was: standingOf(undefined), at: 0 }, undefined)).toBe(true);
    expect(stillAwaited(spoken, before)).toBe(true);
    expect(stillAwaited(spoken, turn)).toBe(true);
    expect(stillAwaited(spoken, inState(turn, "replied", 3))).toBe(false);
  });
});
