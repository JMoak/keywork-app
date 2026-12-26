// `@` names a file: how what he types finds one (the rules it shares with the engine's own
// terminal), how the listing is gathered within its bounds, and what the window is told. The
// listing comes from the engine's own, a folder at a time; no test here touches a disk.
import { expect, test } from "bun:test";
import type { TreeEntry, TreeReading } from "@keywork-app/protocol";
import {
  asksForDots,
  atRowsFrame,
  type Bounds,
  bounds,
  canBeNamed,
  type Entry,
  isNeverListed,
  makeFiles,
  mentionScore,
  mostRows,
  ranked,
  score,
  words,
} from "./at.ts";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import { sampleTree } from "./sample-tree.ts";
import { eventually, hex, lastOf, openedOn } from "./testing.ts";

const file = (path: string): Entry => ({ path, dir: false });
const dir = (path: string): Entry => ({ path, dir: true });
const paths = (entries: readonly Entry[]) =>
  entries.map(({ path, dir }) => (dir ? `${path}/` : path));

const listed: readonly Entry[] = [
  dir("src"),
  dir("src/parts"),
  dir("docs"),
  dir(".github"),
  file(".gitignore"),
  file("README.md"),
  file("package.json"),
  file("src/times.ts"),
  file("src/invitation.tsx"),
  file("src/parts/times-line.tsx"),
  file("src/parts/card.tsx"),
  file("docs/opening-times.md"),
  file("docs/timetable/summer.md"),
  file("test/times.test.ts"),
  file(".github/workflows/check.yml"),
  file("src/.env.example"),
];

// The engine's own terminal names a file after an `@` by these rules. They are the contract: the
// same letters must find the same file first in both.

test("a name is scored as the terminal scores it: the same, a beginning, or letters in their order", () => {
  const near = (typed: string, name: string, worth: number) =>
    expect([typed, name, score(typed, name)?.toFixed(4)]).toEqual([typed, name, worth.toFixed(4)]);
  // The same letters; then a name that begins with them, the better the less else it has.
  near("abc", "abc", 1000);
  near("ab", "abc", 500 + 2 - 0.03);
  near("src/", "src/a.ts", 500 + 4 - 0.08);
  expect(score("ab", "abc")).toBeGreaterThan(score("ab", "abcd") ?? 0);
  // Otherwise each letter follows in its order: 10 right after the one before it, 1 anywhere
  // else, and 5 more at the name's own start or right after a hyphen. A longer name is less.
  near("bc", "abc", 1 + 10 - 0.03);
  near("ac", "abc", 1 + 5 + 1 - 0.03);
  near("abc", "xaxbxc", 3 - 0.06);
  near("tl", "times-line", 1 + 5 + 1 + 5 - 0.1);
  near("ime", "times", 1 + 10 + 10 - 0.05);
  // The first letter found has none before it to follow, wherever it stands.
  near("ab", "xab", 1 + 10 - 0.03);
  near("ab", "axb", 1 + 5 + 1 - 0.03);
  // Letters that are not there, or not in that order, are no answer at all.
  expect([score("ba", "abc"), score("abd", "abc"), score("aa", "a")]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

test("a path is scored by its own name first: a name that answers counts 100 more, and with a slash only the whole path counts", () => {
  const near = (typed: string, path: string, worth: number) =>
    expect([typed, path, mentionScore(typed, path)?.toFixed(4)]).toEqual([
      typed,
      path,
      worth.toFixed(4),
    ]);
  // Nothing typed: the fewer its parts and the shorter, the better.
  near("", "src", -1 - 0.003);
  near("", "src/times.ts", -2 - 0.012);
  // Without a slash the name is scored, and counts 100 more than it scores.
  near("time", "src/times.ts", 100 + 500 + 4 - 0.08);
  near("time", "docs/opening-times.md", 100 + (1 + 5 + 30) - 0.16);
  // A path that holds the letters only before its name is scored whole, with nothing added.
  near("time", "docs/timetable/summer.md", 1 + 30 - 0.24);
  // Where both answer, the greater counts: here the whole path begins with what he typed.
  near(".", ".github/workflows/check.yml", 500 + 1 - 0.27);
  // With a slash the name alone is never scored.
  near("src/ti", "src/times.ts", 500 + 6 - 0.12);
  near("src/ti", "src/invitation.tsx", 1 + 5 + 30 + 1 + 1 - 0.18);
  expect([mentionScore("zzz", "src/times.ts"), mentionScore("s/x", "src/times.ts")]).toEqual([
    undefined,
    undefined,
  ]);
});

test("with nothing typed the shallowest paths come first, and among those the shortest", () => {
  expect(paths(ranked(listed, ""))).toEqual([
    "src/",
    "docs/",
    "README.md",
    "package.json",
    "src/parts/",
    "src/times.ts",
    "src/invitation.tsx",
    "test/times.test.ts",
  ]);
  expect(ranked(listed, "")).toHaveLength(mostRows);
  expect(paths(ranked(listed, "", 3))).toEqual(["src/", "docs/", "README.md"]);
  expect(ranked([], "")).toEqual([]);
});

test("typed without a slash, a name that begins with his letters comes first, then one that holds them, then a path that does", () => {
  // Three names begin with `time`, the shorter first; one holds it after a hyphen; one path
  // holds it only in a folder's name.
  expect(paths(ranked(listed, "time"))).toEqual([
    "src/times.ts",
    "test/times.test.ts",
    "src/parts/times-line.tsx",
    "docs/opening-times.md",
    "docs/timetable/summer.md",
  ]);
  // Letters in their order with others between them: `tmln` is `times-line`.
  expect(paths(ranked(listed, "tmln"))).toEqual(["src/parts/times-line.tsx"]);
  // A folder is scored by its own name as a file is, without the slash after it.
  expect(paths(ranked(listed, "part"))).toEqual([
    "src/parts/",
    "src/parts/card.tsx",
    "src/parts/times-line.tsx",
  ]);
  // Both sides are compared in small letters.
  expect(paths(ranked(listed, "READ"))).toEqual(["README.md"]);
  expect(paths(ranked(listed, "ReadMe"))).toEqual(["README.md"]);
  expect(ranked(listed, "zzz")).toEqual([]);
  expect(ranked(listed, "emit")).toEqual([]);
  // Letters together count for more than letters apart, whatever the length: `car` is in
  // `card.tsx` whole, and only scattered in the shorter `c-a-r.ts`.
  expect(paths(ranked([file("src/parts/scar.tsx"), file("c-a-r.ts")], "car"))).toEqual([
    "src/parts/scar.tsx",
    "c-a-r.ts",
  ]);
});

test("typed with a slash, the whole path is scored, and a backslash is a slash", () => {
  expect(paths(ranked(listed, "src/ti"))).toEqual([
    "src/times.ts",
    "src/invitation.tsx",
    "src/parts/times-line.tsx",
  ]);
  expect(paths(ranked(listed, "s/p/c"))).toEqual(["src/parts/card.tsx"]);
  expect(paths(ranked(listed, "src\\parts\\"))).toEqual([
    "src/parts/card.tsx",
    "src/parts/times-line.tsx",
  ]);
  // A folder's own path does not hold the slash after it: taken, it is not offered again.
  expect(paths(ranked(listed, "src/parts/"))).not.toContain("src/parts/");
  expect(paths(ranked(listed, "docs/"))).toEqual([
    "docs/opening-times.md",
    "docs/timetable/summer.md",
  ]);
});

test("a path with a part that begins with a dot shows only when he typed a dot first or after a slash", () => {
  for (const typed of ["", "git", "env", "check", "work", "e"])
    expect(paths(ranked(listed, typed)).filter((path) => /(^|\/)\./.test(path))).toEqual([]);
  // A dot first: the names that begin with one come first, then the path that begins with
  // one, and only then the names that merely hold a dot.
  expect(paths(ranked(listed, "."))).toEqual([
    ".github/",
    ".gitignore",
    "src/.env.example",
    ".github/workflows/check.yml",
    "src/times.ts",
    "src/parts/card.tsx",
    "README.md",
    "docs/timetable/summer.md",
  ]);
  // `.e` finds the name that begins with it before any that holds the two letters apart.
  expect(paths(ranked(listed, ".e"))[0]).toBe("src/.env.example");
  expect(paths(ranked(listed, ".git"))).toEqual([
    ".github/",
    ".gitignore",
    ".github/workflows/check.yml",
  ]);
  expect(paths(ranked(listed, "src/.e"))).toEqual(["src/.env.example"]);
  expect(paths(ranked(listed, ".github/"))).toEqual([".github/workflows/check.yml"]);
  expect([".", ".git", "src/.e", "a\\.b"].map(asksForDots)).toEqual([true, true, true, true]);
  expect(["", "git", "src/e", "a.b", "src/a.ts"].map(asksForDots)).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
});

test("among equal scores the shorter path comes first, no more than eight are shown, and what cannot be written after an `@` never is", () => {
  const many = Array.from({ length: 20 }, (_, n) => file(`lib/${"x".repeat(20 - n)}/a.ts`));
  const found = ranked(many, "a.ts");
  expect(found).toHaveLength(8);
  expect(found.map(({ path }) => path.length)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
  // Of the same score and length, by their letters, so the list does not jump about.
  expect(paths(ranked([file("b/a.ts"), file("a/a.ts"), file("c/a.ts")], "a"))).toEqual([
    "a/a.ts",
    "b/a.ts",
    "c/a.ts",
  ]);
  // A path is made of letters, digits and _ . / ~ - to be named; one with a space, a bracket
  // or anything else could not be written after the `@`, and is left out.
  const odd = ["my notes.md", "a(1).ts", "50%.md", "c#.md", "a+b.ts", "q&a.md"].map(file);
  const plain = ["notes.md", "~draft.md", "päge_2.md", "a-b/c.d"].map(file);
  expect(odd.map(({ path }) => canBeNamed(path))).toEqual(odd.map(() => false));
  expect(plain.map(({ path }) => canBeNamed(path))).toEqual(plain.map(() => true));
  expect(paths(ranked([...odd, ...plain], ""))).toEqual([
    "notes.md",
    "päge_2.md",
    "~draft.md",
    "a-b/c.d",
  ]);
  expect(paths(ranked([...odd, ...plain], "notes"))).toEqual(["notes.md"]);
});

/** A project as the engine lists it, and every folder that was asked for. */
function project(folders: Record<string, readonly (string | [string, "ignored" | "hidden"])[]>) {
  const asked: string[] = [];
  const read = async (folder: string): Promise<TreeReading> => {
    asked.push(folder);
    const names = folders[folder];
    if (!names) return "missing";
    const entries: TreeEntry[] = names.map((one) => {
      const [name, mark] = typeof one === "string" ? [one, undefined] : one;
      return {
        name: name.replace(/\/$/, ""),
        kind: name.endsWith("/") ? "dir" : "file",
        ignored: mark === "ignored",
        hidden: mark === "hidden",
      };
    });
    return { path: folder, entries };
  };
  return { asked, read };
}

/** Lets what was set going finish. */
const settled = async (files: ReturnType<typeof makeFiles>) =>
  eventually(() => expect(files.size().gathering).toBe(false));

test("the files are gathered breadth first from the engine's listing, not into what is ignored, and into dotted folders only when he asks", async () => {
  const { asked, read } = project({
    "": [
      "src/",
      ["node_modules/", "ignored"],
      [".github/", "hidden"],
      [".git/", "hidden"],
      [".keywork/", "hidden"],
      [".env", "hidden"],
      "a.ts",
      ["out.log", "ignored"],
    ],
    ".git": ["hooks/", "HEAD"],
    ".git/hooks": ["update.sample"],
    ".keywork": ["home.json"],
    src: ["deep/", "b.ts", [".git/", "hidden"]],
    "src/.git": ["HEAD"],
    "src/deep": ["c.ts"],
    node_modules: ["pkg/", "x.js"],
    "node_modules/pkg": ["index.js"],
    ".github": ["workflows/"],
    ".github/workflows": ["check.yml"],
  });
  const files = makeFiles({ key: "garden", read });
  const told: number[] = [];
  files.onMore(() => told.push(files.size().entries));
  // Nothing is asked of the engine until he types an `@`.
  await Bun.sleep(10);
  expect(asked).toEqual([]);
  // The first asking answers at once with what there is, which is nothing yet, and says so.
  expect(files.find("")).toEqual({ rows: [], empty: words.reading, more: "" });
  await settled(files);
  // Level by level; the ignored folder and the dotted one are not gone into.
  expect(asked).toEqual(["", "src", "src/deep"]);
  expect(told.length).toBeGreaterThan(0);
  // What the project ignores is left out; what begins with a dot is there for when he asks.
  expect(files.find("").rows.map(({ name, folder, dir }) => [name, folder, dir])).toEqual([
    ["src", "", true],
    ["a.ts", "", false],
    ["b.ts", "src", false],
    ["deep", "src", true],
    ["c.ts", "src/deep", false],
  ]);
  expect(files.find("x").rows).toEqual([]);
  expect(files.find("zz")).toEqual({ rows: [], empty: words.none, more: "" });
  // He asks with a dot: the dotted entries show, and the dotted folders are gone into now.
  const dotted = () =>
    files
      .find(".")
      .rows.map(({ name }) => name)
      .filter((name) => name.startsWith("."));
  expect(dotted()).toEqual([".env", ".github"]);
  await settled(files);
  expect(asked.slice(3)).toEqual([".github", ".github/workflows"]);
  expect(files.find(".github/").rows.map(({ name, folder }) => `${folder}/${name}`)).toEqual([
    ".github/workflows",
    ".github/workflows/check.yml",
  ]);
  // A folder he types the path of is read by itself, ignored or not, and all of it is listed.
  const before = asked.length;
  expect(files.find("node_modules/").rows).toEqual([]);
  await eventually(() =>
    expect(files.find("node_modules/").rows.map(({ name }) => name)).toEqual(["pkg", "x.js"]),
  );
  expect(asked.slice(before)).toEqual(["node_modules"]);
  // Asked again, with the same or other words, nothing is read twice.
  files.find("");
  files.find("node_modules/p");
  files.find("NODE_MODULES/x");
  await Bun.sleep(20);
  expect(asked.slice(before)).toEqual(["node_modules"]);
  // The folder a project's history is kept in and the engine's own are never listed and never
  // gone into, with a dot or without, wherever they lie; typing their path lists nothing and
  // asks the engine nothing.
  for (const typed of [".", ".g", ".k", ".git", ".git/", ".GIT/hooks/", ".keywork/", "src/.git/"]) {
    const found = files.find(typed).rows.map(({ name, folder }) => `${folder}/${name}`);
    expect([typed, found.filter(isNeverListed)]).toEqual([typed, []]);
  }
  await Bun.sleep(20);
  await settled(files);
  expect(asked.filter(isNeverListed)).toEqual([]);
  // What `.git/` finds is what holds those letters elsewhere, and nothing of that folder.
  expect(files.find(".git/").rows.map(({ folder }) => folder)).toEqual([
    ".github",
    ".github/workflows",
  ]);
  expect(files.find(".keywork/").rows).toEqual([]);
  expect(
    [".git", ".git/hooks/x", "src/.GIT/HEAD", ".keywork/home.json"].map(isNeverListed),
  ).toEqual([true, true, true, true]);
  expect(
    [".github", ".gitignore", "src/git", "keywork/.x", ".gitx/.git2"].map(isNeverListed),
  ).toEqual([false, false, false, false, false]);
  // A path that leaves the project, or is no path of it, is not asked of the engine at all.
  for (const typed of ["../x", "src/../../x", "/etc/x", "C:/x", "./x"]) files.find(typed);
  await Bun.sleep(20);
  expect(asked.slice(before)).toEqual(["node_modules"]);
  files.dispose();
});

test("the gathering stops at its bounds, shows what it has and says there is more", async () => {
  const wide: Record<string, string[]> = { "": [] };
  for (let n = 0; n < 30; n++) {
    wide[""]?.push(`f${n}/`);
    wide[`f${n}`] = Array.from({ length: 10 }, (_, k) => `file-${k}.ts`);
  }
  const few: Bounds = { ...bounds, folders: 5, together: 2 };
  const { asked, read } = project(wide);
  const files = makeFiles({ key: "wide", read }, few);
  files.find("");
  await settled(files);
  // Five folders and no more: the project's own and four under it.
  expect(asked).toHaveLength(5);
  expect(files.size()).toMatchObject({ folders: 5, cut: true });
  const found = files.find("file-0");
  expect(found.rows).toHaveLength(4);
  expect(found.more).toBe(words.more);
  // With nothing to show there is nothing to say more of.
  expect(files.find("zzz")).toEqual({ rows: [], empty: words.none, more: "" });
  // Typing more of the path reads the folder he names, beyond the bound.
  files.find("f29/");
  await eventually(() => expect(files.find("f29/file-3").rows).toHaveLength(1));
  files.dispose();

  // No more entries than its bound, however many a folder holds.
  const heap = project({ "": Array.from({ length: 50 }, (_, n) => `n${n}.ts`) });
  const small = makeFiles({ key: "heap", read: heap.read }, { ...bounds, entries: 12 });
  small.find("");
  await settled(small);
  expect(small.size()).toMatchObject({ entries: 12, cut: true });
  small.dispose();

  // And no longer than its time: a slow engine is left with what it gave by then.
  let clock = 0;
  const slow = project(wide);
  const timed = makeFiles(
    {
      key: "slow",
      read: async (folder) => {
        clock += 600;
        return slow.read(folder);
      },
    },
    { ...bounds, ms: 1_000, together: 1 },
    () => clock,
  );
  timed.find("");
  await settled(timed);
  expect(slow.asked.length).toBeLessThan(5);
  expect(timed.size().cut).toBe(true);
  timed.dispose();

  // A listing that is let go asks nothing more and tells nothing more.
  const gone = project(wide);
  const dropped = makeFiles({ key: "gone", read: gone.read }, { ...bounds, together: 1 });
  let told = 0;
  dropped.onMore(() => told++);
  dropped.find("");
  dropped.dispose();
  await Bun.sleep(30);
  expect([gone.asked.length, told]).toEqual([0, 0]);
});

test("a job that works in a copy of its project is listed where it works if the server lists it there", async () => {
  const { asked, read } = project({
    "": ["main.ts"],
    ".copies/times": ["src/", "copy.ts"],
    ".copies/times/src": ["a.ts"],
  });
  const there = makeFiles({ key: "copy", read, copy: ".copies/times" });
  there.find("");
  await settled(there);
  // Its paths are from where the job works, as the creature will read them.
  expect(there.find("").rows.map(({ name, folder }) => [name, folder])).toEqual([
    ["src", ""],
    ["copy.ts", ""],
    ["a.ts", "src"],
  ]);
  expect(asked).toEqual([".copies/times", ".copies/times", ".copies/times/src"]);
  there.dispose();
  // A copy the server does not list falls back on the project itself.
  const elsewhere = project({ "": ["main.ts"] });
  const fallen = makeFiles({ key: "copy", read: elsewhere.read, copy: "D:/elsewhere/times" });
  fallen.find("");
  await settled(fallen);
  expect(fallen.find("").rows.map(({ name }) => name)).toEqual(["main.ts"]);
  expect(elsewhere.asked).toEqual(["D:/elsewhere/times", ""]);
  fallen.dispose();
});

test("the line the window is told carries each row's name, its folder and whether it is one", () => {
  expect(
    atRowsFrame(4, {
      rows: [
        { name: "parts", folder: "src", dir: true },
        { name: "README.md", folder: "", dir: false },
      ],
      empty: "",
      more: words.more,
    }),
  ).toBe(`at-rows\t4\t\t${words.more}\t2\tparts\tsrc\t1\tREADME.md\t\t0`);
  expect(atRowsFrame(4, { rows: [], empty: words.none, more: "" })).toBe(
    `at-rows\t4\t${words.none}\t\t0`,
  );
});

/** The rows of an `at-rows` line, each as its path with a slash after a folder. */
function rowsOf(line: string) {
  const [kind, , empty = "", more = "", count, ...fields] = line.split("\t");
  if (kind !== "at-rows" || fields.length !== Number(count) * 3)
    throw new Error(`Not rows: ${line}`);
  const rows = Array.from({ length: Number(count) }, (_, at) => {
    const [name = "", folder = "", isDir] = fields.slice(at * 3, at * 3 + 3);
    return `${folder ? `${folder}/` : ""}${name}${isDir === "1" ? "/" : ""}`;
  });
  return { rows, empty, more };
}

test("the sample lists its own made-up project: what he types after an `@` finds in it", async () => {
  const lines: string[] = [];
  const channel = session(undefined, (line) => lines.push(line), undefined, undefined, { pace: 0 });
  const found = () => rowsOf(lastOf(lines, "at-rows"));
  const ask = async (act: string) => {
    const before = lines.filter((line) => line.startsWith("at-rows\t")).length;
    channel.receive(act);
    await eventually(() =>
      expect(lines.filter((line) => line.startsWith("at-rows\t")).length).toBeGreaterThan(before),
    );
  };
  try {
    channel.receive("refresh");
    await eventually(() => expect(lastOf(lines, "jobs")).not.toBe(""));
    // At home the sample has a project chosen: `@` names a file there.
    expect(lastOf(lines, "at")).toBe("at\t0\t1");
    channel.receive(`job-open 1 ${jobKey("sample-times")}`);
    await eventually(() => expect(lastOf(lines, "at")).toBe("at\t1\t1"));
    await ask("at-find 1 -");
    await eventually(() =>
      expect(found().rows).toEqual([
        "src/",
        "docs/",
        "test/",
        "README.md",
        "package.json",
        "tsconfig.json",
        "src/parts/",
        "src/booking/",
      ]),
    );
    // The folder the project ignores is not among them, nor what begins with a dot.
    expect(found().more).toBe("");
    await ask(`at-find 1 ${hex("time")}`);
    expect(found().rows).toEqual([
      "src/times.ts",
      "test/times.test.ts",
      "src/parts/times-line.tsx",
      "docs/opening-times.md",
    ]);
    await ask(`at-find 1 ${hex("src/b")}`);
    expect(found().rows).toEqual(["src/booking/", "src/booking/form.tsx", "src/booking/slots.ts"]);
    await ask(`at-find 1 ${hex("src/booking/")}`);
    expect(found().rows).toEqual(["src/booking/form.tsx", "src/booking/slots.ts"]);
    await ask(`at-find 1 ${hex("nothing-like-it")}`);
    expect(found()).toEqual({ rows: [], empty: words.none, more: "" });
    await ask(`at-find 1 ${hex(".g")}`);
    // The names that begin with his letters first; then what lies in the dotted folder, which
    // is gone into now that he asks with a dot; and last a name that only holds the letters.
    await eventually(() =>
      expect(found().rows).toEqual([
        ".github/",
        ".gitignore",
        ".github/workflows/",
        ".github/workflows/check.yml",
        ".editorconfig",
      ]),
    );
    // Asked with `.e`, the name that begins with it comes first, before any that only holds the
    // two letters apart; and of the project's history and the engine's own folder there is
    // nothing, though both lie in this project and he asks with a dot.
    await ask(`at-find 1 ${hex(".e")}`);
    await eventually(() =>
      expect(found().rows).toEqual([
        ".editorconfig",
        ".gitignore",
        "test/times.test.ts",
        "test/invitation.test.ts",
        ".github/workflows/check.yml",
      ]),
    );
    for (const typed of [".", ".git/", ".git/hooks/", ".keywork/", "update", "HEAD", "workspace"]) {
      await ask(`at-find 1 ${hex(typed)}`);
      await Bun.sleep(30);
      expect([typed, found().rows.filter(isNeverListed)]).toEqual([typed, []]);
    }
    expect(found()).toEqual({ rows: [], empty: words.none, more: "" });
    // The same words asked again tell nothing again, and words of another turn nothing at all.
    const told = lines.length;
    channel.receive(`at-find 2 ${hex("time")}`);
    channel.receive("at-find 1 zz");
    channel.receive("at-shut 1");
    await Bun.sleep(30);
    expect(lines.length).toBe(told);
  } finally {
    channel.dispose();
  }
  // The made-up listing itself: a folder at a time, and none where there is none.
  const tree = sampleTree("garden-site");
  expect(await tree("src/parts")).toMatchObject({ entries: [{ name: "address.tsx" }, {}, {}] });
  expect(await tree("nowhere")).toBe("missing");
  expect(await sampleTree("notes")("")).toMatchObject({ path: "" });
});

test("a job's files come from its project's server by reading alone, and are kept until its changes are others or he leaves", async () => {
  const home = fakeHome();
  const { garden } = home;
  garden.tree = {
    "": [
      { name: "src", kind: "dir", ignored: false, hidden: false },
      { name: "dist", kind: "dir", ignored: true, hidden: false },
      { name: "README.md", kind: "file", ignored: false, hidden: false },
    ],
    src: [{ name: "times.ts", kind: "file", ignored: false, hidden: false }],
    dist: [{ name: "bundle.js", kind: "file", ignored: true, hidden: false }],
  };
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const window = await openedOn(home, { kept });
  const found = () => rowsOf(window.last("at-rows"));
  try {
    // At home, with the garden chosen for the next job, `@` names a file of the garden.
    expect(window.last("at")).toBe("at\t0\t1");
    await window.say("at-find 0 -");
    await eventually(() => expect(found().rows).toEqual(["src/", "README.md", "src/times.ts"]));
    expect(garden.listed).toEqual(["", "src"]);
    // In a job of the garden it is gathered for the job, once, however often he asks.
    await window.say(`job-open 1 ${jobKey("times")}`);
    expect(window.last("at")).toBe("at\t1\t1");
    garden.listed.length = 0;
    await window.say(`at-find 1 ${hex("t")}`);
    await eventually(() => expect(found().rows).toEqual(["src/times.ts"]));
    await window.say(`at-find 1 ${hex("ti")}`);
    await window.say("at-find 1 -");
    expect(garden.listed).toEqual(["", "src"]);
    // The list is shut: what is gathered meanwhile is told to nobody.
    await window.say("at-shut 1");
    // His changes are others once the creature has worked: the files are gathered anew when
    // he next asks, and not before.
    garden.tree = {
      ...garden.tree,
      src: [
        ...(garden.tree.src ?? []),
        {
          name: "address.ts",
          kind: "file",
          ignored: false,
          hidden: false,
        },
      ],
    };
    garden.begins("times", "Add the address");
    garden.replies("times", "Done.");
    await window.settle();
    expect(garden.listed).toEqual(["", "src"]);
    await window.say(`at-find 1 ${hex("address")}`);
    // The fake engine's changes are the same list as before, so nothing was forgotten.
    await window.settle();
    expect(found().rows).toEqual([]);
    // Leaving the job and coming back gathers it anew.
    await window.say("home 2");
    await window.say(`job-open 3 ${jobKey("times")}`);
    await window.say(`at-find 3 ${hex("address")}`);
    await eventually(() => expect(found().rows).toEqual(["src/address.ts"]));
    // Nothing but reads reached the project, and nothing at all was said of his words.
    expect(garden.acts.map(([act]) => act).filter((act) => !act.startsWith("GET "))).toEqual([]);
    // A creature's own conversation at home has no project: `@` is a plain character there.
    await window.say(`job-open 4 ${jobKey("pip-home")}`);
    expect(window.last("at")).toBe("at\t4\t0");
    const told = window.lines.filter((line) => line.startsWith("at-rows\t")).length;
    await window.say("at-find 4 -");
    expect(window.lines.filter((line) => line.startsWith("at-rows\t")).length).toBe(told);
  } finally {
    window.dispose();
  }
  // With no project chosen for the next job there is nothing to name at home.
  const bare = await openedOn(fakeHome(), { kept: heldPicks() });
  try {
    expect(bare.last("at")).toBe("at\t0\t0");
  } finally {
    bare.dispose();
  }
});
