import { expect, test } from "bun:test";
import { choicesFrame, controlsFrame, isPicker, plansFrame } from "./picks.ts";
import {
  engineLevel,
  engineOffers,
  modeChoices,
  modeOf,
  modePick,
  type Offer,
  offerFields,
  samplePrograms,
} from "./programs.ts";

const { Claude: claude, ChatGPT: codex } = samplePrograms;

test("a picker says what it has now, and its list what may be had, in the reader's order", () => {
  expect(
    controlsFrame(4, [
      { id: "agent", words: "Claude", quiet: "Opus\t5.6", free: true },
      { id: "asks", words: "Asks before it acts", free: false },
    ]),
  ).toBe("controls\t4\t2\tagent\tClaude\tOpus 5.6\t1\tasks\tAsks before it acts\t\t0");
  const rows = [
    { group: "Claude", id: "0", name: "Opus 5.6", note: "Careful", chosen: true },
    { group: "Claude", id: "1", name: "Haiku 4.5", note: "Quick" },
    { group: "ChatGPT", id: "2", name: "GPT-5.5", note: "For most work", tag: "default" },
  ];
  const listed = (typed?: string) => {
    const [kind, turn, picker, none, count, ...fields] = choicesFrame(
      4,
      "agent",
      rows,
      typed,
    ).split("\t");
    expect([kind, turn, picker, fields.length]).toEqual([
      "choices",
      "4",
      "agent",
      Number(count) * 6,
    ]);
    return [
      none,
      ...Array.from({ length: Number(count) }, (_, i) => fields.slice(i * 6, i * 6 + 6)),
    ];
  };
  expect(listed()).toEqual([
    "",
    ["Claude", "0", "Opus 5.6", "Careful", "", "1"],
    ["Claude", "1", "Haiku 4.5", "Quick", "", "0"],
    ["ChatGPT", "2", "GPT-5.5", "For most work", "default", "0"],
  ]);
  // A row he finds by typing keeps the number it was offered under.
  expect(listed("gpt")).toEqual(["", ["ChatGPT", "2", "GPT-5.5", "For most work", "default", "0"]]);
  expect(
    listed("claude qui")
      .slice(1)
      .map((row) => row?.[1]),
  ).toEqual(["1"]);
  expect(listed("zebra")).toEqual(["Nothing matches."]);
  expect(["agent", "asks", "Agent", "", undefined].map(isPicker)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

test("a row that only tells is marked as one, and is no choice he has made", () => {
  const rows = [
    { group: "Claude", id: "0", name: "Opus 5.6", chosen: true },
    { group: "ChatGPT", id: "1", name: "Codex is not signed in", tells: true, chosen: true },
  ];
  const fields = choicesFrame(4, "agent", rows).split("\t").slice(5);
  expect([fields[5], fields[11]]).toEqual(["1", "2"]);
});

test("a plan's gauge turns amber at eighty and never leaves its scale", () => {
  const warm = (percent: number) =>
    plansFrame([{ name: "Claude", percent, resets: "Resets\tsoon" }])
      .split("\t")
      .slice(3);
  expect(warm(59)).toEqual(["59", "0", "Resets soon", "", "0"]);
  expect(warm(79.4)).toEqual(["79", "0", "Resets soon", "", "0"]);
  expect(warm(79.6)).toEqual(["80", "1", "Resets soon", "", "0"]);
  expect(warm(140)[0]).toBe("100");
  expect(warm(-3)[0]).toBe("0");
  // The least use still shows, so that a gauge never says nothing was used when something was.
  expect(warm(0.2)[0]).toBe("1");
  // An engine that says nothing of a plan leaves the title bar without a gauge.
  expect(plansFrame([])).toBe("plans\t0");
});

test("a plan carries every limit on it, and how old its reading is, to the card behind its gauge", () => {
  const limits = [
    { label: "5 hours", percent: 12, resets: "Starts again at 16:40" },
    { label: "Weekly", percent: 85, resets: "" },
  ];
  expect(
    plansFrame([{ name: "Claude", percent: 85, resets: "", read: "read 2 hours ago", limits }]),
  ).toBe(
    "plans\t1\tClaude\t85\t1\t\tread 2 hours ago\t2\t5 hours\t12\t0\tStarts again at 16:40\tWeekly\t85\t1\t",
  );
});

test("the third picker lists the program's own modes in its words, its default marked", () => {
  expect(
    modeChoices(claude, undefined).map(({ name, tag, chosen }) => [name, tag, chosen]),
  ).toEqual([
    ["Ask before edits", "default", true],
    ["Accept edits", undefined, false],
    ["Plan", undefined, false],
    ["Bypass permissions", undefined, false],
  ]);
  expect(modeChoices(codex, "full").map(({ name, tag, chosen }) => [name, tag, chosen])).toEqual([
    ["Read only", undefined, false],
    ["Auto", "default", false],
    ["Full access", undefined, true],
  ]);
  expect(modeChoices(codex, "full").every(({ note }) => !!note)).toBe(true);
  expect(modePick(claude, "plan")).toEqual({ id: "asks", words: "Plan", free: true });
  // A mode of the last program means nothing to the next, which starts in its own default.
  expect(modeOf(codex, "plan")?.id).toBe("auto");
  expect(modePick(codex, "plan").words).toBe("Auto");
  // With no program there is the engine's one level: plain words, and no list.
  expect(modePick(undefined, "plan")).toEqual({ id: "asks", words: engineLevel, free: false });
  expect(modeChoices(undefined, "plan")).toEqual([]);
});

test("a request's choices keep the program's order and words, and none is added", () => {
  const rows = (offers: readonly Offer[]) => {
    const [count, ...fields] = offerFields(offers);
    expect(fields).toHaveLength(Number(count) * 3);
    return Array.from({ length: Number(count) }, (_, i) => fields.slice(i * 3, i * 3 + 3));
  };
  expect(rows(engineOffers)).toEqual([
    ["y", "Allow once", ""],
    ["n", "Deny", ""],
  ]);
  expect(
    rows([
      { id: "tell", label: "No, and say why", plain: "deny" },
      { id: "session", label: "For this session", note: "Until\tyou close it" },
      { id: "go", label: "Yes", plain: "allow" },
      { id: "project", label: "In this project" },
    ]),
  ).toEqual([
    ["n", "No, and say why", ""],
    ["a", "For this session", "Until you close it"],
    ["y", "Yes", ""],
    ["b", "In this project", ""],
  ]);
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, label: `${i}` }));
  const keys = rows(many).map(([key]) => key);
  expect(keys).toEqual(["a", "b", "c", "d", "e", "f"]);
  expect(offerFields([])).toEqual([0]);
});
