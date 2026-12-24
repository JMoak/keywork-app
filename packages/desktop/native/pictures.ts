// Pictures that go out with his words. The window saves each picture he pastes as a file in its
// drafts folder and names those files with the message. The reader reads them, checks them, sends
// them, and takes a draft away once its picture is kept as the engine named it. A file that fails
// a check sends nothing: the window is told one plain sentence, and the draft stays his.
import { lstat, mkdir, readdir, readFile, realpath, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { ServerRefusal } from "@keywork-app/client";

export const mediaTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type MediaType = (typeof mediaTypes)[number];

/** One picture as the engine takes it: its kind, and its bytes in base64 with no `data:` before. */
export interface PromptImage {
  readonly mediaType: MediaType;
  readonly data: string;
}

/**
 * A picture as the engine tells of one, wherever it tells of a message: in a conversation's
 * history, on its events and in its answer to a prompt. Never the bytes.
 */
export interface ImageReference {
  readonly type: "image";
  readonly mediaType: MediaType;
  /** Its size once decoded. */
  readonly bytes: number;
  /** 32 hexadecimal digits made from its content; it names a picture only with its conversation. */
  readonly id: string;
}

/** How many pictures one message takes, and how large each may be once decoded. */
export const mostPictures = 8;
export const mostBytes = 5 * 1024 * 1024;

/** Under the reader's own data folder: where the window keeps the pictures of unsent messages. */
export const draftsFolderName = "native-drafts";

/** The longest path a line may name a picture by, in hexadecimal digits. */
export const pathDigits = 2_000;

/** Why a picture did not go, as the window is told it. */
export const pictureRefusals = {
  many: "A message takes 8 pictures at most.",
  large: "That picture is larger than 5 MB.",
  kind: "That file is not a picture Stead can send.",
  elsewhere: "That picture is not among this window's drafts.",
  gone: "That picture is no longer there. Paste it again.",
  nowhere: "Pictures cannot be sent from here.",
  declined: "Stead's engine did not take the pictures. Nothing sent.",
} as const;

/** A picture where it lies: its file, and its width and height in pixels where the file says. */
export interface Shown {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

/** One draft of a message, read and checked. */
export interface DraftFile extends Shown {
  readonly mediaType: MediaType;
  /** Its size, which is what the engine will call the picture's `bytes`. */
  readonly bytes: number;
}

/** The pictures of one message, read and checked. */
export interface Pictures {
  readonly images: readonly PromptImage[];
  /** The file behind each picture, in the same order. */
  readonly files: readonly DraftFile[];
  /** Takes their files away, or only these of them: each has another file behind it by then. */
  clear(only?: readonly string[]): Promise<void>;
}

export interface Drafts {
  /** The folder the window saves a pasted picture in, made if it is not there; empty for none. */
  folder(): Promise<string>;
  /**
   * Reads the files a message names: what to send, or one sentence why none of it is sent. A file
   * the window named badly comes as undefined.
   */
  read(paths: readonly (string | undefined)[]): Promise<Pictures | string>;
  /** When the reader starts: takes away the drafts nobody sent for seven days. */
  sweep(now?: number): Promise<void>;
}

/** A reader that was given no folder keeps no drafts, and sends no pictures. */
export const noDrafts: Drafts = {
  folder: async () => "",
  read: async (paths) => (paths.length ? pictureRefusals.nowhere : nothing),
  sweep: async () => {},
};

const nothing: Pictures = { images: [], files: [], clear: async () => {} };

/** How long a draft may lie unsent before the reader takes it away at its next start. */
export const draftsLastMs = 7 * 24 * 3_600_000;

/**
 * A draft's own name: letters, digits, dots, dashes and underscores, 80 at most, beginning and
 * ending with a letter or a digit. What kind of picture it is, its first bytes say, never its name.
 */
const draftName = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,78}[A-Za-z0-9])?$/;

export function draftsIn(folder: string): Drafts {
  /** The file itself, wherever a link might lead: it must lie in the folder and nowhere under it. */
  async function draftAt(path: string | undefined) {
    if (!path || !isAbsolute(path) || !draftName.test(basename(path)))
      return pictureRefusals.elsewhere;
    const [home, file] = await Promise.all([whole(folder), whole(path)]);
    if (!home || !file) return pictureRefusals.gone;
    return samePath(dirname(file), home) ? { file } : pictureRefusals.elsewhere;
  }

  async function picture(path: string | undefined) {
    const found = await draftAt(path);
    if (typeof found === "string") return found;
    const { file } = found;
    try {
      const facts = await lstat(file);
      if (!facts.isFile()) return pictureRefusals.kind;
      if (facts.size > mostBytes) return pictureRefusals.large;
      const bytes = await readFile(file);
      // It may have grown since it was measured.
      if (bytes.length > mostBytes) return pictureRefusals.large;
      const mediaType = mediaTypeOf(bytes);
      if (!mediaType) return pictureRefusals.kind;
      const size = sizeOf(bytes) ?? { width: 0, height: 0 };
      return {
        draft: { path: file, mediaType, bytes: bytes.length, ...size },
        image: { mediaType, data: bytes.toString("base64") },
      };
    } catch {
      return pictureRefusals.gone;
    }
  }

  return {
    async folder() {
      await mkdir(folder, { recursive: true });
      return folder;
    },
    async read(paths) {
      if (paths.length > mostPictures) return pictureRefusals.many;
      const read = [];
      for (const path of paths) {
        const one = await picture(path);
        if (typeof one === "string") return one;
        read.push(one);
      }
      const files = read.map(({ draft }) => draft);
      const own = new Set(files.map(({ path }) => path));
      return {
        images: read.map(({ image }) => image),
        files,
        async clear(only = [...own]) {
          // Only what this message read and checked is ever taken away.
          const going = [...new Set(only)].filter((path) => own.has(path));
          await Promise.all(going.map((path) => unlink(path).catch(noop)));
        },
      };
    },
    async sweep(now = Date.now()) {
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        // Nothing but a plain file that lies in the folder under a name a draft may have.
        if (!entry.isFile() || !draftName.test(entry.name)) continue;
        const path = join(folder, entry.name);
        const facts = await lstat(path).catch(() => undefined);
        if (facts?.isFile() && now - facts.mtimeMs > draftsLastMs) await unlink(path).catch(noop);
      }
    },
  };
}

const noop = () => {};

function whole(path: string) {
  return realpath(path).catch(() => undefined);
}

function samePath(one: string, other: string) {
  return process.platform === "win32" ? one.toLowerCase() === other.toLowerCase() : one === other;
}

/** What kind of picture these bytes begin as; undefined for anything else. */
export function mediaTypeOf(bytes: Uint8Array): MediaType | undefined {
  const begins = (at: number, ...head: number[]) => head.every((byte, i) => bytes[at + i] === byte);
  const says = (at: number, word: string) => begins(at, ...Buffer.from(word, "latin1"));
  if (begins(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (begins(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (says(0, "GIF87a") || says(0, "GIF89a")) return "image/gif";
  if (says(0, "RIFF") && says(8, "WEBP")) return "image/webp";
  return undefined;
}

/** A picture's width and height in pixels, as its first bytes say; undefined when they do not. */
export function sizeOf(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sized = (width: number, height: number) =>
    width > 0 && height > 0 ? { width, height } : undefined;
  try {
    switch (mediaTypeOf(bytes)) {
      case "image/png":
        return sized(view.getUint32(16), view.getUint32(20));
      case "image/gif":
        return sized(view.getUint16(6, true), view.getUint16(8, true));
      case "image/webp":
        return sized(...webpSize(view));
      case "image/jpeg":
        return sized(...jpegSize(view));
    }
  } catch {
    // It ends before its own head does.
  }
  return undefined;
}

/** WebP says its size in one of three ways, by the kind of its first chunk. */
function webpSize(view: DataView): [width: number, height: number] {
  const kind = String.fromCharCode(...[12, 13, 14, 15].map((at) => view.getUint8(at)));
  const three = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  if (kind === "VP8X") return [1 + three(24), 1 + three(27)];
  if (kind === "VP8 ")
    return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
  if (kind !== "VP8L") return [0, 0];
  const bits = view.getUint32(21, true);
  return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
}

/** JPEG says its size in the head of its frame, which stands after whatever else it carries. */
function jpegSize(view: DataView): [width: number, height: number] {
  for (let at = 2; at + 9 <= view.byteLength; ) {
    if (view.getUint8(at) !== 0xff) break;
    const mark = view.getUint8(at + 1);
    const frames = mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark);
    if (frames) return [view.getUint16(at + 7), view.getUint16(at + 5)];
    // A filling byte, or a mark that carries nothing; every other says how long it is.
    if (mark === 0xff) at += 1;
    else if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd9)) at += 2;
    else at += 2 + view.getUint16(at + 2);
  }
  return [0, 0];
}

/** The pictures a list names, as the engine gives them; whatever else the list holds is left out. */
export function referencesIn(value: unknown): ImageReference[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((one: unknown): ImageReference[] => {
    if (typeof one !== "object" || one === null) return [];
    const { type, mediaType, bytes, id } = one as Readonly<Record<string, unknown>>;
    const kind = mediaTypes.find((known) => known === mediaType);
    if (type !== "image" || !kind || typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id))
      return [];
    if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > mostBytes)
      return [];
    return [{ type, mediaType: kind, bytes, id }];
  });
}

/** A picture's path as a line carries it: UTF-8 in lower-case hexadecimal digits. */
export function picturePath(hex: string): string | undefined {
  if (!hex || hex.length > pathDigits || hex.length % 2 || /[^0-9a-f]/.test(hex)) return;
  try {
    const path = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex"));
    if (path.trim() && !/\p{Cc}/u.test(path)) return path;
  } catch {
    return;
  }
}

/** Whether a request's `images` are what the engine takes: at most eight, each whole and no more. */
export function arePictures(value: unknown): value is readonly PromptImage[] {
  return Array.isArray(value) && value.length <= mostPictures && value.every(isPicture);
}

function isPicture(value: unknown) {
  if (typeof value !== "object" || value === null) return false;
  const { mediaType, data } = value as Readonly<Record<string, unknown>>;
  if (Object.keys(value).length !== 2 || !mediaTypes.some((type) => type === mediaType))
    return false;
  const size = typeof data === "string" ? decodedBytes(data) : undefined;
  return size !== undefined && size > 0 && size <= mostBytes;
}

/** How many bytes a base64 text holds; undefined when it is not base64. */
function decodedBytes(data: string) {
  if (data.length % 4 || data.length > Math.ceil(mostBytes / 3) * 4) return undefined;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return undefined;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

/**
 * Why the engine took no pictures, when its answer says that it took nothing: its own sentence
 * where it gives the reason he can act on (the model takes no pictures), else a plain one.
 */
export function whyNoPictures(error: unknown): string | undefined {
  if (!(error instanceof ServerRefusal) || ![400, 413, 415, 422].includes(error.status))
    return undefined;
  const said = error.message
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .trim()
    .slice(0, 400);
  if (error.status !== 422 || !said) return pictureRefusals.declined;
  return /[.?!]$/.test(said) ? said : `${said}.`;
}

/** "1 picture", "2 pictures": what stands beside his name on words that pictures ride with. */
export function pictureWords(count: number) {
  return count === 1 ? "1 picture" : `${count} pictures`;
}
