// `@` in a message names a file of the job's own folder. The reader gathers what there is to
// name from the engine's own listing of the project, one folder at a time, and ranks it against
// what he has typed after the `@`. Nothing here reads his disk or a file's insides, and nothing
// is attached: the window writes the path into his words, and the program reads the file itself.
import type { TreeReading } from "@keywork-app/protocol";
import { clean } from "./source.ts";

/** One thing there is to name: its path from the job's folder, with forward slashes. */
export interface Entry {
  readonly path: string;
  readonly dir: boolean;
}

/** Where the files of the place he writes for are listed from. */
export interface FilesSource {
  /** What this listing is of, so that it is kept while he stays there. */
  readonly key: string;
  /** The engine's own listing of one folder of the project. */
  read(folder: string): Promise<TreeReading>;
  /**
   * The folder the job works in, where that is not the project's own: as the project's server
   * may know it. It is listed from there if the server lists it, and from the project if not.
   */
  readonly copy?: string | undefined;
}

/** How much is gathered, and how much of it is shown. */
export interface Bounds {
  readonly folders: number;
  readonly entries: number;
  readonly ms: number;
  /** How many folders are asked for at once. */
  readonly together: number;
}
export const bounds: Bounds = { folders: 400, entries: 20_000, ms: 4_000, together: 8 };
export const mostRows = 8;

export const words = {
  more: "More files than are listed here. Type more of the path.",
  none: "No file matches.",
  reading: "Reading this project's files…",
} as const;

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const depthOf = (path: string) => path.split("/").length;
/**
 * What is never listed and never gone into, whatever he types: the folder a project's history is
 * kept in, and the engine's own folder in a project, with everything in them.
 */
export const isNeverListed = (path: string) =>
  path
    .toLowerCase()
    .split("/")
    .some((part) => part === ".git" || part === ".keywork");
/** Whether a part of the path begins with a dot. */
const isDotted = (path: string) => path.startsWith(".") || path.includes("/.");
/** What he typed, as a path is written here. */
const typedPath = (typed: string) => typed.replaceAll("\\", "/");
/** Whether what he typed asks for what begins with a dot. */
export const asksForDots = (typed: string) => isDotted(typedPath(typed));

/**
 * How well one name answers what he typed, as the engine's own terminal scores it; none where it
 * does not answer at all. Both are compared in small letters. The same letters are 1000; a name
 * that begins with them is 500 and more, the more the less else it has; otherwise each letter
 * must follow in its order, and counts 10 right after the one before it and 1 anywhere else,
 * and 5 more at the name's own start or right after a hyphen; a longer name is a little less.
 */
export function score(typed: string, name: string): number | undefined {
  if (typed === name) return 1000;
  if (name.startsWith(typed)) return 500 + typed.length - name.length / 100;
  let sum = 0;
  let at = 0;
  let last: number | undefined;
  for (const letter of typed) {
    const found = name.indexOf(letter, at);
    if (found < 0) return undefined;
    sum += last !== undefined && found === last + 1 ? 10 : 1;
    if (found === 0 || name[found - 1] === "-") sum += 5;
    last = found + letter.length - 1;
    at = found + letter.length;
  }
  return sum - name.length / 100;
}

/**
 * How well a path answers what he typed after the `@`; none where it does not. Nothing typed:
 * the fewer its parts and the shorter it is, the better. Typed with a slash: the whole path is
 * scored. Typed without one: the file's own name is scored too, and counts 100 more than it
 * scores, so that a name that answers comes before a path that only holds the letters.
 */
export function mentionScore(typed: string, path: string): number | undefined {
  if (!typed) return -depthOf(path) - path.length / 1000;
  const whole = score(typed, path);
  if (typed.includes("/")) return whole;
  const name = score(typed, nameOf(path));
  if (name === undefined) return whole;
  return Math.max(name + 100, whole ?? Number.NEGATIVE_INFINITY);
}

/** A path that can be written after an `@`: letters, digits and `_ . / ~ -`, and nothing else. */
export const canBeNamed = (path: string) => /^[\p{L}\p{N}_./~-]+$/u.test(path);

/**
 * The entries that answer what he typed after the `@`, the best first: by their score downward,
 * and then the shorter path. These are the rules of the engine's own terminal, so that naming a
 * file is the same in both. A path with a part that begins with a dot is among them only when he
 * typed a dot first or after a slash, and one that cannot be written after an `@` never is.
 */
export function ranked(entries: readonly Entry[], typed: string, most = mostRows): Entry[] {
  const asked = typedPath(typed).toLowerCase();
  const dots = asksForDots(asked);
  const scored: { entry: Entry; score: number }[] = [];
  for (const entry of entries) {
    if ((!dots && isDotted(entry.path)) || !canBeNamed(entry.path)) continue;
    const found = mentionScore(asked, entry.path.toLowerCase());
    if (found !== undefined) scored.push({ entry, score: found });
  }
  const byLetters = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return scored
    .toSorted(
      (a, b) =>
        b.score - a.score ||
        a.entry.path.length - b.entry.path.length ||
        byLetters(a.entry.path, b.entry.path),
    )
    .slice(0, most)
    .map(({ entry }) => entry);
}

/** What the window shows of a match: its own name, a folder's with a slash, and where it lies. */
export interface Row {
  readonly name: string;
  readonly folder: string;
  readonly dir: boolean;
}

export interface Found {
  readonly rows: readonly Row[];
  /** What the list says in a line with no row to take. */
  readonly empty: string;
  /** What its last line says when there is more than was gathered. */
  readonly more: string;
}

export interface Files {
  /**
   * What matches now. Asking also sets the gathering going, into folders that begin with a dot
   * once he asks for those, and reads the folder he has typed the path of if it is not in yet.
   */
  find(typed: string): Found;
  /** Told whenever there is more to find than the last time. */
  onMore(listener: () => void): void;
  /** How much was gathered, for tests. */
  readonly size: () => { entries: number; folders: number; cut: boolean; gathering: boolean };
  dispose(): void;
}

/**
 * The files of one place, gathered from the engine's listing breadth first when he first asks:
 * not into folders the project ignores, into ones that begin with a dot only once he asks for
 * them, and no further than the bounds. What the project ignores is left out, except in a folder
 * he asked for by its path.
 */
export function makeFiles(
  source: FilesSource,
  limits: Bounds = bounds,
  now: () => number = Date.now,
): Files {
  const entries: Entry[] = [];
  const known = new Set<string>();
  /** The folders whose listing was asked for, each once. */
  const asked = new Set<string>();
  /** Every folder that was seen or asked for, by its letters whatever their case. */
  const folderNamed = new Map<string, string>();
  let waiting: string[] = [];
  let dotted: string[] = [];
  let base: string | undefined;
  let started = false;
  let gathering = false;
  let wantsDots = false;
  let cut = false;
  let folders = 0;
  let until = 0;
  let gone = false;
  const listeners: (() => void)[] = [];
  const more = () => {
    if (!gone) for (const listener of listeners) listener();
  };

  /** A folder as the server knows it: under the place the listing is taken from. */
  const under = (folder: string) => (base ? (folder ? `${base}/${folder}` : base) : folder);
  const read = (folder: string) => source.read(under(folder)).catch(() => "missing" as const);

  /** Takes in one folder's listing. `whole`: he asked for this folder, so nothing is left out. */
  function take(folder: string, reading: TreeReading, whole = false) {
    if (typeof reading === "string" || !Array.isArray(reading.entries)) return;
    for (const entry of reading.entries) {
      if (typeof entry?.name !== "string" || !entry.name || /[/\\]/.test(entry.name)) continue;
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (clean(path, 400) !== path || isNeverListed(path)) continue;
      const dir = entry.kind === "dir";
      if (dir && !folderNamed.has(path.toLowerCase())) folderNamed.set(path.toLowerCase(), path);
      if (entry.ignored && !whole) continue;
      if (!known.has(path)) {
        if (entries.length >= limits.entries) {
          cut = true;
          return;
        }
        known.add(path);
        entries.push({ path, dir });
      }
      // A folder is gone into in its turn; one that begins with a dot, once he asks for such.
      // What lies under a folder he asked for by its path waits for him to type more of it.
      if (!dir || whole || entry.ignored || asked.has(path)) continue;
      if (entry.hidden) dotted.push(path);
      else waiting.push(path);
    }
  }

  /** Where the listing is taken from: where the job works, if the server lists it there. */
  async function settleBase() {
    if (base !== undefined) return;
    base = "";
    if (!source.copy) return;
    const there = await source.read(source.copy).catch(() => "missing" as const);
    if (typeof there !== "string") base = source.copy.replace(/\/+$/, "");
  }

  async function gather() {
    if (gathering || gone) return;
    gathering = true;
    try {
      await settleBase();
      while (waiting.length && !gone) {
        if (folders >= limits.folders || entries.length >= limits.entries || now() > until) {
          cut = true;
          break;
        }
        const level = waiting.splice(0, Math.min(limits.together, limits.folders - folders));
        const fresh = level.filter((folder) => !asked.has(folder));
        for (const folder of fresh) asked.add(folder);
        folders += fresh.length;
        const readings = await Promise.all(fresh.map((folder) => read(folder)));
        if (gone) return;
        fresh.forEach((folder, at) => {
          take(folder, readings[at] ?? "missing");
        });
        more();
      }
    } finally {
      gathering = false;
    }
    more();
  }

  /** The folder he typed the path of is read by itself, whatever the gathering left out. */
  async function ask(folder: string) {
    await settleBase();
    if (gone || asked.has(folder)) return;
    asked.add(folder);
    take(folder, await read(folder), true);
    more();
  }

  /** The folder part of what he typed, as it is listed: by its letters, whatever their case. */
  function typedFolder(typed: string) {
    const folder = folderOf(typedPath(typed)).replace(/\/+$/, "");
    if (!folder || folder.startsWith("/") || /(^|\/)\.\.?(\/|$)|:/.test(folder)) return undefined;
    if (isNeverListed(folder)) return undefined;
    const listed = folderNamed.get(folder.toLowerCase());
    if (!listed) folderNamed.set(folder.toLowerCase(), folder);
    return listed ?? folder;
  }

  return {
    find(typed) {
      if (!started) {
        started = true;
        waiting = [""];
        until = now() + limits.ms;
        void gather();
      }
      if (asksForDots(typed) && !wantsDots) {
        wantsDots = true;
        waiting.push(...dotted);
        dotted = [];
        until = Math.max(until, now() + limits.ms);
        void gather();
      }
      const folder = typedFolder(typed);
      if (folder !== undefined && !asked.has(folder)) void ask(folder);
      const rows = ranked(entries, typed).map(({ path, dir }) => ({
        name: nameOf(path),
        folder: folderOf(path),
        dir,
      }));
      const reading = gathering || !started;
      return {
        rows,
        empty: rows.length ? "" : reading ? words.reading : words.none,
        more: cut && rows.length ? words.more : "",
      };
    },
    onMore(listener) {
      listeners.push(listener);
    },
    size: () => ({ entries: entries.length, folders, cut, gathering }),
    dispose() {
      gone = true;
    },
  };
}

/** The line that tells the window what he may take, for what he has typed after the `@`. */
export function atRowsFrame(turn: number | string, { rows, empty, more }: Found) {
  return [
    "at-rows",
    turn,
    empty,
    more,
    rows.length,
    ...rows.flatMap(({ name, folder, dir }) => [name, folder, dir ? 1 : 0]),
  ].join("\t");
}
