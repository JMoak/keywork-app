import { expect, test } from "bun:test";
import { type Gate, makeGates, type Street } from "./gates.ts";
import { draft } from "./talk.ts";

const update: Gate = {
  title: "Update the engine?",
  lines: ["This Stead needs a newer engine.", "Everything saved is copied first."],
  answers: [
    { id: "update", label: "Update", plain: "allow" },
    { id: "later", label: "Not now", plain: "deny" },
  ],
};
const hatch: Gate = {
  title: "Who should work with you?",
  lines: [],
  figures: [
    { figure: "newfie", hue: "yellow" },
    { figure: "beaver", hue: "mint" },
  ],
  field: { hint: "Its name", value: "Pip" },
  answers: [{ id: "hatch", label: "Hatch", plain: "allow" }],
};
const hex = (words: string) => Buffer.from(words).toString("hex");

function world() {
  const lines: string[] = [];
  const { gates, receive } = makeGates((line) => lines.push(line));
  return { lines, gates, act: (act: string) => receive(act.split(" "), draft) };
}

test("a card goes to the window whole, and its answer comes back once", async () => {
  const { lines, gates, act } = world();
  const reply = gates.ask(update);
  expect(lines).toEqual([
    "gate\t1\tUpdate the engine?\tThis Stead needs a newer engine.\x1fEverything saved is copied first.\t0\t\t\t0\t2\ty\tUpdate\tn\tNot now",
  ]);
  act("1 0 - -");
  act("1 1 - -");
  expect(await reply).toEqual({ answer: "update", text: undefined, figure: undefined });
  expect(lines.slice(1)).toEqual(["gate\t2"]);
});

test("a creature needs both a figure that is there and a name", async () => {
  const { lines, gates, act } = world();
  const reply = gates.ask(hatch);
  for (const short of ["1 0 - -", `1 0 2 ${hex("Moss")}`, `1 0 1 ${hex("  ")}`, "1 0 1 -"])
    act(short);
  expect(lines).toHaveLength(1);
  act(`1 0 1 ${hex(" Moss ")}`);
  expect(await reply).toEqual({ answer: "hatch", text: "Moss", figure: 1 });
});

test("the town plays the creatures while he picks, and the one he chose until it is home", async () => {
  let woken = 0;
  const street: Street = {
    wake: () => {
      woken++;
    },
  };
  const { gates, receive } = makeGates(() => {}, street);
  const act = (words: string) => receive(words.split(" "), draft);
  gates.show(update);
  expect([street.hatching, woken]).toEqual([undefined, 0]);
  void gates.ask(hatch);
  expect(street.hatching?.figures).toEqual(hatch.figures ?? []);
  expect([street.hatching?.went, woken]).toEqual([undefined, 1]);
  // Another card before he has picked takes them away.
  gates.show(update);
  expect(street.hatching).toBeUndefined();
  const reply = gates.ask(hatch);
  act(`4 0 1 ${hex("Moss")}`);
  await reply;
  expect(street.hatching?.went?.place).toBe(1);
  gates.show(update);
  gates.show(undefined);
  expect(street.hatching?.went?.place).toBe(1);
  // The engine would not have the name: they stand there again.
  void gates.ask(hatch);
  expect(street.hatching?.went).toBeUndefined();
});

test("an answer meant for an earlier card reaches nothing", async () => {
  const { lines, gates, act } = world();
  let first = false;
  void gates.ask(update).then(() => {
    first = true;
  });
  const second = gates.ask({ ...update, title: "Again?" });
  act("1 0 - -");
  act("2 1 - -");
  expect((await second).answer).toBe("later");
  expect(first).toBe(false);
  gates.show({ title: "Updating the engine.", lines: [], answers: [] });
  act("4 0 - -");
  expect(lines.at(-1)).toBe("gate\t4\tUpdating the engine.\t\t0\t\t\t0\t0");
  gates.show(undefined);
  gates.show(undefined);
  expect(lines).toHaveLength(5);
});
