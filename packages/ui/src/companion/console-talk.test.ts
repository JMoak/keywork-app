import { emptyProjection } from "@keywork-app/client";
import type { BotSummary, CreatureSummary, SessionRow } from "@keywork-app/protocol";
import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import type { FeedActed, FeedItems } from "../feed/index.ts";
import type { SessionStore } from "../shell/session-store.ts";
import { followCompanion } from "./console.ts";
import type { CreaturePress } from "./port.ts";
import { companionLoop } from "./testing.ts";

const now = Date.parse("2026-12-06T09:00:00.000Z");
const from = { x: 1400, y: 820, width: 330, height: 200 };

describe("the console's side of talking from the companion", () => {
  it("sets out the creature's latest work at a press, and asks for the line only when nothing is ready", async () => {
    const ready = console({ ok: true });
    await settled();
    ready.press({ from });
    await settled();
    expect(ready.heard).toEqual(["latest wren from the companion"]);

    const nothing = console(undefined);
    await settled();
    nothing.press({ from });
    await settled();
    expect(nothing.heard).toEqual(["latest wren from the companion", "the line opens"]);
    ready.dispose();
    nothing.dispose();
  });

  it("sends what he said to the creature's own conversation", async () => {
    const talking = console(undefined);
    await settled();
    talking.say("did the tests pass?");
    await settled();
    expect(talking.heard).toEqual(["to conversation-wren: did the tests pass? (steer)"]);
    talking.dispose();
  });
});

function console(opens: FeedActed | undefined) {
  return createRoot((dispose) => {
    const loop = companionLoop();
    const heard: string[] = [];
    let press: (pressed: CreaturePress) => void = () => undefined;
    let say: (text: string) => void = () => undefined;
    const store = {
      state: { summaries: [conversation] },
      surfaces: { state: { bots: [bot] } },
      projection: () => emptyProjection,
      open: async () => undefined,
      prompt: async (session: string, text: string, how: string) => {
        heard.push(`to ${session}: ${text} (${how})`);
        return "started";
      },
    } as unknown as SessionStore;
    const items = {
      store: { items: () => [] },
      acts: {
        pressLatest: async (creature: string, pressed: { on?: unknown }) => {
          heard.push(`latest ${creature} from the ${String(pressed.on)}`);
          return opens;
        },
      },
      view: () => ({ onEnter: () => () => undefined }),
    } as unknown as FeedItems;
    followCompanion({
      host: {
        ...loop.host,
        onCreaturePressed: (listener) => {
          press = listener;
          return () => undefined;
        },
        talkLine: () => void heard.push("the line opens"),
        onSayRequested: (listener) => {
          say = listener;
          return () => undefined;
        },
      },
      store,
      feed: { subscribe: () => () => undefined },
      items: () => items,
      currentSession: () => undefined,
      approveKey: () => "y",
      openSession: () => undefined,
      say: (line) => void heard.push(`said ${line}`),
      creatures: async () => [wren],
      now: () => now,
    });
    return {
      heard,
      press: (pressed: CreaturePress) => press(pressed),
      say: (text: string) => say(text),
      dispose,
    };
  });
}

const wren: CreatureSummary = {
  slug: "wren",
  name: "Wren",
  sigil: "◆",
  created: "2026-11-01T09:00:00.000Z",
  skin: "tessera",
  seed: 0,
  workshop: "host",
  models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
  conversation: "conversation-wren",
  threads: 0,
};

const bot: BotSummary = { name: "wren", sigil: "◆", source: "project", sessions: 1 };

const conversation: SessionRow = {
  id: "conversation-wren",
  title: "with wren",
  createdAt: "2026-12-06T04:00:00.000Z",
  lastActivityAt: "2026-12-06T08:54:00.000Z",
  messageCount: 3,
  bot: "wren",
};

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
