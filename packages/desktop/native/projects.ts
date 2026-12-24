// Where a new job goes and how it starts there: in a project, whose server must run before the home
// can hand it work, or with the creature at home, in the conversation it always has.
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { CreatureProjectRefusal } from "@keywork-app/client";
import type { JobProject } from "@keywork-app/protocol";
import { folderChoice } from "./desk.ts";
import { noProject, type Taken } from "./kept.ts";
import type { Choice } from "./picks.ts";
import type { PromptImage } from "./pictures.ts";
import type { ProjectServers } from "./servers.ts";
import { NotOpened, type SetupClient } from "./source.ts";
import type { Contact } from "./town.ts";

export type Place = Pick<JobProject, "project" | "name" | "root">;

/** The rows of the project picker: every project, none at all, and a folder of his. */
export function projectChoices(
  places: readonly Place[],
  chosen: (Omit<Place, "project"> & Partial<Place>) | undefined,
): Choice[] {
  const folder = chosen && !chosen.project ? [chosen] : [];
  return [
    // A folder that is not a project yet stands there as the one he came with.
    ...folder.map(({ name, root }) => ({ id: root, name, note: root, chosen: true })),
    ...places.map(({ project, name, root }) => ({
      id: project,
      name,
      note: root,
      chosen: project === chosen?.project,
    })),
    { id: noProject, name: "No project", note: "Stays with the creature at home", chosen: !chosen },
    { id: folderChoice, name: "Choose a folder…" },
  ];
}

export function isSameFolder(one: string, other: string) {
  const plain = (path: string) => {
    const folder = path.replaceAll("\\", "/").replace(/\/+$/, "");
    return /^([a-z]:|\/\/)/i.test(folder) ? folder.toLowerCase() : folder;
  };
  return plain(one) === plain(other);
}

type Words = Pick<Taken, "effort" | "mode"> & { readonly model?: string | undefined };

/** A sentence of the engine's about why it did not do what he asked. */
export class Refused extends Error {}

/**
 * Makes a folder he chose a project of the creature. Choosing it is his word that Stead may work
 * there, so it is trusted and bound without another question.
 */
export async function settleFolder(
  root: string,
  { slug }: Pick<Contact, "slug">,
  servers: ProjectServers,
  home: SetupClient,
): Promise<Place> {
  let server = await servers.reach(root);
  const trust = await server.setup.trustWorkspace();
  if ("refused" in trust) throw new Refused(trust.message);
  if (trust.reopens) server = await servers.again(root);
  const { identity, name, anchor } = await server.client.workspace();
  await home.bindCreatureProject(slug, identity);
  return { project: identity, name: name || basename(anchor.root), root: anchor.root };
}

/**
 * Hands work to a project. The same words sent again after a lost answer, with the same pictures,
 * start nothing twice.
 */
export function projectStarter(servers: ProjectServers, home: SetupClient) {
  let sent: { readonly asked: string; readonly requestId: string } | undefined;
  return async (
    { slug }: Pick<Contact, "slug">,
    place: Place,
    text: string,
    words: Words,
    images: readonly PromptImage[] = [],
  ) => {
    const asked = JSON.stringify([slug, place.project, text, words, images.map(digest)]);
    if (sent?.asked !== asked) sent = { asked, requestId: crypto.randomUUID() };
    const { requestId } = sent;
    try {
      await servers.reach(place.root);
      await home.bindCreatureProject(slug, place.project);
      const started = await home.startCreatureProjectThread(slug, place.project, {
        ...{ requestId, text },
        ...(images.length && { images }),
        ...(words.model && { model: words.model }),
        ...(words.effort && { effort: words.effort }),
        ...(words.mode && { mode: words.mode }),
      });
      sent = undefined;
      return started.session.session;
    } catch (error) {
      if (error instanceof CreatureProjectRefusal && error.status < 500) sent = undefined;
      throw error;
    }
  };
}

/** What went wrong, in the engine's words where it said any. */
export function whyNot(error: unknown, otherwise: string) {
  if (error instanceof NotOpened) return sentence(error.lines.join(": "));
  if (error instanceof CreatureProjectRefusal || error instanceof Refused)
    return sentence(error.message);
  return otherwise;
}

function digest({ mediaType, data }: PromptImage) {
  return createHash("sha256").update(mediaType).update(data).digest("hex");
}

function sentence(words: string) {
  const said = words.trim();
  return /[.?!]$/.test(said) ? said : `${said}.`;
}
