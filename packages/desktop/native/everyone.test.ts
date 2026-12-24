import { expect, test } from "bun:test";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { hex, openedOn } from "./testing.ts";

/** Moss prints the menu in the kitchen while Pip has nothing to do. */
async function opened() {
  const home = fakeHome();
  home.garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  home.kitchen.seat({
    ...{ id: "menu", title: "Print the menu", creature: "moss" },
    ...{ model: "codex/gpt-5.5", working: true },
  });
  const window = await openedOn(home);
  const keyOf = (title: string) =>
    window.rows().find((row) => row.title === title)?.creature ?? "nobody";
  return { home, window, moss: keyOf("Print the menu"), pip: keyOf("Show the times") };
}

test("a creature at work in a project he has not opened is heard at each of its steps", async () => {
  const { home, window, moss, pip } = await opened();
  try {
    // The list alone says that it works; only its own server says at what.
    expect([...window.doings().turns.keys()]).toEqual([moss]);
    expect([home.kitchen.heardBy(), home.garden.heardBy()]).toEqual([1, 0]);
    const read = home.kitchen.steps("menu", "read", { path: "menu.md" });
    await window.settle();
    expect(window.doings().tools.get(moss)).toMatchObject({ name: "read", subject: "menu.md" });
    expect(window.last("wake")).not.toBe("");
    read("No such file", true);
    await window.settle();
    expect(window.doings().tools.size).toBe(0);
    expect(window.doings().stumbles.has(moss)).toBe(true);
    home.kitchen.replies("menu", "It is printed.");
    await window.settle();
    expect(window.doings().replies.has(moss)).toBe(true);
    expect(window.doings().turns.size).toBe(0);
    // Codex answered on his plan, so one of its things goes from the market to Moss.
    expect(window.doings().market?.uses).toMatchObject([{ plan: "codex", creature: moss }]);
    // Nothing is at work in the kitchen any more, so nobody listens there.
    expect(home.kitchen.heardBy()).toBe(0);
    home.garden.begins("times", "Run the tests");
    await window.settle();
    expect([...window.doings().turns.keys()]).toEqual([pip]);
    expect(home.garden.heardBy()).toBe(1);
  } finally {
    window.dispose();
  }
});

test("a stream that broke goes on where it was, and tells nothing twice", async () => {
  const { home, window, moss } = await opened();
  try {
    home.kitchen.steps("menu", "read", { path: "menu.md" })("ok");
    await window.settle();
    home.kitchen.drops();
    home.kitchen.steps("menu", "edit", { path: "menu.md" });
    expect(window.doings().tools.size).toBe(0);
    for (let wait = 0; wait < 100 && !window.doings().tools.size; wait++) await Bun.sleep(30);
    expect(window.doings().tools.get(moss)).toMatchObject({ name: "edit" });
    expect(home.kitchen.heardBy()).toBe(1);
  } finally {
    window.dispose();
  }
});

test("work at home is heard through the home's own stream, and the open job counts its reply once", async () => {
  const { home, window, pip } = await opened();
  try {
    home.home.begins("pip-home", "What is on today?");
    const search = home.home.steps("pip-home", "web_search", { query: "today" });
    await window.settle();
    expect(window.doings().tools.get(pip)).toMatchObject({ name: "web_search" });
    search("Nothing");
    home.home.replies("pip-home", "Nothing much.", { billed: "metered" });
    await window.settle();
    // A reply he pays for by use takes nothing from a plan.
    expect(window.doings().market?.uses).toEqual([]);
    await window.say(`job-open 1 ${jobKey("times")}`);
    await window.say(`talk-send 1 1 ${hex("And on Sundays?")}`);
    home.garden.replies("times", "Ten to four.");
    await window.settle();
    expect(window.doings().market?.uses).toMatchObject([{ plan: "claude", creature: pip }]);
  } finally {
    window.dispose();
  }
});

test("the title bar shows each plan as last read, a model's own limit only while it is in use, and never asks", async () => {
  const { home, window } = await opened();
  const plans = () => window.last("plans").split("\t");
  const [codex, claude] = home.models.agents;
  if (!codex || !claude?.plan) throw new Error("Two programs are signed in");
  const [weekly] = claude.plan.windows;
  if (!weekly) throw new Error("A plan has a window");
  try {
    expect(plans().slice(1, 5)).toEqual(["2", "Codex", "20", "0"]);
    const { plan: _, ...unread } = codex;
    const opus = { ...weekly, id: "weekly-opus", label: "Weekly, Opus", model: "Opus" };
    const windows = [weekly, { ...opus, usedPercent: 91 }];
    home.models.agents.splice(0, 2, unread, { ...claude, plan: { ...claude.plan, windows } });
    home.modelsChanged();
    await window.settle();
    // No reading, no gauge. Nobody uses Opus just now but the next job at home would.
    expect(plans().slice(1, 5)).toEqual(["1", "Claude", "91", "1"]);
    await window.take("agent", 1);
    expect(plans().slice(1, 5)).toEqual(["1", "Claude", "40", "0"]);
    home.garden.begins("times", "Run the tests");
    await window.settle();
    expect(plans().slice(1, 5)).toEqual(["1", "Claude", "91", "1"]);
    expect(home.home.acts.filter(([act]) => !act.includes("/sessions/"))).toEqual([]);
  } finally {
    window.dispose();
  }
});
