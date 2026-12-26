// A job that its project is slow to take. The engine's home gives a project ten seconds to take
// work and says so when it has not; the reader then asks again by itself with the same request,
// so the job starts once, and he hears of it only if it never does.
import { expect, test } from "bun:test";
import { CreatureProjectRefusal } from "@keywork-app/client";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import { NotStarted, projectStarter, startsAgain, tookTooLong, whyNot } from "./projects.ts";
import { eventually, hex, openedOn } from "./testing.ts";

const pip = { slug: "pip" };
const garden = { project: "garden-id", name: "garden", root: "/work/garden" };

/** What starts work in a home in memory, with a clock the test reads and no real waiting. */
async function starter(home: ReturnType<typeof fakeHome>) {
  const { projects, setup } = await home.snapshot();
  if (!projects || !setup) throw new Error("Nothing starts work");
  const waits: number[] = [];
  let clock = 0;
  const start = projectStarter(
    projects,
    setup,
    async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    () => clock,
  );
  const asked = () =>
    home.home.acts
      .filter(([act]) => act.endsWith("/threads"))
      .map(([, body]) => (body as { requestId?: string }).requestId);
  return { start, waits, asked };
}

test("a project too slow to take a job is asked again with the same request, and the job starts once", async () => {
  const home = fakeHome();
  const { start, waits, asked } = await starter(home);
  home.slow.starts = 2;
  const session = await start(pip, garden, "Close on Mondays", {});
  // Two refusals and then a yes: asked three times, a second apart, with one request.
  expect(waits).toEqual([startsAgain.everyMs, startsAgain.everyMs]);
  expect(asked()).toHaveLength(3);
  expect(new Set(asked()).size).toBe(1);
  expect(asked()[0]).toEqual(expect.any(String));
  // One job in the garden, and it is the one that was answered.
  expect([...home.garden.sessions.keys()]).toEqual([session]);
  // Other words after it are another request.
  await start(pip, garden, "Open on Sundays", {});
  expect(new Set(asked()).size).toBe(2);
  expect(home.garden.sessions.size).toBe(2);
});

test("after forty seconds of being too slow he is told in plain words, and the same words sent again still start one job", async () => {
  const home = fakeHome();
  const { start, waits, asked } = await starter(home);
  home.slow.starts = 1_000;
  const failed = await start(pip, garden, "Close on Mondays", {}).catch((error) => error);
  expect(failed).toBeInstanceOf(NotStarted);
  // Asked again every second until the time for it was over, and not once more.
  expect(waits).toHaveLength(startsAgain.forMs / startsAgain.everyMs - 1);
  expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(startsAgain.forMs);
  expect(asked()).toHaveLength(startsAgain.forMs / startsAgain.everyMs);
  expect(home.garden.sessions.size).toBe(0);
  // What he reads is ours, says what happened and what to do, and names nothing of the engine's.
  const told = whyNot(failed, "otherwise");
  expect(told).toBe(tookTooLong);
  expect(told).toBe(
    "This project took too long to start the job. Your words are still in the box: send them again, and it starts only once.",
  );
  expect(told).not.toMatch(/context|unavailable|temporar|engine|server|50\d/i);
  // He sends the same words again: it is the same request still, so there is one job.
  home.slow.starts = 0;
  const session = await start(pip, garden, "Close on Mondays", {});
  expect(new Set(asked()).size).toBe(1);
  expect([...home.garden.sessions.keys()]).toEqual([session]);
});

test("a refusal the engine means is told at once in its own words, and nothing is asked again", async () => {
  const home = fakeHome();
  const { start, waits, asked } = await starter(home);
  home.garden.trusted = false;
  const failed = await start(pip, garden, "Close on Mondays", {}).catch((error) => error);
  expect(failed).toBeInstanceOf(CreatureProjectRefusal);
  expect((failed as CreatureProjectRefusal).status).toBe(403);
  expect(whyNot(failed, "otherwise")).toBe("This project is not trusted yet.");
  expect([waits, asked().length]).toEqual([[], 1]);
  // Such a request is over: the same words again are a new one.
  home.garden.trusted = true;
  await start(pip, garden, "Close on Mondays", {});
  expect(new Set(asked()).size).toBe(2);
});

test("in the window a job that is slow to start simply starts: nothing is said while it is asked for again", async () => {
  const home = fakeHome();
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  try {
    home.slow.starts = 1;
    const before = window.lines.filter((line) => line.startsWith("notice\t")).length;
    await window.say(`job-new 1 ${hex("Close on Mondays")}`);
    // Not yet: the window shows what it shows for a job that is starting, and hears nothing.
    expect(window.last("job")).toBe("");
    await eventually(() => expect(window.last("job").split("\t")[3]).toBe("Close on Mondays"));
    expect(window.last("job").split("\t")[2]).toBe(jobKey("pip-1-garden-id"));
    expect(window.lines.filter((line) => line.startsWith("notice\t")).length).toBe(before);
    expect(home.garden.sessions.size).toBe(1);
    const threads = home.home.acts.filter(([act]) => act.endsWith("/threads"));
    expect(threads).toHaveLength(2);
    expect(
      new Set(threads.map(([, body]) => (body as { requestId?: string }).requestId)).size,
    ).toBe(1);
  } finally {
    window.dispose();
  }
});
