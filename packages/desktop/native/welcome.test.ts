import { expect, test } from "bun:test";
import type { OutsideAgentReport } from "@keywork-app/protocol";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { hatchlings } from "./first.ts";
import { hex, lastOf, openedOn, rowsOf, until } from "./testing.ts";
import { findProgram } from "./welcome.ts";

/** The card that stands in the window: its serial, its title, its lines and its answers. */
function cardOf(line: string) {
  const [, serial = "", title = "", lines = "", field, , value = "", count, ...rest] =
    line.split("\t");
  const answers = rest.slice(2 * Number(count ?? 0) + 1).filter((_, at) => at % 2 === 1);
  return { serial, title, lines: lines.split("\x1f"), value, field, answers };
}

const updateCard = {
  title: "Update the engine on desk?",
  lines: ["Nothing is being worked on right now."],
  answers: [{ id: "yes", label: "Update", plain: "allow" as const }],
};

const lacking = (
  standing: OutsideAgentReport["standing"],
  detail?: string,
): OutsideAgentReport => ({
  ...{ id: "codex", label: "Codex", program: "codex", standing, models: [] },
  ...(detail && { detail }),
});

test("with nobody to work with, one press hatches the creature he picked, and the work can begin", async () => {
  const home = fakeHome();
  home.creatures.length = 0;
  home.home.sessions.clear();
  const window = await openedOn(home);
  try {
    const card = cardOf(window.last("gate"));
    expect(card.title).toBe("Who should work with you?");
    expect(card.value).not.toBe("");
    // Its place among the four is its figure and its coat.
    await window.say(`gate ${card.serial} 0 2 ${hex("Fern")}`);
    expect(window.last("gate").split("\t")).toHaveLength(2);
    const third = hatchlings[2];
    expect(home.home.acts).toEqual([
      ["POST /creatures", { name: "Fern", skin: third?.skin }],
      ["PATCH /creatures/fern", { body: { seed: third?.seed } }],
    ]);
    expect(window.last("town")).toContain("\tFern\t");
    expect(window.picks()[1]).toBe("creature|Fern|");
    await window.say(`job-new 1 ${hex("Hello")}`);
    expect(window.last("job").split("\t").slice(3, 5)).toEqual([
      "Conversation with Fern",
      "At home",
    ]);
  } finally {
    window.dispose();
  }
});

test("Home catches a creation before the events connect and a rename during a gap", async () => {
  const home = fakeHome();
  home.creatures.length = 0;
  home.home.sessions.clear();
  const { live } = await home.snapshot();
  if (!live) throw new Error("This home needs an event stream");
  const connect = Promise.withResolvers<void>();
  let gap: (() => void) | undefined;
  const window = await openedOn(home, {
    live: {
      ...live,
      async *events(options) {
        await connect.promise;
        gap = () => options?.onNotice?.({ kind: "gap", from: 2, to: 4 });
        yield* live.events(options);
      },
    },
  });
  try {
    const { serial } = cardOf(window.last("gate"));
    await window.say(`gate ${serial} 0 0 ${hex("Fern")}`);
    expect(home.creatures.map(({ name }) => name)).toEqual(["Fern"]);
    connect.resolve();
    await window.settle();
    expect(window.picks()).toContain("creature|Fern|");

    const [first] = home.creatures;
    if (!first || !gap) throw new Error("The first creature or the event stream is missing");
    first.name = "Ivy";
    gap();
    await window.settle();
    expect(window.picks()).toContain("creature|Ivy|");
    await window.say(`job-new 1 ${hex("Hello")}`);
    expect(window.last("job")).toContain("\tConversation with Ivy\t");
  } finally {
    connect.resolve();
    window.dispose();
  }
});

test("a name the engine refuses is asked for again with its own sentence", async () => {
  const home = fakeHome();
  home.creatures.length = 0;
  const window = await openedOn(home);
  const refused = (_: unknown, { name }: { name?: unknown }) =>
    name === "???"
      ? Response.json({ error: "A name needs a letter." }, { status: 422 })
      : Response.json(home.creatures[0]);
  home.home.routes.unshift(["POST", /^\/creatures$/, refused]);
  try {
    const first = cardOf(window.last("gate"));
    await window.say(`gate ${first.serial} 0 0 ${hex("???")}`);
    const again = cardOf(window.last("gate"));
    expect(again.lines).toEqual(["A name needs a letter."]);
    expect(again.serial).not.toBe(first.serial);
  } finally {
    window.dispose();
  }
});

test("a card that comes before the home is open stands over an empty street, and those who live there come after", async () => {
  const home = fakeHome();
  const lines: string[] = [];
  const channel = session(
    undefined,
    (line) => lines.push(line),
    async (_, gates) => {
      await gates.ask(updateCard);
      return home.snapshot();
    },
  );
  const kinds = () => lines.map((line) => line.split("\t")[0]);
  try {
    channel.receive("refresh");
    await Bun.sleep(8);
    expect(kinds()).toEqual(["jobs", "town", "gate"]);
    expect(lines.slice(0, 2)).toEqual(["jobs\t1\t0\tNo jobs yet.\t0", "town\t1\t0"]);
    channel.receive("blocks 1 1 0 1 - 640 480 0 0 0 0 0 0 450 640 480 0 0 0 0 0 0");
    expect(
      (await until(lines, (line) => line.startsWith("blocks\t1\t1\t"))).length,
    ).toBeGreaterThan(40);
    // Read again while it stands, the street is there under the new revision.
    channel.receive("refresh");
    await Bun.sleep(8);
    expect(lastOf(lines, "town")).toBe("town\t2\t0");
    channel.receive(`gate ${lastOf(lines, "gate").split("\t")[1]} 0 - -`);
    await Bun.sleep(8);
    expect(lastOf(lines, "town")).toStartWith("town\t3\t2\t");
    expect(rowsOf(lastOf(lines, "jobs")).revision).toBe("3");
  } finally {
    channel.dispose();
  }
});

test("without a program or a model the card names each program's own detail, and leaves when one answers", async () => {
  const home = fakeHome();
  const ready = [...home.models.agents];
  home.models.agents.splice(
    0,
    2,
    lacking("signed-out", "Sign in with the program itself: run `codex login` in a terminal"),
    { ...lacking("missing"), id: "claude", label: "Claude" },
  );
  const window = await openedOn(home);
  try {
    const card = cardOf(window.last("gate"));
    expect(card).toMatchObject({
      title: "Stead works through Claude Code or Codex.",
      lines: [
        "Codex · Sign in with the program itself: run `codex login` in a terminal",
        "Claude · Not installed on this computer",
      ],
      answers: ["Look again"],
    });
    // Signed in meanwhile: the engine tells of it, and nothing has to be pressed.
    home.models.agents.splice(0, 2, ...ready);
    home.modelsChanged();
    await window.settle();
    expect(window.last("gate").split("\t")).toHaveLength(2);
    expect(window.picks()[2]).toBe("agent|Claude|Opus 5.6");
  } finally {
    window.dispose();
  }
});

test("Look again asks once more, waits for the engine's answer and says when nothing changed", async () => {
  const signedOut = { generatedAt: "", nodes: [], agents: [lacking("signed-out", "Sign in")] };
  const asked: string[] = [];
  const cards: ((reply: { answer: string }) => void)[] = [];
  const reports = [{ generatedAt: "", nodes: [] }, signedOut, signedOut, signedOut, undefined];
  let looks = 0;
  const done = findProgram(
    {
      ask: ({ title }) => {
        asked.push(title);
        return new Promise((settle) => cards.push(settle));
      },
      show: (gate) => void asked.push(gate?.title ?? "gone"),
    },
    async () => reports[Math.min(looks++, reports.length - 1)],
    new Promise(() => {}),
    async () => {},
  );
  await until(asked, (title) => title.startsWith("Stead works"));
  cards[0]?.({ answer: "again" });
  await until(asked, () => cards.length === 2);
  cards[1]?.({ answer: "again" });
  await done;
  expect(asked).toEqual([
    ...["Stead works through Claude Code or Codex.", "Looking again."],
    ...["Stead works through Claude Code or Codex.", "Looking again.", "gone"],
  ]);
});
