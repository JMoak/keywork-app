// What leaves the window: a file to his editor, a folder to Explorer or to the editor, a web link
// to his browser. The reader settles what may leave, because it knows the job's own folder; the
// window starts it, because it is the one in front when he presses. Nothing here starts a program,
// and none of it reaches the engine.
import { realpath, stat } from "node:fs/promises";
import * as paths from "node:path";
import type { Choice } from "./picks.ts";
import { clean } from "./source.ts";

/** An editor found on this machine. */
export interface Editor {
  readonly id: string;
  /** As he knows it. */
  readonly name: string;
  /** Its own program, whole. */
  readonly exe: string;
}

/** What the desk knows of a job that decides what may leave the window from it. */
export interface Outside {
  /** Whether the job has a folder of its own that he can open. */
  readonly has: boolean;
  /** What he knows that folder by: the project's name. */
  readonly name: string;
  /** The job's own folder: what its files are named against, and what nothing may lie outside. */
  folder(): Promise<string | undefined>;
  editors(): Promise<readonly Editor[]>;
  /** The editor he last opened something in from the window, by its id. */
  last(): string | undefined;
  used(editor: string): void;
}

/** One thing for the window to start. */
export type Leave =
  | { readonly kind: "editor"; readonly exe: string; readonly path: string; readonly line: number }
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "select"; readonly path: string }
  | { readonly kind: "link"; readonly href: string };

/** What to start, and what to tell him once it started, or did not. */
export interface Out {
  readonly leave: Leave;
  readonly done: string;
  readonly failed: string;
}

/** What was settled: something to start, or in words why nothing is. */
export type Settled = Out | string;

export const words = {
  noFolder: "This job has no project folder. Nothing was opened.",
  projectGone: "This project's folder is no longer there.",
  gone: "That file is no longer there.",
  notYet: "That file is not there yet. It waits for your answer.",
  outside: "That path is outside this project. Nothing was opened.",
  network: "That path is on the network. Nothing was opened.",
  notAFile: "That is not a file of this project. Nothing was opened.",
  unspeakable: "That path has characters that cannot be handed on. Nothing was opened.",
  notAWebLink: "Only web links are opened from here. Nothing was opened.",
  namedLink: "That link carries a name or a password. Nothing was opened.",
  longLink: "That link is too long to open from here.",
  changed: "The list of files changed. Press again.",
  noExplorer: "Explorer did not start. Nothing was opened.",
  noBrowser: "Your browser did not open that link.",
} as const;

interface Known {
  readonly id: string;
  readonly name: string;
  /** Its program's own file name, which is also how the window knows what arguments it takes. */
  readonly file: string;
  /** Its folder under the usual install places: his own programs, and everyone's. */
  readonly folder: string;
}

/** The editors looked for, in the order a file press prefers them until he has used one. */
export const knownEditors: readonly Known[] = [
  { id: "cursor", name: "Cursor", file: "Cursor.exe", folder: "cursor" },
  { id: "code", name: "VS Code", file: "Code.exe", folder: "Microsoft VS Code" },
  {
    id: "code-insiders",
    name: "VS Code Insiders",
    file: "Code - Insiders.exe",
    folder: "Microsoft VS Code Insiders",
  },
  { id: "windsurf", name: "Windsurf", file: "Windsurf.exe", folder: "Windsurf" },
  { id: "zed", name: "Zed", file: "Zed.exe", folder: "Zed" },
];

export interface Finder {
  /** What Windows' own record of installed programs names, as the window read it. */
  installed(found: readonly string[]): void;
  find(): Promise<Editor[]>;
}

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Finds the editors: each in its usual install place under his own programs and under everyone's,
 * and wherever Windows' record of installed programs says it is. One counts only where its own
 * program is a plain file on this machine's own disks.
 */
export function editorsIn(
  environment: Environment,
  platform: NodeJS.Platform = process.platform,
  isFile: (path: string) => Promise<boolean> = plainFile,
): Finder {
  let told: readonly string[] = [];
  const usual = (known: Known) =>
    [
      environment.LOCALAPPDATA && paths.join(environment.LOCALAPPDATA, "Programs"),
      environment.ProgramFiles,
    ].flatMap((place) => (place ? [paths.join(place, known.folder, known.file)] : []));
  const named = (known: Known) =>
    told.filter((path) => fileName(path).toLowerCase() === known.file.toLowerCase());
  return {
    installed(found) {
      told = found.slice(0, 64);
    },
    async find() {
      const found: Editor[] = [];
      for (const known of knownEditors) {
        for (const exe of [...usual(known), ...named(known)]) {
          if (!isLocal(exe, platform) || clean(exe, 1_000) !== exe || !(await isFile(exe)))
            continue;
          found.push({ id: known.id, name: known.name, exe });
          break;
        }
      }
      return found;
    },
  };
}

async function plainFile(path: string) {
  return (await stat(path).catch(() => undefined))?.isFile() ?? false;
}

/** The last part of a path, whichever way its slashes lean. */
function fileName(path: string) {
  return path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1);
}

/** A whole path on one of this machine's own disks: no network place, no device, no stream. */
export function isLocal(path: string, platform: NodeJS.Platform = process.platform) {
  if (platform !== "win32") return path.startsWith("/") && !path.startsWith("//");
  return /^[a-z]:[\\/]/i.test(path) && !path.slice(2).includes(":");
}

/** The editor a file press uses: the one he used last from the window, else the first found. */
export function preferred(editors: readonly Editor[], last: string | undefined) {
  return editors.find(({ id }) => id === last) ?? editors[0];
}

/** A file as a creature named it: its path, and the line where it said one (else 0). */
export function named(target: string): { path: string; line: number } {
  const anchor = /#L(\d{1,7})(?:C\d{1,7})?(?:-L?\d{1,7}(?:C\d{1,7})?)?$/i.exec(target);
  if (anchor) return { path: target.slice(0, anchor.index), line: Number(anchor[1]) };
  // `src/a.ts:3`, `src/a.ts:3:7`, and as a search prints it, `src/a.ts:3:`. A drive's own colon
  // is no line's.
  const colon = /^(.+?):(\d{1,7})(?::\d{1,7})?:?$/.exec(target);
  if (colon?.[1] && !/^[a-z]$/i.test(colon[1])) return { path: colon[1], line: Number(colon[2]) };
  return { path: target, line: 0 };
}

// A device's name stays one with spaces after it and with anything after a dot.
const devices = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(\.[^\\/]*)?$/i;

/** Why a path as written is never opened, whatever lies there; undefined where it may be looked at. */
export function refusedAsWritten(path: string, platform: NodeJS.Platform = process.platform) {
  if (!path.trim() || path.includes("\0")) return words.notAFile;
  // `file:` and every other address is no file of the project. A drive's letter is one character.
  if (/^[a-z][a-z0-9+.-]+:/i.test(path)) return words.notAFile;
  if (platform !== "win32") return undefined;
  if (/^[\\/]{2}[.?][\\/]/.test(path)) return words.notAFile;
  if (/^[\\/]{2}/.test(path)) return words.network;
  // A drive without a folder after it means wherever that drive last stood.
  if (/^[a-z]:(?![\\/])/i.test(path)) return words.notAFile;
  if (path.slice(2).includes(":")) return words.notAFile;
  if (path.split(/[\\/]/).some((part) => devices.test(part.trim()))) return words.notAFile;
  return undefined;
}

type Found =
  | { readonly path: string; readonly shown: string; readonly folder: boolean }
  | { readonly refused: string };

/**
 * A path a job named, settled against the job's own folder: taken from there, its links and
 * junctions followed, and kept only where what is really there is a plain file or a folder inside
 * that folder, on this machine's own disks.
 */
export async function settle(root: string | undefined, target: string): Promise<Found> {
  const from = await rooted(root);
  return "refused" in from ? from : settleFrom(from.base, target);
}

/** The job's own folder as it really is, where it is one on this machine's own disks. */
async function rooted(root: string | undefined): Promise<{ base: string } | { refused: string }> {
  if (!root) return { refused: words.noFolder };
  const base = await realpath(root).catch(() => undefined);
  if (!base || !(await stat(base).catch(() => undefined))?.isDirectory())
    return { refused: words.projectGone };
  return isLocal(base) ? { base } : { refused: words.network };
}

async function settleFrom(base: string, target: string): Promise<Found> {
  let first: Found | undefined;
  for (const candidate of asWritten(target)) {
    const found = await settleOne(base, candidate);
    if ("path" in found) return found;
    first ??= found;
  }
  return first ?? { refused: words.notAFile };
}

/** The ways a creature's words may mean a file: as they stand, and as a link writes them. */
function asWritten(target: string): string[] {
  const tries = [target];
  if (target.includes("%")) {
    try {
      tries.push(decodeURIComponent(target));
    } catch {
      // Not a link's way of writing: only as it stands.
    }
  }
  // A path from the project's top, written with a slash before it.
  for (const one of [...tries]) if (/^[\\/][^\\/]/.test(one)) tries.push(one.slice(1));
  return [...new Set(tries)];
}

async function settleOne(base: string, candidate: string): Promise<Found> {
  const refused = refusedAsWritten(candidate);
  if (refused) return { refused };
  const whole = paths.resolve(base, candidate);
  const real = await realpath(whole).catch(() => undefined);
  if (!real) return { refused: isInside(base, whole) ? words.gone : words.outside };
  if (!isLocal(real))
    return { refused: /^[\\/]{2}[^.?]/.test(real) ? words.network : words.notAFile };
  if (!isInside(base, real)) return { refused: words.outside };
  const what = await stat(real).catch(() => undefined);
  if (!what) return { refused: words.gone };
  if (!what.isFile() && !what.isDirectory()) return { refused: words.notAFile };
  if (clean(real, 1_000) !== real) return { refused: words.unspeakable };
  const shown = paths.relative(base, real).replaceAll("\\", "/");
  return { path: real, shown, folder: what.isDirectory() };
}

function isInside(base: string, path: string) {
  const from = paths.relative(base, path);
  return from !== ".." && !from.startsWith(`..${paths.sep}`) && !paths.isAbsolute(from);
}

/** A link as a browser may be handed it: the parser's own writing of it, or why not. */
export function webLink(target: string): { href: string; host: string } | { refused: string } {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { refused: words.notAWebLink };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { refused: words.notAWebLink };
  if (!url.hostname) return { refused: words.notAWebLink };
  if (url.username || url.password) return { refused: words.namedLink };
  if (url.href.length > 2_000 || clean(url.href, 2_000) !== url.href)
    return { refused: words.longLink };
  return { href: url.href, host: url.host };
}

/**
 * Whether a creature's link is an address and no file: anything with a scheme of its own. A bare
 * file with its line, `notes.md:12`, is written the same way and is a file.
 */
export function isAddress(target: string) {
  const written = target.trim();
  return /^[a-z][a-z0-9+.-]+:/i.test(written) && !/^[^:]+:\d{1,7}(?::\d{1,7})?:?$/.test(written);
}

const failedBy = (editor: Editor) => `${editor.name} did not start. Nothing was opened.`;

/** A link in a reply was pressed: a web link goes to his browser, a file of the job to his editor. */
export async function linkPressed(target: string, outside: Outside | undefined): Promise<Settled> {
  if (isAddress(target)) {
    const link = webLink(target.trim());
    if ("refused" in link) return link.refused;
    return {
      leave: { kind: "link", href: link.href },
      done: `Opened ${link.host} in your browser.`,
      failed: words.noBrowser,
    };
  }
  const { path, line } = named(target.trim());
  return fileOut(path, line, outside);
}

/** A file of the job, opened in his editor at a line; shown in its folder where he has no editor. */
export async function fileOut(
  path: string,
  line: number,
  outside: Outside | undefined,
  missing: string = words.gone,
): Promise<Settled> {
  if (!outside?.has) return words.noFolder;
  const found = await settle(await outside.folder(), path);
  if ("refused" in found) return found.refused === words.gone ? missing : found.refused;
  if (found.folder) {
    const shown = found.shown || outside.name;
    return {
      leave: { kind: "folder", path: found.path },
      done: `Opened ${shown} in Explorer.`,
      failed: words.noExplorer,
    };
  }
  const editor = preferred(await outside.editors(), outside.last());
  if (!editor)
    return {
      leave: { kind: "select", path: found.path },
      done: `No editor was found here, so ${found.shown} is shown in its folder.`,
      failed: words.noExplorer,
    };
  const at = line > 0 ? ` at line ${line}` : "";
  return {
    leave: { kind: "editor", exe: editor.exe, path: found.path, line },
    done: `Opened ${found.shown}${at} in ${editor.name}.`,
    failed: failedBy(editor),
  };
}

const inExplorer = "folder";
const inEditor = "editor:";

/** The menu behind the project's name: its folder in Explorer, and in each editor found. */
export async function placeRows(outside: Outside | undefined): Promise<Choice[]> {
  if (!outside?.has) return [];
  const editors = await outside.editors();
  const usual = preferred(editors, outside.last())?.id;
  return [
    { id: inExplorer, name: "Open folder", note: "In Explorer" },
    ...editors.map(({ id, name }) => ({
      id: `${inEditor}${id}`,
      name: `Open in ${name}`,
      // With more than one, the one a file press uses says so.
      ...(editors.length > 1 && id === usual && { tag: "opens files" }),
    })),
  ];
}

/** A row of that menu was taken. An editor he opens the folder in is the one files open in next. */
export async function placeTaken(id: string, outside: Outside | undefined): Promise<Settled> {
  if (!outside?.has) return words.noFolder;
  const found = await settle(await outside.folder(), ".");
  if ("refused" in found) return found.refused;
  if (!found.folder) return words.projectGone;
  if (id === inExplorer)
    return {
      leave: { kind: "folder", path: found.path },
      done: `Opened ${outside.name} in Explorer.`,
      failed: words.noExplorer,
    };
  const editor = (await outside.editors()).find((one) => `${inEditor}${one.id}` === id);
  if (!editor) return "That editor is no longer here. Nothing was opened.";
  outside.used(editor.id);
  return {
    leave: { kind: "editor", exe: editor.exe, path: found.path, line: 0 },
    done: `Opened ${outside.name} in ${editor.name}.`,
    failed: failedBy(editor),
  };
}

/** The line that tells the window what to start. */
export function outFrame(turn: number, { leave, done, failed }: Out) {
  const fields =
    leave.kind === "editor"
      ? [leave.exe, leave.path, leave.line]
      : ["", leave.kind === "link" ? leave.href : leave.path, 0];
  return ["out", turn, leave.kind, ...fields, clean(done, 400), clean(failed, 400)].join("\t");
}

/** The first line of a file that a job changed, from the rows the side panel shows of it. */
export function firstChanged(
  rows: readonly { readonly kind: string; readonly old: number; readonly new: number }[],
) {
  let last = 0;
  for (const row of rows) {
    if (row.kind === "+") return row.new;
    // Lines only taken away: where they stood, which is after the last line that stayed.
    if (row.kind === "-") return last + 1;
    if (row.kind === " ") last = row.new;
  }
  return 0;
}

/** The most names of one conversation that are looked for, and the longest a name may be. */
const mostNames = 300;
const longestName = 260;

/**
 * Whether words in backticks may name a file or a folder: the cheap test, before the disk is
 * asked. They have no space at their ends, are no address, and have a slash in them or a dot and
 * a few letters at their end. Most that pass are no file; the disk says which are.
 */
export function mayName(written: string) {
  if (written.length < 2 || written.length > longestName || written !== written.trim())
    return false;
  if (/[\p{Cc}*?"<>|]/u.test(written) || written.includes("://") || isAddress(written))
    return false;
  const { path } = named(written);
  return /[\\/]/.test(path) || /\.[\w-]{1,12}$/.test(path);
}

/** The words in backticks of what a creature wrote, outside its blocks of code, in their order. */
export function spansIn(text: string): string[] {
  const spans: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced) for (const [, span] of line.matchAll(/`([^`]+)`/g)) spans.push(span ?? "");
  }
  return spans;
}

/** The names to look for in a conversation's replies: each once, the newest reply's first. */
export function namesIn(replies: readonly string[]): string[] {
  const names = new Set<string>();
  for (const reply of replies.toReversed())
    for (const span of spansIn(reply)) {
      if (names.size >= mostNames) return [...names];
      if (mayName(span)) names.add(span);
    }
  return [...names];
}

export interface Names {
  /**
   * The conversation as it stands now. It is read a moment later, and only names never looked
   * for since the last change are looked for: words that were already there cost nothing.
   */
  heard(replies: () => readonly string[]): void;
  /** Something changed on the disk, or may have: every name is looked for again, each once. */
  look(): void;
  dispose(): void;
}

/** How long new words wait before they are read for names, and how long a change waits. */
const readsAfterMs = 120;
const looksAfterMs = 20;

/**
 * Finds which of the plain names in a conversation's replies are files or folders of the job's own
 * folder, by the same rules as a press, away from anything that is drawn. A name is looked for
 * once, and again only when it is told that something changed (a reply or the work ended, the
 * job's changes are others), never by the clock. It tells the names that are there whenever they
 * are others than before.
 */
export function makeNames(
  folder: () => Promise<string | undefined>,
  tell: (there: readonly string[]) => void,
): Names {
  let replies: () => readonly string[] = () => [];
  let soon: { at: number; timer: ReturnType<typeof setTimeout> } | undefined;
  /** Whether each name was there when it was last looked for. */
  const known = new Map<string, boolean>();
  /** A change came since the last look: what is known is known no more. */
  let stale = false;
  let looking = false;
  let again = false;
  let gone = false;
  let told = "";

  async function look() {
    if (looking) {
      again = true;
      return;
    }
    looking = true;
    try {
      do {
        again = false;
        if (stale) known.clear();
        stale = false;
        const wanted = namesIn(replies());
        const unknown = wanted.filter((name) => !known.has(name));
        const from = unknown.length ? await rooted(await folder()) : undefined;
        for (const name of unknown) {
          if (gone) return;
          const found =
            from && "base" in from ? await settleFrom(from.base, named(name).path) : undefined;
          known.set(name, found !== undefined && "path" in found);
        }
        if (gone) return;
        const there = wanted
          .filter((name) => known.get(name) && clean(name, longestName) === name)
          .sort();
        if (there.join("\t") !== told) {
          told = there.join("\t");
          tell(there);
        }
      } while (again);
    } catch {
      // A folder that cannot be read names nothing.
    } finally {
      looking = false;
    }
  }

  /** Looks in a moment, so that what is said together is all in; the sooner of two wins. */
  function inMs(wait: number) {
    const at = Date.now() + wait;
    if (gone || (soon && soon.at <= at)) return;
    clearTimeout(soon?.timer);
    const timer = setTimeout(() => {
      soon = undefined;
      if (!gone) void look();
    }, wait);
    soon = { at, timer };
  }

  return {
    heard(now) {
      replies = now;
      inMs(readsAfterMs);
    },
    look() {
      stale = true;
      inMs(looksAfterMs);
    },
    dispose() {
      gone = true;
      clearTimeout(soon?.timer);
    },
  };
}

/** The line that tells the window which plain names in the replies are files of the job. */
export function namesFrame(turn: number, there: readonly string[]) {
  return ["names", turn, there.length, ...there].join("\t");
}
