// What leaves the window: a file to his editor, a folder to Explorer, a web link to his browser.
// The reader settles what may leave and tells the window what to start; nothing in these tests
// starts a program, and the home in memory hears nothing of any of it.
import { afterAll, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { session } from "./bridge.ts";
import { fakeHome } from "./fake-home.ts";
import { jobKey } from "./jobs.ts";
import { heldPicks, keptPicks } from "./kept.ts";
import {
  type Editor,
  editorsIn,
  fileOut,
  firstChanged,
  isAddress,
  isLocal,
  linkPressed,
  makeNames,
  mayName,
  named,
  namesIn,
  type Outside,
  outFrame,
  placeRows,
  placeTaken,
  preferred,
  refusedAsWritten,
  settle,
  spansIn,
  webLink,
  words,
} from "./out.ts";
import { choicesOf, eventually, hex, lastOf, openedOn } from "./testing.ts";

const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/**
 * A made-up project among the temporary files, with a folder beside it that is not the project's,
 * and a made-up home whose programs hold whichever editors are `installed`.
 */
function place(installed: readonly string[] = ["cursor/Cursor.exe"]) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "stead-out-")));
  made.push(top);
  const root = join(top, "garden");
  const beside = join(top, "beside");
  const local = join(top, "home", "AppData", "Local");
  mkdirSync(join(root, "src", "parts"), { recursive: true });
  mkdirSync(beside);
  writeFileSync(join(root, "src", "a.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(root, "src", "with space.ts"), "x\n");
  writeFileSync(join(root, "run.cmd"), "echo never\n");
  writeFileSync(join(beside, "secret.txt"), "not the project's\n");
  // A way out of the project that lies inside it: a link to the folder beside.
  symlinkSync(beside, join(root, "way-out"), "junction");
  for (const program of installed) {
    const exe = join(local, "Programs", program);
    mkdirSync(join(exe, ".."), { recursive: true });
    writeFileSync(exe, "");
  }
  return { top, root, beside, local, cursor: join(local, "Programs", "cursor", "Cursor.exe") };
}

/** What a desk says of a job in `root`, with these editors. */
function outsideOf(root: string | undefined, editors: readonly Editor[] = []) {
  const used: string[] = [];
  const outside: Outside = {
    has: root !== undefined,
    name: "garden",
    folder: async () => root,
    editors: async () => editors,
    last: () => used.at(-1),
    used: (id) => void used.push(id),
  };
  return { outside, used };
}

const cursor: Editor = { id: "cursor", name: "Cursor", exe: "C:\\made-up\\Cursor.exe" };
const zed: Editor = { id: "zed", name: "Zed", exe: "C:\\made-up\\Zed.exe" };

test("a file is named with its line the ways creatures write it, and a drive's colon is no line", () => {
  expect(named("src/a.ts:3")).toEqual({ path: "src/a.ts", line: 3 });
  expect(named("src/a.ts:3:14")).toEqual({ path: "src/a.ts", line: 3 });
  expect(named("src/a.ts:3:")).toEqual({ path: "src/a.ts", line: 3 });
  expect(named("src/a.ts#L42")).toEqual({ path: "src/a.ts", line: 42 });
  expect(named("src/a.ts#L42-L50")).toEqual({ path: "src/a.ts", line: 42 });
  expect(named("src/a.ts#L42C7")).toEqual({ path: "src/a.ts", line: 42 });
  expect(named("src/a.ts")).toEqual({ path: "src/a.ts", line: 0 });
  expect(named("C:\\work\\a.ts")).toEqual({ path: "C:\\work\\a.ts", line: 0 });
  expect(named("C:\\work\\a.ts:7")).toEqual({ path: "C:\\work\\a.ts", line: 7 });
  expect(named("C:7")).toEqual({ path: "C:7", line: 0 });
  // A number too long to be a line is part of the name.
  expect(named("log:12345678")).toEqual({ path: "log:12345678", line: 0 });
});

test("what is written as an address, a network place, a device or a stream is never looked at", () => {
  for (const platform of ["win32", "linux"] as const) {
    for (const address of ["file:///C:/work/a.ts", "vscode://file/a.ts", "javascript:alert(1)"])
      expect(refusedAsWritten(address, platform)).toBe(words.notAFile);
    for (const nothing of ["", "   ", "a\0b"])
      expect(refusedAsWritten(nothing, platform)).toBe(words.notAFile);
    for (const fine of [
      "src/a.ts",
      "./a.ts",
      "../beside/x",
      "a b.ts",
      ".",
      "nullable.ts",
      "console/a.ts",
    ])
      expect(refusedAsWritten(fine, platform)).toBeUndefined();
  }
  expect(refusedAsWritten("C:\\work\\a.ts", "win32")).toBeUndefined();
  for (const share of ["\\\\server\\share\\a.ts", "//server/share/a.ts"])
    expect(refusedAsWritten(share, "win32")).toBe(words.network);
  for (const device of [
    "\\\\.\\pipe\\x",
    "\\\\?\\C:\\work\\a.ts",
    "//./COM1",
    "NUL",
    "src/nul",
    "src\\CON.txt",
    "lpt1",
    "aux .ts",
    "C:a.ts",
    "a.ts:stream",
    "C:\\work\\a.ts:stream",
  ])
    expect(refusedAsWritten(device, "win32")).toBe(words.notAFile);
});

test("a path is on this machine's own disks only when it is whole and has no stream", () => {
  expect(isLocal("C:\\work\\a.ts", "win32")).toBe(true);
  expect(isLocal("c:/work/a.ts", "win32")).toBe(true);
  for (const path of ["\\\\server\\share\\a", "\\\\?\\C:\\a", "a.ts", "C:a.ts", "C:\\a.ts:s", "/a"])
    expect(isLocal(path, "win32")).toBe(false);
  expect(isLocal("/work/a.ts", "linux")).toBe(true);
  for (const path of ["work/a.ts", "//server/a", "C:\\work"])
    expect(isLocal(path, "linux")).toBe(false);
});

test("a link goes to the browser only as a web address with a host and nobody's name in it", () => {
  expect(webLink("https://example.org/a b?q=é#top")).toEqual({
    href: "https://example.org/a%20b?q=%C3%A9#top",
    host: "example.org",
  });
  // What is handed on is the parser's own writing of it, whatever was written.
  expect(webLink("HTTP://EXAMPLE.org:8080")).toEqual({
    href: "http://example.org:8080/",
    host: "example.org:8080",
  });
  for (const other of [
    "file:///C:/Windows/System32/calc.exe",
    "mailto:keeper@example.org",
    "javascript:alert(1)",
    "ms-settings:display",
    "vscode://file/C:/work/a.ts",
    "ftp://example.org/a",
    "https://",
    "C:\\work\\run.cmd",
    "\\\\server\\share\\run.cmd",
    "run.cmd",
    "",
  ])
    expect(webLink(other)).toEqual({ refused: words.notAWebLink });
  for (const named of ["https://keeper@example.org/", "https://keeper:word@example.org/"])
    expect(webLink(named)).toEqual({ refused: words.namedLink });
  expect(webLink(`https://example.org/${"a".repeat(2_000)}`)).toEqual({ refused: words.longLink });
  // A bare file with its line is written like an address and is a file.
  expect(["https://example.org", "mailto:a@b.c", "file:///a"].map(isAddress)).toEqual([
    true,
    true,
    true,
  ]);
  expect(
    ["notes.md:12", "a.ts:3:7", "src/a.ts:3", "C:\\work\\a.ts", "a.ts"].map(isAddress),
  ).toEqual([false, false, false, false, false]);
});

test("a path is settled against the job's own folder, and only what really lies inside it is kept", async () => {
  const { root, beside } = place();
  const file = join(root, "src", "a.ts");
  expect(await settle(root, "src/a.ts")).toEqual({ path: file, shown: "src/a.ts", folder: false });
  // However it is written: from the top, whole, with a dot, or as a link writes a space.
  for (const written of ["./src/a.ts", "src/parts/../a.ts", file, "/src/a.ts"])
    expect(await settle(root, written)).toMatchObject({ path: file, shown: "src/a.ts" });
  expect(await settle(root, "src/with%20space.ts")).toMatchObject({ shown: "src/with space.ts" });
  expect(await settle(root, "src/parts")).toEqual({
    path: join(root, "src", "parts"),
    shown: "src/parts",
    folder: true,
  });
  expect(await settle(root, ".")).toEqual({ path: root, shown: "", folder: true });
  // What is not there, and what is there and is not the project's.
  expect(await settle(root, "src/gone.ts")).toEqual({ refused: words.gone });
  for (const out of ["../beside/secret.txt", join(beside, "secret.txt"), "..", "../nothing.ts"])
    expect(await settle(root, out)).toEqual({ refused: words.outside });
  // A link inside the project that leads out of it is followed, and what it leads to is outside.
  expect(existsSync(join(root, "way-out", "secret.txt"))).toBe(true);
  expect(await settle(root, "way-out/secret.txt")).toEqual({ refused: words.outside });
  expect(await settle(root, "way-out")).toEqual({ refused: words.outside });
  expect(await settle(root, "file:///src/a.ts")).toEqual({ refused: words.notAFile });
  // Without a folder, and with one that is gone, nothing is looked at.
  expect(await settle(undefined, "src/a.ts")).toEqual({ refused: words.noFolder });
  expect(await settle(join(root, "nowhere"), "src/a.ts")).toEqual({ refused: words.projectGone });
  expect(await settle(file, "a.ts")).toEqual({ refused: words.projectGone });
});

test("the editors are found in their usual places and where Windows says, and only as plain files", async () => {
  const { top, local, cursor: exe } = place(["cursor/Cursor.exe", "Zed/Zed.exe"]);
  const everyone = join(top, "Program Files");
  mkdirSync(join(everyone, "Microsoft VS Code"), { recursive: true });
  writeFileSync(join(everyone, "Microsoft VS Code", "Code.exe"), "");
  // A folder that only has an editor's name is no editor.
  mkdirSync(join(local, "Programs", "Windsurf", "Windsurf.exe"), { recursive: true });
  const finder = editorsIn({ LOCALAPPDATA: local, ProgramFiles: everyone });
  expect(await finder.find()).toEqual([
    { id: "cursor", name: "Cursor", exe },
    { id: "code", name: "VS Code", exe: join(everyone, "Microsoft VS Code", "Code.exe") },
    { id: "zed", name: "Zed", exe: join(local, "Programs", "Zed", "Zed.exe") },
  ]);
  // What Windows' own record names counts where it is that editor's own program and is there.
  const elsewhere = join(top, "tools", "insiders");
  mkdirSync(elsewhere, { recursive: true });
  writeFileSync(join(elsewhere, "Code - Insiders.exe"), "");
  writeFileSync(join(elsewhere, "notepad.exe"), "");
  finder.installed([
    join(elsewhere, "Code - Insiders.exe"),
    join(elsewhere, "notepad.exe"),
    join(top, "gone", "Windsurf.exe"),
    "\\\\server\\share\\Windsurf.exe",
    "Windsurf.exe",
  ]);
  const found = await finder.find();
  expect(found.map(({ id }) => id)).toEqual(["cursor", "code", "code-insiders", "zed"]);
  expect(found[2]?.exe).toBe(join(elsewhere, "Code - Insiders.exe"));
  // Its program's name is its own however its letters are cased; another program's never is.
  const cased = editorsIn({}, process.platform, async () => true);
  cased.installed([join(elsewhere, "CURSOR.EXE"), join(elsewhere, "cursor.exe.bak")]);
  expect(await cased.find()).toEqual([
    { id: "cursor", name: "Cursor", exe: join(elsewhere, "CURSOR.EXE") },
  ]);
  // With no home to look in, and nothing told, there is none.
  expect(await editorsIn({}).find()).toEqual([]);
  // A file press uses the one he used last from the window, else the first found.
  expect(preferred(found, undefined)?.id).toBe("cursor");
  expect(preferred(found, "zed")?.id).toBe("zed");
  expect(preferred(found, "gone")?.id).toBe("cursor");
  expect(preferred([], "zed")).toBeUndefined();
});

test("a file a creature names opens in his editor at its line, and nothing outside the project does", async () => {
  const { root } = place();
  const file = join(root, "src", "a.ts");
  const { outside } = outsideOf(root, [cursor, zed]);
  expect(await linkPressed("src/a.ts:3", outside)).toEqual({
    leave: { kind: "editor", exe: cursor.exe, path: file, line: 3 },
    done: "Opened src/a.ts at line 3 in Cursor.",
    failed: "Cursor did not start. Nothing was opened.",
  });
  expect(await linkPressed("src/a.ts", outside)).toMatchObject({
    leave: { kind: "editor", path: file, line: 0 },
    done: "Opened src/a.ts in Cursor.",
  });
  // A script is a file like any other: it goes to the editor, and nothing ever runs it.
  expect(await linkPressed("run.cmd", outside)).toMatchObject({
    leave: { kind: "editor", exe: cursor.exe, path: join(root, "run.cmd"), line: 0 },
  });
  // A folder a creature names is shown in Explorer.
  expect(await linkPressed("src/parts", outside)).toEqual({
    leave: { kind: "folder", path: join(root, "src", "parts") },
    done: "Opened src/parts in Explorer.",
    failed: words.noExplorer,
  });
  expect(await linkPressed("src/gone.ts:9", outside)).toBe(words.gone);
  expect(await linkPressed("../beside/secret.txt", outside)).toBe(words.outside);
  expect(await linkPressed("way-out/secret.txt:1", outside)).toBe(words.outside);
  expect(await linkPressed("file:///C:/Windows/System32/calc.exe", outside)).toBe(
    words.notAWebLink,
  );
  expect(await linkPressed("mailto:keeper@example.org", outside)).toBe(words.notAWebLink);
  // A web link needs no folder; a file does.
  expect(await linkPressed("https://example.org/a", undefined)).toEqual({
    leave: { kind: "link", href: "https://example.org/a" },
    done: "Opened example.org in your browser.",
    failed: words.noBrowser,
  });
  expect(await linkPressed("src/a.ts:3", undefined)).toBe(words.noFolder);
  expect(await linkPressed("src/a.ts:3", outsideOf(undefined).outside)).toBe(words.noFolder);
  // With no editor the file is shown selected in its folder.
  expect(await linkPressed("src/a.ts:3", outsideOf(root).outside)).toEqual({
    leave: { kind: "select", path: file },
    done: "No editor was found here, so src/a.ts is shown in its folder.",
    failed: words.noExplorer,
  });
  // A changed file that only waits for his answer may not be there yet, and says so.
  expect(await fileOut("src/new.ts", 1, outside, words.notYet)).toBe(words.notYet);
});

test("the menu behind the project's name opens its folder, and the editor he takes is the one files open in", async () => {
  const { root } = place();
  const { outside, used } = outsideOf(root, [cursor, zed]);
  expect(await placeRows(outside)).toEqual([
    { id: "folder", name: "Open folder", note: "In Explorer" },
    { id: "editor:cursor", name: "Open in Cursor", tag: "opens files" },
    { id: "editor:zed", name: "Open in Zed" },
  ]);
  expect(await placeTaken("folder", outside)).toEqual({
    leave: { kind: "folder", path: root },
    done: "Opened garden in Explorer.",
    failed: words.noExplorer,
  });
  expect(used).toEqual([]);
  expect(await placeTaken("editor:zed", outside)).toEqual({
    leave: { kind: "editor", exe: zed.exe, path: root, line: 0 },
    done: "Opened garden in Zed.",
    failed: "Zed did not start. Nothing was opened.",
  });
  expect(used).toEqual(["zed"]);
  // From now on a file press uses it, and the menu says so.
  expect(await linkPressed("src/a.ts:2", outside)).toMatchObject({
    leave: { kind: "editor", exe: zed.exe, line: 2 },
    done: "Opened src/a.ts at line 2 in Zed.",
  });
  expect((await placeRows(outside)).map(({ tag }) => tag)).toEqual([
    undefined,
    undefined,
    "opens files",
  ]);
  expect(await placeTaken("editor:windsurf", outside)).toMatch(/no longer here/);
  // One editor: its row says no more than its name. None: the folder alone.
  expect(await placeRows(outsideOf(root, [cursor]).outside)).toEqual([
    { id: "folder", name: "Open folder", note: "In Explorer" },
    { id: "editor:cursor", name: "Open in Cursor" },
  ]);
  expect((await placeRows(outsideOf(root).outside)).map(({ name }) => name)).toEqual([
    "Open folder",
  ]);
  expect(await placeRows(outsideOf(undefined).outside)).toEqual([]);
  expect(await placeTaken("folder", outsideOf(undefined).outside)).toBe(words.noFolder);
  expect(await placeTaken("folder", outsideOf(join(root, "nowhere")).outside)).toBe(
    words.projectGone,
  );
});

test("the line the window is told carries what to start and what to say of it", () => {
  const out = { done: "Opened.", failed: "Did\tnot." };
  expect(
    outFrame(4, {
      ...out,
      leave: { kind: "editor", exe: "C:\\e\\Cursor.exe", path: "C:\\w\\a.ts", line: 3 },
    }),
  ).toBe("out\t4\teditor\tC:\\e\\Cursor.exe\tC:\\w\\a.ts\t3\tOpened.\tDid not.");
  expect(outFrame(4, { ...out, leave: { kind: "folder", path: "C:\\w" } })).toBe(
    "out\t4\tfolder\t\tC:\\w\t0\tOpened.\tDid not.",
  );
  expect(outFrame(4, { ...out, leave: { kind: "select", path: "C:\\w\\a.ts" } })).toBe(
    "out\t4\tselect\t\tC:\\w\\a.ts\t0\tOpened.\tDid not.",
  );
  expect(outFrame(4, { ...out, leave: { kind: "link", href: "https://example.org/" } })).toBe(
    "out\t4\tlink\t\thttps://example.org/\t0\tOpened.\tDid not.",
  );
});

test("a changed file opens at its first changed line", () => {
  const row = (kind: string, old: number, now: number) => ({ kind, old, new: now });
  expect(firstChanged([row(" ", 4, 4), row(" ", 5, 5), row("+", 0, 6), row("+", 0, 7)])).toBe(6);
  // Lines only taken away: where they stood.
  expect(firstChanged([row(" ", 4, 4), row("-", 5, 0), row(" ", 6, 5)])).toBe(5);
  expect(firstChanged([row("-", 1, 0), row("+", 0, 1)])).toBe(1);
  expect(firstChanged([row("!", 0, 0)])).toBe(0);
  expect(firstChanged([])).toBe(0);
});

/**
 * Gives the window's act and waits for the line it brings: the reader looks at the disk before it
 * answers, which takes as long as the disk does.
 */
function asking(lines: readonly string[], give: (act: string) => void) {
  return async (kind: string, act: string) => {
    const count = () => lines.filter((line) => line.startsWith(`${kind}\t`)).length;
    const before = count();
    give(act);
    await eventually(() => expect(count()).toBe(before + 1));
    return lastOf(lines, kind);
  };
}

test("in a job of a project his presses reach the window as things to start, and the engine hears of none", async () => {
  const made = place();
  const home = fakeHome();
  const { garden } = home;
  // The job works in a folder of its own, which is not the project's.
  garden.worksIn = made.root;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const written = new Map<string, string>();
  const kept = await keptPicks("native-window.json", {
    readText: async (path) => written.get(path),
    writeText: async (path, text) => void written.set(path, text),
    async rename(from, to) {
      written.set(to, written.get(from) ?? "");
      written.delete(from);
    },
  });
  kept.keep({ project: "garden-id", projects: {} });
  const finder = editorsIn({ LOCALAPPDATA: made.local });
  const window = await openedOn(home, { kept }, undefined, undefined, { finder });
  const ask = asking(window.lines, window.receive);
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    // The head hears that this job has a folder he can open.
    expect(window.last("job").split("\t").at(-1)).toBe("1");
    const file = join(made.root, "src", "a.ts");
    const failed = "Cursor did not start. Nothing was opened.";

    expect(await ask("out", `out-link 1 ${hex("src/a.ts:3")}`)).toBe(
      [
        "out",
        1,
        "editor",
        made.cursor,
        file,
        3,
        "Opened src/a.ts at line 3 in Cursor.",
        failed,
      ].join("\t"),
    );
    expect(await ask("out", `out-link 1 ${hex("https://example.org/a b")}`)).toBe(
      `out\t1\tlink\t\thttps://example.org/a%20b\t0\tOpened example.org in your browser.\t${words.noBrowser}`,
    );
    const sent = window.lines.filter((line) => line.startsWith("out\t")).length;
    for (const [target, why] of [
      ["../beside/secret.txt", words.outside],
      ["way-out/secret.txt", words.outside],
      ["src/gone.ts:4", words.gone],
      ["\\\\server\\share\\a.ts", process.platform === "win32" ? words.network : words.gone],
      ["file:///C:/Windows/System32/calc.exe", words.notAWebLink],
      ["https://keeper:word@example.org/", words.namedLink],
    ] as const)
      expect(await ask("notice", `out-link 1 ${hex(target)}`)).toBe(`notice\t1\t${why}`);
    // Words that are no words, and an act of another turn, do nothing at all.
    await window.say("out-link 1 zz");
    await window.say(`out-link 2 ${hex("src/a.ts:3")}`);
    await Bun.sleep(40);
    expect(window.lines.filter((line) => line.startsWith("out\t")).length).toBe(sent);

    // The changed file of the side panel, at its first changed line once its lines were read.
    const revision = window.last("changes").split("\t")[2];
    expect(await ask("out", `out-change 1 ${revision} 0`)).toContain(
      `\t${file}\t0\tOpened src/a.ts in Cursor.`,
    );
    await ask("change", "change-open 1 0");
    expect(await ask("out", `out-change 1 ${revision} 0`)).toContain(
      `\t${file}\t1\tOpened src/a.ts at line 1 in Cursor.`,
    );
    for (const stale of [`${Number(revision) + 1} 0`, `${revision} 7`])
      expect(await ask("notice", `out-change 1 ${stale}`)).toBe(`notice\t1\t${words.changed}`);

    // The menu behind the project's name, and the editor he takes there.
    const menu = await ask("choices", "choose 1 place open -");
    expect(menu.split("\t").slice(0, 4)).toEqual(["choices", "1", "place", ""]);
    expect(choicesOf(menu).map(({ name, note }) => [name, note])).toEqual([
      ["Open folder", "In Explorer"],
      ["Open in Cursor", ""],
    ]);
    expect(await ask("out", "choose 1 place take 0")).toBe(
      `out\t1\tfolder\t\t${made.root}\t0\tOpened garden in Explorer.\t${words.noExplorer}`,
    );
    // A row is taken once, as it was shown.
    const before = window.lines.length;
    await window.say("choose 1 place take 1");
    await Bun.sleep(40);
    expect(window.lines.length).toBe(before);
    await ask("choices", "choose 1 place open -");
    expect(await ask("out", "choose 1 place take 1")).toBe(
      ["out", 1, "editor", made.cursor, made.root, 0, "Opened garden in Cursor.", failed].join(
        "\t",
      ),
    );
    // The editor he used is kept with the window's other picks.
    await eventually(() =>
      expect(JSON.parse(written.get("native-window.json") ?? "{}")).toMatchObject({
        editor: "cursor",
        project: "garden-id",
      }),
    );
    // What Windows' record names is looked at too, once the window has read it.
    const insiders = join(made.top, "Code - Insiders.exe");
    writeFileSync(insiders, "");
    await window.say(`out-installed ${hex(insiders)} ${hex(join(made.top, "notepad.exe"))}`);
    const more = await ask("choices", "choose 1 place open -");
    expect(choicesOf(more).map(({ name, tag }) => [name, tag])).toEqual([
      ["Open folder", ""],
      ["Open in Cursor", "opens files"],
      ["Open in VS Code Insiders", ""],
    ]);
    // None of it went to the engine: the project heard nothing but what the window reads, and
    // the home nothing that names any of it.
    const asked = ({ acts }: { acts: readonly (readonly [string, unknown])[] }) =>
      acts.map(([act]) => act).filter((act) => !act.startsWith("GET "));
    expect(asked(garden)).toEqual([]);
    expect(asked(home.home).filter((act) => /out|open|editor|place/i.test(act))).toEqual([]);
    // Nothing was written into the project.
    expect(readFileSync(file, "utf8")).toBe("one\ntwo\nthree\n");
  } finally {
    window.dispose();
  }
});

test("a creature's own conversation at home has no folder, and a window without a finder opens none", async () => {
  const made = place();
  const home = fakeHome();
  home.garden.worksIn = made.root;
  home.garden.seat({ id: "times", title: "Show the times", creature: "pip" });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  // Without what finds his editors the job's head offers nothing, and a file is refused in words.
  const bare = await openedOn(home, { kept });
  const ask = asking(bare.lines, bare.receive);
  try {
    await bare.say(`job-open 1 ${jobKey("times")}`);
    expect(bare.last("job").split("\t").at(-1)).toBe("0");
    expect(await ask("notice", `out-link 1 ${hex("src/a.ts:3")}`)).toBe(
      `notice\t1\t${words.noFolder}`,
    );
    expect(await ask("choices", "choose 1 place open -")).toBe(
      "choices\t1\tplace\tThis job has no project folder.\t0",
    );
    // A web link is no file of anyone's, and goes all the same.
    expect(await ask("out", `out-link 1 ${hex("https://example.org/")}`)).toContain(
      "\tlink\t\thttps://example.org/\t",
    );
  } finally {
    bare.dispose();
  }
  const finder = editorsIn({ LOCALAPPDATA: made.local });
  const window = await openedOn(home, { kept: heldPicks() }, undefined, undefined, { finder });
  const askHome = asking(window.lines, window.receive);
  try {
    await window.say(`job-open 1 ${jobKey("pip-home")}`);
    expect(window.last("job").split("\t").at(-1)).toBe("0");
    expect(await askHome("notice", `out-link 1 ${hex("src/a.ts:3")}`)).toBe(
      `notice\t1\t${words.noFolder}`,
    );
    expect(window.lines.some((line) => line.startsWith("out\t"))).toBe(false);
  } finally {
    window.dispose();
  }
});

test("the sample's jobs open made-up files among the temporary files, in a made-up editor", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "stead-out-sample-")));
  made.push(top);
  const work = join(top, "work");
  const lines: string[] = [];
  const channel = session(
    undefined,
    (line) => lines.push(line),
    undefined,
    undefined,
    { pace: 0 },
    undefined,
    undefined,
    { work },
  );
  const ask = asking(lines, channel.receive);
  try {
    channel.receive("refresh");
    await eventually(() => expect(lastOf(lines, "jobs")).not.toBe(""));
    const job = await ask("job", `job-open 1 ${jobKey("sample-times")}`);
    expect(job.split("\t").at(-1)).toBe("1");
    // Pip's reply names a file with its line and a page on the web.
    expect(lastOf(lines, "chat")).toContain("`src/times.ts:2`");
    expect(lastOf(lines, "chat")).toContain("](https://developer.mozilla.org/");
    const cursorExe = join(work, "programs", "cursor", "Cursor.exe");
    const file = join(work, "garden-site", "src", "times.ts");
    const opened = await ask("out", `out-link 1 ${hex("src/times.ts:2")}`);
    expect(opened.split("\t").slice(2, 7)).toEqual([
      "editor",
      cursorExe,
      file,
      "2",
      "Opened src/times.ts at line 2 in Cursor.",
    ]);
    // The file is the one the job changed, as it stands after the change; the editor is not there.
    expect(readFileSync(file, "utf8")).toContain("export function inZone");
    expect(existsSync(cursorExe)).toBe(false);
    const change = await ask("out", "out-change 1 1 0");
    expect(change).toContain(`${join(work, "garden-site", "src", "invitation.tsx")}\t`);
    expect(change).toMatch(/Opened src\/invitation\.tsx at line \d+ in Cursor\./);
    const menu = await ask("choices", "choose 1 place open -");
    expect(choicesOf(menu).map(({ name }) => name)).toEqual(["Open folder", "Open in Cursor"]);
    expect(await ask("out", "choose 1 place take 0")).toContain(
      `out\t1\tfolder\t\t${join(work, "garden-site")}\t0\tOpened garden-site in Explorer.`,
    );
    // Everything it wrote lies under the folder it was given.
    expect(file.startsWith(`${work}${sep}`)).toBe(true);
  } finally {
    channel.dispose();
  }
  // Without a folder to write in, the sample's jobs have none to open.
  const bare: string[] = [];
  const other = session(undefined, (line) => bare.push(line), undefined, undefined, { pace: 0 });
  try {
    other.receive("refresh");
    await eventually(() => expect(lastOf(bare, "jobs")).not.toBe(""));
    const job = await asking(bare, other.receive)("job", `job-open 1 ${jobKey("sample-times")}`);
    expect(job.split("\t").at(-1)).toBe("0");
  } finally {
    other.dispose();
  }
});

test("words in backticks may name a file by their shape, and most that may do not", () => {
  for (const may of [
    "src/times.ts",
    "README.md",
    "packages/desktop/",
    ".gitignore",
    "src/a.ts:3",
    "docs/my notes.md",
    "C:\\work\\garden\\a.ts",
    // Written like a file and none: the disk says so, once.
    "event.opens",
    "v1.2.3",
    "127.0.0.1:8080",
    "bun test out.test.ts",
    "and/or",
  ])
    expect([may, mayName(may)]).toEqual([may, true]);
  for (const never of [
    // Written like a file with its line, and a place on a machine or a word and a number.
    "localhost:3000",
    "foo:12",
    "event",
    "Makefile",
    "bun run check",
    " src/a.ts",
    "src/a.ts ",
    "https://example.org/a.ts",
    "mailto:keeper@example.org",
    "file:///C:/work/a.ts",
    "src/*.ts",
    "what?.ts",
    "a\tb.ts",
    "e.g.",
    "..",
    "x",
    "",
    `src/${"a".repeat(260)}.ts`,
  ])
    expect([never, mayName(never)]).toEqual([never, false]);
});

test("the names looked for are the words in backticks outside blocks of code, the newest reply's first", () => {
  const reply = [
    "I changed `src/a.ts` and `README.md`, as `event.opens` says.",
    "```ts",
    "const file = `src/never.ts`;",
    "```",
    "Then `bun run check` and `src/a.ts` again.",
    "~~~",
    "`docs/never.md`",
    "~~~",
    "A lone ` mark names nothing, nor does `` an empty pair.",
  ].join("\n");
  expect(spansIn(reply)).toEqual([
    "src/a.ts",
    "README.md",
    "event.opens",
    "bun run check",
    "src/a.ts",
    " mark names nothing, nor does ",
  ]);
  expect(namesIn(["Earlier: `old/one.ts` and `src/a.ts`.", reply])).toEqual([
    "src/a.ts",
    "README.md",
    "event.opens",
    "old/one.ts",
  ]);
  // A conversation that names more than three hundred is looked at for its newest three hundred.
  const many = Array.from({ length: 40 }, (_, reply) =>
    Array.from({ length: 10 }, (_, name) => `\`src/r${reply}-n${name}.ts\``).join(" "),
  );
  const looked = namesIn(many);
  expect(looked).toHaveLength(300);
  expect(looked[0]).toBe("src/r39-n0.ts");
  expect(looked).not.toContain("src/r9-n9.ts");
  expect(namesIn([])).toEqual([]);
});

test("a plain name is looked for once when it is said, and again only when something changed", async () => {
  const { root } = place();
  const told: (readonly string[])[] = [];
  let asked = 0;
  const names = makeNames(
    async () => {
      asked++;
      return root;
    },
    (there) => void told.push(there),
  );
  const first =
    "See `src/a.ts`, `src/parts`, `README.md` and `event.opens`; not `../beside/secret.txt`, `way-out/secret.txt`, `file:///src/a.ts`, `localhost:3000`, `127.0.0.1:8080` or `src/gone.ts:4`. It starts at `src/a.ts:3`.";
  try {
    // What is said is read a moment later, away from the saying, and its names looked for.
    names.heard(() => [first]);
    expect([asked, told]).toEqual([0, []]);
    // A file with its line is one where the file is there, and only there.
    await eventually(() => expect(told).toEqual([["src/a.ts", "src/a.ts:3", "src/parts"]]));
    expect(asked).toBe(1);
    // The same words said again, as they are with every word that follows, ask the disk nothing.
    for (let again = 0; again < 3; again++) names.heard(() => [first]);
    await Bun.sleep(200);
    expect([asked, told.length]).toEqual([1, 1]);
    // A file that came meanwhile is no name yet: nothing said that anything changed.
    writeFileSync(join(root, "README.md"), "# garden\n");
    names.heard(() => [first, "And `src/with space.ts`."]);
    await eventually(() =>
      expect(told.at(-1)).toEqual(["src/a.ts", "src/a.ts:3", "src/parts", "src/with space.ts"]),
    );
    expect(asked).toBe(2);
    // Told of a change, it looks for every name again: the one that came is there, and one that
    // went is not.
    rmSync(join(root, "src", "a.ts"));
    names.look();
    names.look();
    await eventually(() =>
      expect(told.at(-1)).toEqual(["README.md", "src/parts", "src/with space.ts"]),
    );
    expect(asked).toBe(3);
    // Looked for again with nothing new there, it tells nothing again.
    names.look();
    await eventually(() => expect(asked).toBe(4));
    await Bun.sleep(40);
    expect(told).toHaveLength(4 - 1);
    // A conversation that names nothing asks the disk nothing.
    names.heard(() => ["Done, with `bun run check`."]);
    names.look();
    await eventually(() => expect(told.at(-1)).toEqual([]));
    expect(asked).toBe(4);
  } finally {
    names.dispose();
  }
  // Once it is done with, it looks at nothing and tells nothing.
  const count = told.length;
  names.heard(() => [first]);
  names.look();
  await Bun.sleep(200);
  expect([asked, told.length]).toEqual([4, count]);
});

test("a file a creature names plainly is told to the window, and one that comes later once the next reply has ended", async () => {
  const made = place();
  const home = fakeHome();
  const { garden } = home;
  garden.worksIn = made.root;
  garden.seat({ id: "times", title: "Show the times", creature: "pip", model: "claude/opus" });
  const kept = heldPicks();
  kept.keep({ project: "garden-id", projects: {} });
  const finder = editorsIn({ LOCALAPPDATA: made.local });
  const window = await openedOn(home, { kept }, undefined, undefined, { finder });
  const ask = asking(window.lines, window.receive);
  const names = () => window.lines.filter((line) => line.startsWith("names\t"));
  try {
    await window.say(`job-open 1 ${jobKey("times")}`);
    // A conversation that names nothing tells nothing.
    await Bun.sleep(80);
    expect(names()).toEqual([]);
    garden.begins("times", "Put the times on the card");
    garden.replies(
      "times",
      "The times are in `src/a.ts` now, read from `event.opens`. I wrote it up in `NOTES.md`.",
    );
    await eventually(() => expect(names()).toEqual(["names\t1\t1\tsrc/a.ts"]));
    // The press goes the way every file press goes, and is settled again at that moment.
    const file = join(made.root, "src", "a.ts");
    expect(await ask("out", `out-link 1 ${hex("src/a.ts")}`)).toContain(
      `\t${file}\t0\tOpened src/a.ts in Cursor.`,
    );
    // The file it said it wrote comes to be: it is a press once the next reply has ended.
    writeFileSync(join(made.root, "NOTES.md"), "# Notes\n");
    await Bun.sleep(80);
    expect(names()).toHaveLength(1);
    garden.begins("times", "Thanks");
    garden.replies("times", "Glad to.");
    await eventually(() => expect(names().at(-1)).toBe("names\t1\t2\tNOTES.md\tsrc/a.ts"));
    // A name that was a file when it was drawn and is gone when pressed says so.
    rmSync(join(made.root, "NOTES.md"));
    expect(await ask("notice", `out-link 1 ${hex("NOTES.md")}`)).toBe(`notice\t1\t${words.gone}`);
    // Work that was stopped is over too: the names are looked for again, and the one that went
    // is a press no longer.
    garden.begins("times", "And the address");
    await eventually(() => expect(window.last("job").split("\t")[6]).toBe("1"));
    garden.interrupted("times");
    await eventually(() => expect(names().at(-1)).toBe("names\t1\t1\tsrc/a.ts"));
    // The engine heard of none of the looking.
    expect(garden.acts.map(([act]) => act).filter((act) => !act.startsWith("GET "))).toEqual([]);
  } finally {
    window.dispose();
  }
  // A creature's own conversation at home has no folder: nothing is looked for or told.
  const other = await openedOn(home, { kept: heldPicks() }, undefined, undefined, { finder });
  try {
    await other.say(`job-open 1 ${jobKey("pip-home")}`);
    home.home.begins("pip-home", "Where are the times?");
    home.home.replies("pip-home", "In `src/a.ts`.");
    await eventually(() => expect(other.last("chat")).toContain("`src/a.ts`"));
    await Bun.sleep(80);
    expect(other.lines.filter((line) => line.startsWith("names\t"))).toEqual([]);
  } finally {
    other.dispose();
  }
});

test("the sample's reply names one file plainly that is there, and one thing in backticks that is no file", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "stead-out-names-")));
  made.push(top);
  const lines: string[] = [];
  const channel = session(
    undefined,
    (line) => lines.push(line),
    undefined,
    undefined,
    { pace: 0 },
    undefined,
    undefined,
    { work: join(top, "work") },
  );
  try {
    channel.receive("refresh");
    await eventually(() => expect(lastOf(lines, "jobs")).not.toBe(""));
    channel.receive(`job-open 1 ${jobKey("sample-times")}`);
    await eventually(() =>
      expect(lastOf(lines, "names")).toBe("names\t1\t2\tsrc/invitation.tsx\tsrc/times.ts:2"),
    );
    // What is written like a file, with a line or without, and is none is told as none.
    for (const none of ["`event.opens`", "`localhost:3000`"])
      expect(lastOf(lines, "chat")).toContain(none);
    const opened = await asking(lines, channel.receive)(
      "out",
      `out-link 1 ${hex("src/invitation.tsx")}`,
    );
    expect(opened).toContain(
      `${join(top, "work", "garden-site", "src", "invitation.tsx")}\t0\tOpened src/invitation.tsx in Cursor.`,
    );
  } finally {
    channel.dispose();
  }
});
