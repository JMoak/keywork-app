import { createHash } from "node:crypto";
import type { ConsoleClient } from "@keywork-app/client";
import { type FeedItem, isServedRefusal } from "@keywork-app/protocol";
import { firstKit, identityCount, identityIndex } from "../../habitat/src/block/index.ts";
import { creatureIds, resolveSkinId } from "../../habitat/src/skins/index.ts";
import { stateWords } from "../../ui/src/feed/look.ts";
import { newestFirst } from "../../ui/src/feed/order.ts";

const skins: readonly string[] = creatureIds;

export type Contact = {
  name: string;
  slug: string;
  conversation: string;
  key: string;
  skin: number;
  seed?: number | undefined;
  created?: string | undefined;
  /** Only the offline sample has one: what this creature answers there. */
  example?: { answer: string };
};

export function contactBook(client: Pick<ConsoleClient, "creatures"> | undefined) {
  const sample = client ? undefined : sampleResidents();
  let last: Contact[] | undefined;
  let pending: Promise<Contact[]> | undefined;
  let refreshDue = false;
  async function load(from: Pick<ConsoleClient, "creatures">) {
    try {
      for (;;) {
        refreshDue = false;
        try {
          last = await residents(from);
          if (!refreshDue) return last;
        } catch (error) {
          last = undefined;
          if (!refreshDue) throw error;
        }
      }
    } finally {
      pending = undefined;
    }
  }
  return {
    async read(refresh = false): Promise<Contact[]> {
      if (sample) return sample;
      if (pending) {
        refreshDue ||= refresh;
        return pending;
      }
      if (last && !refresh) return last;
      if (!client) return [];
      pending = load(client);
      return pending;
    },
  };
}

export function townFrame(
  revision: number,
  people: readonly Contact[],
  items: readonly FeedItem[],
) {
  const latest = new Map<string, FeedItem>();
  for (const item of newestFirst(items.slice(0, 500))) {
    if (item.creature && !latest.has(item.creature)) latest.set(item.creature, item);
  }
  const shorts = shortNames(people.map(({ name }) => name));
  const rows = people.flatMap(({ key, name, slug, skin, seed, example }, index) => {
    const coat = identityIndex(seed ?? index, identityCount(firstKit));
    const item = latest.get(example ? name : slug);
    const short = shorts[index] ?? name;
    if (!item) return [key, name, "At home", "", skin, coat, short];
    const state = stateWords[item.state];
    const title = clean(item.title.slice(0, 230));
    return [
      key,
      name,
      state ? state.charAt(0).toUpperCase() + state.slice(1) : "At home",
      title,
      skin,
      coat,
      short,
    ];
  });
  return ["town", revision, people.length, ...rows].join("\t");
}

/**
 * The name the window's chrome shows: the first word of a creature's name, or the whole
 * name when another creature in the workspace starts with the same word.
 */
export function shortNames(names: readonly string[]) {
  const first = names.map((name) => (name.trim().split(/\s+/u)[0] ?? name).toLocaleLowerCase());
  return names.map((name, index) => {
    const word = name.trim().split(/\s+/u)[0] ?? name;
    const shared = first.some((other, at) => at !== index && other === word.toLocaleLowerCase());
    return shared || !word ? name : word;
  });
}

export function clean(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
}

async function residents(client: Pick<ConsoleClient, "creatures">) {
  const listed = await client.creatures();
  if (isServedRefusal(listed)) throw new Error("Roster unavailable");
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { slug, conversation } of listed) {
    for (const id of [`slug:${slug}`, `session:${conversation}`]) {
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
  }
  const people: Contact[] = [];
  for (const { name, slug, conversation, skin, seed, created } of listed) {
    if (
      !identifier(conversation) ||
      !identifier(slug) ||
      typeof name !== "string" ||
      duplicates.has(`slug:${slug}`) ||
      duplicates.has(`session:${conversation}`)
    )
      continue;
    const label = clean(name.slice(0, 120)).trim();
    if (label)
      people.push({
        name: label,
        slug,
        conversation,
        key: identity(slug, conversation),
        seed,
        created: Number.isFinite(Date.parse(created)) ? created : undefined,
        skin: skins.indexOf(resolveSkinId(skin, seed)),
      });
    if (people.length === 100) break;
  }
  return people;
}

function identifier(value: string | null): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !/[\\/%?#\p{Cc}\p{Cf}]/u.test(value) &&
    value !== "." &&
    value !== ".."
  );
}

function identity(slug: string, conversation: string) {
  return createHash("sha256")
    .update(JSON.stringify([slug, conversation]))
    .digest("hex");
}

export function sampleResidents(): Contact[] {
  const examples = [
    ["Pip", "Doors open at 6:30 pm. The talk starts at 7 pm. Please reserve a free seat."],
    ["Moss", "I checked the brief. Everyone needs a reservation, even though the seats are free."],
    ["Osk", "Press Esc to go back, then Ctrl+3 to write again. Your draft will be here."],
  ] as const;
  return examples.map(([name, answer], index) => {
    const slug = name.toLowerCase();
    const conversation = `offline-${slug}`;
    return {
      name,
      seed: [7, 3, 0][index],
      skin: creatureIds.indexOf(name === "Pip" ? "newfie" : name === "Moss" ? "beaver" : "folio"),
      slug,
      conversation,
      key: identity(slug, conversation),
      example: { answer },
    };
  });
}
