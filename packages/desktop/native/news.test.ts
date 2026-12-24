import { expect, test } from "bun:test";
import { type Job, jobKey } from "./jobs.ts";
import { makeNews } from "./news.ts";

const pip = "a".repeat(64);
const job = (id: string, state: Job["state"], more: Partial<Job> & { asks?: number } = {}) => ({
  ...{ id, title: `Do ${id}`, project: "tea-shop", creature: pip, name: "Pip", short: "Pip" },
  ...{ state, at: 0 },
  ...more,
});
const said = (id: string, asks: boolean, words: string) =>
  ["news", jobKey(id), pip, asks ? 1 : 0, words, `Do ${id}`, "tea-shop"].join("\t");

test("what stands when the window opens is no news, and what changes after it is told once", () => {
  const news = makeNews();
  expect(news([job("a", "needs-you"), job("b", "working"), job("c", "delivered")])).toEqual([]);
  const now = [job("a", "needs-you"), job("b", "delivered"), job("c", "delivered")];
  expect(news(now)).toEqual([said("b", false, "Pip is done")]);
  expect(news(now)).toEqual([]);
});

test("a request is told when it comes, and so is the next one beside it", () => {
  const news = makeNews();
  news([job("a", "working")]);
  expect(news([job("a", "needs-you", { asks: 1 })])).toEqual([said("a", true, "Pip needs you")]);
  expect(news([job("a", "needs-you", { asks: 1 })])).toEqual([]);
  expect(news([job("a", "needs-you", { asks: 2 })])).toEqual([said("a", true, "Pip needs you")]);
  expect(news([job("a", "needs-you", { asks: 1 })])).toEqual([]);
  expect(news([job("a", "working")])).toEqual([]);
  expect(news([job("a", "replied")])).toEqual([said("a", false, "Pip replied")]);
});

test("the end of a job is told once, also when the list rests on nothing in between", () => {
  const news = makeNews();
  news([job("a", "working")]);
  expect(news([job("a", "idle")])).toEqual([]);
  expect(news([job("a", "stopped")])).toEqual([said("a", false, "Pip stopped")]);
  expect(news([job("a", "idle")])).toEqual([]);
  expect(news([job("a", "stopped")])).toEqual([]);
});

test("a list that comes short while the engine is found again brings no old news", () => {
  const news = makeNews();
  const all = [job("a", "needs-you", { asks: 1 }), job("b", "replied")];
  news(all);
  expect(news([])).toEqual([]);
  expect(news(all)).toEqual([]);
});

test("a job nobody has spoken in, and one that ended before it was seen at work, are no news", () => {
  const news = makeNews();
  news([]);
  expect(news([job("a", "replied"), job("b", "needs-you", { unspoken: true })])).toEqual([]);
});

test("its words cannot forge a line", () => {
  const news = makeNews();
  news([job("a", "working")]);
  const [line = ""] = news([job("a", "replied", { title: "x\tstatus\ny", project: "" })]);
  expect(line.split("\t")).toHaveLength(7);
  expect(line).not.toContain("\n");
});
