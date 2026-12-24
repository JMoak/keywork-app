import { expect, test } from "bun:test";
import { ageWords, found, type Job, jobKey, jobsFrame, listsFrame, signsFrame } from "./jobs.ts";
import { rowsOf } from "./testing.ts";

const minute = 60_000;
const hour = 60 * minute;
// Noon, so an age of a few hours is still today's.
const now = new Date(2026, 11, 22, 12).getTime();

function job(id: string, more: Partial<Job> = {}): Job {
  return {
    id,
    title: `Job ${id}`,
    project: "garden",
    creature: "pip-key",
    name: "Pip of the Reeds",
    short: "Pip",
    state: "delivered",
    at: now - hour,
    ...more,
  };
}

test("the rail reads what needs him first, then each project by its newest activity", () => {
  const jobs = [
    job("old", { project: "notes", at: now - 30 * hour }),
    job("mid", { at: now - 2 * hour }),
    job("ask", { project: "notes", state: "needs-you", at: now - 5 * hour }),
    job("new", { project: "booking", state: "working", at: now - minute }),
    job("fresh", { at: now - 90 * minute }),
  ];
  const { rows, total, empty } = rowsOf(jobsFrame(4, jobs, { now }));
  expect([total, empty]).toEqual(["5", ""]);
  expect(rows.map((row) => [row.title, row.group, row.needs])).toEqual([
    ["Job ask", "Needs you", "1"],
    ["Job new", "booking", "0"],
    ["Job fresh", "garden", "0"],
    ["Job mid", "garden", "0"],
    ["Job old", "notes", "0"],
  ]);
  // Under Needs you a row says its project too, since the heading above it no longer does.
  expect(rows.map((row) => row.age)).toEqual(["notes · 5 h", "1 min", "1 h", "2 h", "yesterday"]);
  expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.key))).toBe(true);
});

test("the open job keeps the heading it had when he opened it", () => {
  const jobs = [job("a", { state: "needs-you" }), job("b", { state: "working" })];
  const headings = (open?: { id: string; asked: boolean }) =>
    Object.fromEntries(
      rowsOf(jobsFrame(1, jobs, { now, open })).rows.map((r) => [r.title, r.group]),
    );
  expect(headings()).toEqual({ "Job a": "Needs you", "Job b": "garden" });
  expect(headings({ id: "a", asked: false })).toEqual({ "Job a": "garden", "Job b": "garden" });
  // Answered while he reads it, it stays where he pressed it.
  expect(headings({ id: "b", asked: true })).toEqual({
    "Job a": "Needs you",
    "Job b": "Needs you",
  });
});

test("every row carries its own age, and one with no time on record says none", () => {
  const ages = [30_000, 5 * minute, 3 * hour, 26 * hour, 4 * 24 * hour, 40 * 24 * hour];
  const jobs = [
    ...ages.map((age, i) => job(`${i}`, { at: now - age, project: `p${i}` })),
    job("ahead", { at: now + 3 * hour, project: "ahead" }),
    job("never", { at: 0, project: "never" }),
    job("broken", { at: Number.NaN, project: "broken" }),
  ];
  const { rows } = rowsOf(jobsFrame(1, jobs, { now }));
  const said = Object.fromEntries(rows.map((row) => [row.title, [row.age, row.where]]));
  expect(said).toEqual({
    // A time ahead of this clock reads as now, never as an age below nothing.
    "Job ahead": ["now", "ahead · now"],
    "Job 0": ["now", "p0 · now"],
    "Job 1": ["5 min", "p1 · 5 min"],
    "Job 2": ["3 h", "p2 · 3 h"],
    "Job 3": ["yesterday", "p3 · yesterday"],
    "Job 4": ["Friday", "p4 · Friday"],
    "Job 5": ["12 Nov", "p5 · 12 Nov"],
    "Job never": ["", "never"],
    "Job broken": ["", "broken"],
  });
  expect(ageWords(new Date(2025, 2, 3).getTime(), now)).toBe("3 Mar 2025");
  // Just after midnight the evening's work is still counted in hours.
  const late = new Date(2026, 11, 22, 0, 30).getTime();
  expect(ageWords(late - 2 * hour, late)).toBe("2 h");
});

test("home has three lists, and a job stands in one of them or none", () => {
  const jobs = [
    job("ask", { state: "needs-you", at: now - 2 * hour }),
    job("ask-2", { state: "needs-you", at: now - hour }),
    job("at-it", { state: "working" }),
    job("today", { state: "replied", at: now - 3 * hour }),
    job("long-ago", { state: "delivered", at: now - 50 * hour }),
    job("idle", { state: "idle" }),
    job("gave-up", { state: "stopped", at: now - 5 * hour }),
    job("looked-at", { state: "stopped", at: now - 5 * hour }),
    job("gave-up-once", { state: "stopped", at: now - 50 * hour }),
  ];
  const seen = new Map([["looked-at", now - hour]]);
  const { rows } = rowsOf(jobsFrame(1, jobs, { now, seen }));
  expect(Object.fromEntries(rows.map((row) => [row.title, `${row.list}.${row.place}`]))).toEqual({
    "Job ask": "1.1",
    "Job ask-2": "1.0",
    "Job at-it": "2.0",
    "Job today": "3.0",
    "Job long-ago": "0.0",
    "Job idle": "0.0",
    // It stopped before it was done, which he has to know; once he has looked, it is no longer said.
    "Job gave-up": "1.2",
    "Job looked-at": "0.0",
    "Job gave-up-once": "0.0",
  });
  expect(listsFrame().split("\t")).toEqual([
    "lists",
    "Needs you",
    "Nothing needs you.",
    "Working",
    "Nobody is at work.",
    "Delivered today",
    "Nothing delivered yet today.",
  ]);
});

test("find reads titles, creatures and projects, and a whole project name means that project", () => {
  const jobs = [
    job("1", { title: "Fix the menu", project: "garden-site" }),
    job("2", { title: "Write about the garden", project: "notes", name: "Osk Tidewright" }),
    job("3", { title: "Count the notes", project: "booking" }),
  ];
  const ids = (typed: string) => found(jobs, typed).map(({ id }) => id);
  expect(ids("")).toEqual(["1", "2", "3"]);
  expect(ids("garden")).toEqual(["1", "2"]);
  expect(ids("tide")).toEqual(["2"]);
  expect(ids("PIP menu")).toEqual(["1"]);
  expect(ids(" Notes ")).toEqual(["2"]);
  expect(ids("note")).toEqual(["2", "3"]);
  const none = rowsOf(jobsFrame(1, jobs, { now, find: "zebra" }));
  expect([none.total, none.empty, none.rows.length]).toEqual(["3", "No job matches.", 0]);
  expect(rowsOf(jobsFrame(1, [], { now, find: "zebra" })).empty).toBe("No jobs yet.");
});

test("an arbitrary title cannot inject another frame or disclose engine identifiers", () => {
  const line = jobsFrame(
    1,
    [job("private-id", { title: "one\tstatus\nbad\r\x1fthing", project: "a\tb", short: "P\n" })],
    { now },
  );
  expect(line).not.toContain("\n");
  expect(line).not.toContain("private-id");
  const { rows } = rowsOf(line);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    key: jobKey("private-id"),
    project: "a b",
    title: "one status bad  thing",
    creature: "pip-key",
    short: "P ",
    where: "a b · 1 h",
  });
});

test("a sign spans neighbouring lots of one project and counts that project's jobs", () => {
  const keys = ["a", "b", "c", "d", "e"];
  const jobs = [
    job("1", { creature: "a", project: "garden", at: now - 1 }),
    job("2", { creature: "a", project: "notes", at: now - 9 }),
    job("3", { creature: "b", project: "garden" }),
    job("4", { creature: "c", project: "booking" }),
    job("5", { creature: "e", project: "garden" }),
  ];
  const signs = (view = {}, street = [0, 1, 2, 3, 4]) => {
    const [kind, revision, count, ...fields] = signsFrame(7, street, keys, jobs, view).split("\t");
    expect([kind, revision, fields.length]).toEqual(["signs", "7", Number(count) * 4]);
    return Array.from({ length: Number(count) }, (_, i) => fields.slice(i * 4, i * 4 + 4));
  };
  // `d` has no job, so nothing stands under it, and `e` beyond it has a sign of its own.
  expect(signs({ project: "notes" })).toEqual([
    ["garden", "3", "0", "0,1"],
    ["booking", "1", "0", "2"],
    ["garden", "3", "0", "4"],
  ]);
  // The open job says which project its creature is at, and that project is the lit one.
  expect(signs({ open: "2" })).toEqual([
    ["notes", "1", "1", "0"],
    ["garden", "3", "0", "1"],
    ["booking", "1", "0", "2"],
    ["garden", "3", "0", "4"],
  ]);
  // Turned round, the street is read from its other end.
  expect(signs({ project: "booking" }, [4, 3, 2, 1, 0]).map((sign) => sign[3])).toEqual([
    "4",
    "2",
    "1,0",
  ]);
});
