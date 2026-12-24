import { describe, expect, test } from "bun:test";
import type { PlanWindow } from "@keywork-app/protocol";
import {
  emptyMarket,
  jarsFor,
  type MarketMemory,
  marketAfter,
  marketAfterUse,
  marketNow,
  type PlanReport,
  plansShown,
  tightestLimit,
} from "./market.ts";

const now = Date.parse("2026-12-22T08:00:00Z");
const hour = 3_600_000;
const later = (ms: number): string => new Date(now + ms).toISOString();

const week = (usedPercent: number, more: Partial<PlanWindow> = {}): PlanWindow => ({
  id: "week",
  label: "Week",
  usedPercent,
  resetsAt: later(48 * hour),
  ...more,
});

const report = (windows: readonly PlanWindow[], more: Partial<PlanReport> = {}): PlanReport => ({
  id: "codex",
  label: "ChatGPT",
  standing: "ready",
  plan: { windows, readAt: later(0) },
  ...more,
});

const unread = (id: string, label: string, standing: PlanReport["standing"]): PlanReport => ({
  id,
  label,
  standing,
});

const read = (memory: MarketMemory, reports: readonly PlanReport[], at = now): MarketMemory =>
  marketAfter(memory, reports, [], at);

const drawn = (memory: MarketMemory, at = now) => marketNow(memory, at, { when: () => "Thursday" });

describe("how much is on a shelf", () => {
  test("something is left until nothing is", () => {
    expect([0, 0.4, 4, 15, 44, 45, 94, 95, 100].map(jarsFor)).toEqual([
      0, 1, 1, 2, 4, 5, 9, 10, 10,
    ]);
  });
});

describe("the limit that ends first", () => {
  const fable = week(76, { id: "week-fable", model: "Fable" });

  test("counts a model's own limit only while that model is in use", () => {
    expect(tightestLimit([week(61), fable], [], now)?.id).toBe("week");
    expect(tightestLimit([week(61), fable], ["Fable"], now)?.id).toBe("week-fable");
  });

  test("passes over one whose window has ended, unless there is nothing else", () => {
    const ended = week(99, { id: "short", resetsAt: later(-1) });
    expect(tightestLimit([ended, week(20)], [], now)?.id).toBe("week");
    expect(tightestLimit([ended], [], now)?.id).toBe("short");
    expect(tightestLimit([], [], now)).toBeUndefined();
  });
});

describe("the stalls", () => {
  test("there is no market without a plan that was signed in to", () => {
    expect(drawn(emptyMarket)).toBeUndefined();
    const absent = [
      unread("codex", "ChatGPT", "missing"),
      unread("claude", "ChatGPT", "signed-out"),
    ];
    expect(drawn(read(emptyMarket, absent))).toBeUndefined();
  });

  test("say what is left, of which limit, and when it starts again", () => {
    expect(drawn(read(emptyMarket, [report([week(85)])]))?.stalls).toEqual([
      {
        name: "ChatGPT",
        jars: 2,
        standing: "open",
        line: "ChatGPT · 15% left · week · starts again Thursday",
      },
    ]);
  });

  test("are shuttered when the plan is used up, and closed without a reading or a sign-in", () => {
    const stalls = drawn(
      read(emptyMarket, [
        report([week(100)]),
        unread("a", "Fresh", "ready"),
        report([week(30)], { id: "b", label: "Claude", standing: "signed-out" }),
      ]),
    )?.stalls;
    expect(stalls?.map(({ standing, line }) => [standing, line])).toEqual([
      ["out", "ChatGPT · used up · starts again Thursday"],
      ["closed", "Fresh · no reading yet"],
      ["closed", "Claude · signed out"],
    ]);
  });

  test("own up to an old reading, and never restock on the clock alone", () => {
    const memory = read(emptyMarket, [report([week(100, { resetsAt: later(2 * hour) })])]);
    const after = drawn(memory, now + 3 * hour);
    expect(after?.stalls[0]).toMatchObject({
      jars: 0,
      standing: "out",
      line: "ChatGPT · used up · started again since, not read yet · read 3 hours ago",
    });
    expect(after?.supply).toBeUndefined();
  });
});

describe("a plan starting again", () => {
  const used = read(emptyMarket, [report([week(85)])]);
  const fresh = [report([week(2, { resetsAt: later(168 * hour) })])];

  test("sends the airship with what was missing", () => {
    expect(drawn(read(used, fresh))).toMatchObject({
      stalls: [{ jars: 10 }],
      supply: { stall: 0, from: 2, sent: now },
    });
  });

  test("is not read into a first reading, a small slide or another limit taking over", () => {
    expect(drawn(read(emptyMarket, fresh))?.supply).toBeUndefined();
    expect(drawn(read(used, [report([week(82)])]))?.supply).toBeUndefined();
    const other = [report([week(20, { id: "short", label: "5 hours" })])];
    expect(drawn(read(used, other))?.supply).toBeUndefined();
  });

  test("is over once, and the next reading does not send it again", () => {
    const supplied = read(used, fresh);
    const again = read(supplied, fresh, now + 60_000);
    expect(drawn(again, now + 60_000)?.supply).toBeUndefined();
    expect(drawn(again, now + 5_000)?.supply?.sent).toBe(now);
  });

  test("shows at once, with nothing moving, to a keeper who asked for less motion", () => {
    const memory = marketAfterUse(read(used, fresh), { plan: "codex", creature: "r0", at: now });
    const still = marketNow(memory, now, { still: true });
    expect(still?.stalls[0]?.jars).toBe(10);
    expect(still?.supply).toBeUndefined();
    expect(still?.sales).toBeUndefined();
  });
});

describe("a reply a plan paid for", () => {
  const memory = read(emptyMarket, [report([week(40)])]);

  test("sends one light from that plan's stall, and is forgotten once it has landed", () => {
    const sold = marketAfterUse(memory, { plan: "codex", creature: "r1", at: now });
    expect(drawn(sold)?.sales).toEqual([{ stall: 0, to: "r1", sent: now }]);
    expect(drawn(sold, now + hour)?.sales).toEqual([]);
    const next = marketAfterUse(sold, { plan: "codex", creature: "r2", at: now + hour });
    expect(next.uses).toHaveLength(1);
  });

  test("sends nothing for a plan with no stall", () => {
    const sold = marketAfterUse(memory, { plan: "local", creature: "r1", at: now });
    expect(drawn(sold)?.sales).toEqual([]);
  });
});

describe("the same readings in the title bar", () => {
  test("the gauge shows the limit that ends first, and the card behind it every one", () => {
    const short: PlanWindow = { id: "short", label: "5 hours", usedPercent: 12 };
    const [plan] = plansShown([report([short, week(85)])], [], now);
    expect(plan).toMatchObject({ name: "ChatGPT", percent: 85, read: "" });
    expect(plan?.resets).toMatch(/^Starts again /);
    expect(plan?.limits).toEqual([
      { label: "5 hours", percent: 12, resets: "" },
      { label: "Week", percent: 85, resets: plan?.resets ?? "" },
    ]);
  });

  test("two limits of one label are told apart by the model the second is for", () => {
    const own = week(76, { id: "week-fable", label: "Weekly", model: "Fable" });
    const both = report([week(72, { label: "Weekly" }), own]);
    const labels = plansShown([both], [], now)[0]?.limits?.map(({ label }) => label);
    expect(labels).toEqual(["Weekly", "Weekly, Fable"]);
    const line = (modelsInUse: string[]) =>
      drawn(marketAfter(emptyMarket, [both], modelsInUse, now))?.stalls[0]?.line;
    expect(line([])).toBe("ChatGPT · 28% left · weekly · starts again Thursday");
    expect(line(["Fable"])).toBe("ChatGPT · 24% left · weekly, Fable · starts again Thursday");
    const said = report([week(76, { label: "Fable, weekly", model: "Fable" })]);
    expect(plansShown([said], ["Fable"], now)[0]?.limits?.[0]?.label).toBe("Fable, weekly");
  });

  test("an old reading says its age, and a program that said nothing has no gauge", () => {
    const old = report([week(40)], { plan: { windows: [week(40)], readAt: later(-2 * hour) } });
    expect(plansShown([old], [], now)[0]?.read).toBe("read 2 hours ago");
    expect(plansShown([unread("claude", "Claude", "ready")], [], now)).toEqual([]);
  });
});
