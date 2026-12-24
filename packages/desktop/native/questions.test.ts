import { expect, test } from "bun:test";
import { type Answered, askQuestions, type Question } from "./questions.ts";
import { sundayQuestions } from "./sample-work.ts";

function ask(questions: readonly Question[] = sundayQuestions) {
  const lines: string[] = [];
  const done: (readonly Answered[])[] = [];
  const asking = askQuestions(
    questions,
    5,
    (line) => lines.push(line),
    (answers) => done.push(answers),
  );
  return { ...asking, lines, done };
}

test("one question stands at a time, and the last answer gives them all back at once", () => {
  const card = ask();
  expect(card.lines).toHaveLength(1);
  const first = card.lines[0]?.split("\t");
  expect(first?.slice(0, 9)).toEqual([
    "question",
    "5",
    "1",
    "Question 1 of 2",
    "Sunday hours",
    "Which hours should Sundays have?",
    "0",
    "1",
    "3",
  ]);
  expect(first?.slice(9, 11)).toEqual(["10 to 4", "The hours the café keeps on a Sunday."]);
  expect(first).toHaveLength(15);
  card.reply(1, [1], undefined);
  expect(card.lines[1]).toStartWith("question\t5\t2\tQuestion 2 of 2\tWho to tell\t");
  card.reply(2, [0, 2], "  the gate too ");
  expect(card.lines[2]).toBe("question\t5\t3");
  expect(card.done).toHaveLength(1);
  expect(card.done[0]?.map(({ words }) => words)).toEqual([
    "The same as Saturday",
    "Members, Everyone who asked, the gate too",
  ]);
  card.reply(2, [0], undefined);
  card.reply(3, [0], undefined);
  expect(card.done).toHaveLength(1);
});

test("an answer that is late, empty, outside the choices or more than was asked changes nothing", () => {
  const card = ask();
  card.reply(2, [0], undefined);
  card.reply(1, [], undefined);
  card.reply(1, [], "   ");
  card.reply(1, [3], undefined);
  card.reply(1, [0, 1], undefined);
  card.reply(1, [0, 0], undefined);
  expect(card.lines).toHaveLength(1);
  const closed = ask([
    { header: "", text: "Which?", several: false, own: false, choices: [{ name: "A" }] },
  ]);
  // A question that takes no words of his own does not take them.
  closed.reply(1, [], "mine");
  expect(closed.lines).toHaveLength(1);
  expect(closed.lines[0]).toBe("question\t5\t1\t\t\tWhich?\t0\t0\t1\tA\t");
  closed.close();
  closed.reply(1, [0], undefined);
  expect(closed.done).toHaveLength(0);
});
