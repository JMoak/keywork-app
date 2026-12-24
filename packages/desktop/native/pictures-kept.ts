// The pictures of his earlier messages, kept as files beside the drafts so that the window can
// show them. The engine tells of a picture by a name and never by its bytes; the reader fetches
// each once, or keeps the draft it sent, in one folder a conversation and one file a picture. It is
// a copy and nothing more: whatever is taken away here the engine still has.
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { jobKey } from "./jobs.ts";
import {
  type ImageReference,
  type MediaType,
  mediaTypeOf,
  type Shown,
  sizeOf,
} from "./pictures.ts";

/** Under the reader's own data folder, beside the drafts: where the pictures of messages lie. */
export const keptFolderName = "native-pictures";

const extensions: Readonly<Record<MediaType, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * The only names the reader gives here, and so the only ones it ever takes away: a conversation's
 * folder is the name its job goes by in the window, and a picture's file is its id with the
 * extension of its kind. A file still being written ends in `.part`.
 */
const conversationName = /^[0-9a-f]{64}$/;
const pictureName = /^[0-9a-f]{32}\.(?:png|jpg|gif|webp)(?:\.part)?$/;

/** As much of a file as says how large its picture is. */
const headBytes = 512 * 1024;

export interface Kept {
  /** Whether anything is kept at all; a reader that was given no folder keeps nothing. */
  readonly keeps: boolean;
  /** The picture, when its file is here already. */
  held(conversation: string, picture: ImageReference): Promise<Shown | undefined>;
  /** Keeps what was fetched, if it is the picture it was fetched as. */
  keep(
    conversation: string,
    picture: ImageReference,
    bytes: Uint8Array,
  ): Promise<Shown | undefined>;
  /** Keeps a draft as the picture the engine named. The draft stays where it is. */
  adopt(conversation: string, picture: ImageReference, draft: string): Promise<Shown | undefined>;
  /**
   * Once, when the reader has first read which conversations there are: takes away the kept
   * pictures of every other one.
   */
  sweep(conversations: readonly string[]): Promise<void>;
}

/** A reader that was given no folder keeps no pictures: his messages name them and show none. */
export const noKept: Kept = {
  keeps: false,
  held: async () => undefined,
  keep: async () => undefined,
  adopt: async () => undefined,
  sweep: async () => {},
};

export function keptIn(folder: string): Kept {
  let swept = false;
  const room = (conversation: string) => join(folder, jobKey(conversation));
  const fileOf = (conversation: string, { id, mediaType }: ImageReference) =>
    join(room(conversation), `${id}.${extensions[mediaType]}`);

  async function held(conversation: string, picture: ImageReference) {
    const path = fileOf(conversation, picture);
    const file = await headOf(path).catch(() => undefined);
    // A file that is not the picture it is named as is not kept: it is fetched over.
    if (file?.size !== picture.bytes || mediaTypeOf(file.head) !== picture.mediaType) return;
    return shown(path, file.head);
  }

  async function keep(conversation: string, picture: ImageReference, bytes: Uint8Array) {
    if (bytes.length !== picture.bytes || mediaTypeOf(bytes) !== picture.mediaType) return;
    const path = fileOf(conversation, picture);
    try {
      await mkdir(room(conversation), { recursive: true });
      // Written whole beside its place and then moved there, so no half of a picture is ever shown.
      await writeFile(`${path}.part`, bytes);
      await rename(`${path}.part`, path);
      return shown(path, bytes);
    } catch {
      // Another window may have kept the same picture in the same moment.
      return held(conversation, picture);
    }
  }

  return {
    keeps: true,
    held,
    keep,
    async adopt(conversation, picture, draft) {
      const here = await held(conversation, picture);
      if (here) return here;
      const bytes = await readFile(draft).catch(() => undefined);
      return bytes && keep(conversation, picture, bytes);
    },
    async sweep(conversations) {
      if (swept) return;
      swept = true;
      const listed = new Set(conversations.map(jobKey));
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory() || !conversationName.test(entry.name)) continue;
        if (!listed.has(entry.name)) await empty(join(folder, entry.name));
      }
    },
  };
}

/**
 * Takes away the pictures in one conversation's folder, and the folder once nothing is left in it.
 * Only plain files under a name the reader gives go; a folder that holds anything else stays.
 */
async function empty(room: string) {
  const facts = await lstat(room).catch(() => undefined);
  if (!facts?.isDirectory()) return;
  const entries = await readdir(room, { withFileTypes: true }).catch(() => []);
  for (const entry of entries)
    if (entry.isFile() && pictureName.test(entry.name))
      await unlink(join(room, entry.name)).catch(noop);
  await rmdir(room).catch(noop);
}

const noop = () => {};

async function headOf(path: string) {
  const file = await open(path, "r");
  try {
    const facts = await file.stat();
    if (!facts.isFile()) throw new Error("Not a file");
    const head = Buffer.alloc(Math.min(headBytes, facts.size));
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    return { head: head.subarray(0, bytesRead), size: facts.size };
  } finally {
    await file.close();
  }
}

function shown(path: string, bytes: Uint8Array): Shown {
  return { path, ...(sizeOf(bytes) ?? { width: 0, height: 0 }) };
}

/** A picture that has no file here: it is still to be fetched, or could not be. */
export const nowhere: Shown = { path: "", width: 0, height: 0 };

/** Fetches one picture of a conversation from the engine; undefined when it has none by that name. */
export type Fetch = (picture: string) => Promise<Uint8Array | undefined>;

/**
 * The pictures of one open conversation: those at hand, and the looking for those that are not.
 * Each is looked for once while the conversation is open, on the disk and then at the engine. One
 * that cannot be had leaves its message readable and is looked for again when the job is opened
 * again, never in a loop.
 */
export function album(
  kept: Kept,
  conversation: string,
  fetch: Fetch | undefined,
  changed: () => void,
) {
  const here = new Map<string, Shown>();
  const asked = new Set<string>();

  async function find(picture: ImageReference) {
    const held = await kept.held(conversation, picture);
    if (held) return held;
    const bytes = await fetch?.(picture.id);
    return bytes && kept.keep(conversation, picture, bytes);
  }

  function want(pictures: readonly ImageReference[]) {
    const missing: ImageReference[] = [];
    for (const picture of pictures) {
      if (asked.has(picture.id)) continue;
      asked.add(picture.id);
      missing.push(picture);
    }
    if (!kept.keeps || !missing.length) return;
    const looking = missing.map(async (picture) => {
      const found = await find(picture).catch(() => undefined);
      if (found) here.set(picture.id, found);
      return found !== undefined;
    });
    void Promise.all(looking).then((found) => {
      if (found.some(Boolean)) changed();
    });
  }

  return {
    /** Where each of these pictures is, in their order; one that is not at hand has no path. */
    shown: (pictures: readonly ImageReference[]) =>
      pictures.map(({ id }) => here.get(id) ?? nowhere),
    want,
    /**
     * A draft of his is this picture: it is kept as it, and never fetched. Until the kept file is
     * there the draft itself is the picture's file, so it always has one.
     */
    async adopt(picture: ImageReference, draft: Shown) {
      asked.add(picture.id);
      if (!here.has(picture.id)) here.set(picture.id, draft);
      const found = await kept.adopt(conversation, picture, draft.path).catch(() => undefined);
      if (found) here.set(picture.id, found);
      else {
        // The draft would not do. The engine has the picture all the same.
        asked.delete(picture.id);
        want([picture]);
      }
      return found;
    },
  };
}

export type Album = ReturnType<typeof album>;
