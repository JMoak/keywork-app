import { expect, test } from "bun:test";
import type { Gate, GateReply, Gates } from "./gates.ts";
import { type First, firstCast, firstOf, firsts, playFirst } from "./sample-first.ts";
import type { Contact } from "./town.ts";

/** Plays the first minute from one card on, pressing the answers in turn, and says what stood. */
async function played(first: First, presses: readonly GateReply[] = []) {
  const said: string[] = [];
  const came: Contact[] = [];
  const left = [...presses];
  let found = false;
  const tell = (gate: Gate | undefined, asks: boolean) =>
    said.push(gate ? `${asks ? "asks" : "tells"}: ${gate.title}` : "gone");
  const gates: Gates = {
    ask: (gate) => {
      tell(gate, true);
      const next = left.shift();
      return next ? Promise.resolve(next) : new Promise(() => {});
    },
    show: (gate) => void tell(gate, false),
  };
  const scene = {
    wait: async () => {},
    street: () => undefined,
    come: (creature: Contact) => void came.push(creature),
    found: () => {
      found = true;
    },
  };
  void playFirst(first, gates, scene);
  await Bun.sleep(0);
  return { said, came, found };
}

test("the sample's first minute can begin at each of its cards and nowhere else", async () => {
  expect(firsts.map(firstOf)).toEqual([...firsts]);
  expect(["", "toString", undefined].map(firstOf)).toEqual([undefined, undefined, undefined]);
  for (const first of ["engine", "consent", "creature", "program"] as const) {
    const { said } = await played(first);
    expect(said).toHaveLength(1);
    expect(said[0]).toStartWith("asks: ");
  }
  // With a creature and no project there is no card at all.
  expect((await played("project")).said).toEqual([]);
});

test("the cards follow one another as he answers, and a no ends them", async () => {
  const yes = { answer: "yes" };
  const start = await played("consent", [yes, { answer: "hatch", figure: 2, text: "Fern" }]);
  expect(start.said).toHaveLength(2);
  expect(start.came.map(({ name }) => name)).toEqual(["Fern"]);
  expect((await played("consent", [{ answer: "no" }])).said).toHaveLength(1);
  // A name with no letter in it is asked for again.
  const blank = await played("creature", [{ answer: "hatch", figure: 0, text: "  " }]);
  expect([blank.said.length, blank.came.length]).toEqual([2, 0]);
  const program = await played("program", [yes, yes]);
  expect(program.found).toBe(true);
  expect(program.said.at(-1)).toBe("gone");
});

test("two of them answer their own card, to be seen without anyone at the keys", async () => {
  const update = await played("update");
  expect(update.said.map((line) => line.split(":")[0])).toEqual(["asks", "tells", "asks"]);
  expect(update.said).toEqual((await played("engine", [{ answer: "yes" }])).said);
  expect((await played("hatch")).came).toHaveLength(1);
});

test("who is in the town follows the card it begins at", () => {
  expect(firstCast("engine")).toBeUndefined();
  expect(firstCast("creature")).toEqual([]);
  expect(firstCast("project")).toHaveLength(1);
});
