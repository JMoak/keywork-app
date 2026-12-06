import type { CreatureSummary, Mood, ServedRefusal } from "@keywork-app/protocol";
import { createSignal, onCleanup } from "solid-js";
import { coatOf } from "../panes/stead/herd.ts";
import { defaultMood } from "../surfaces/feel/manner.ts";

// Who an item is from, as the feed draws it: the creature's name, the stop of the theme's ramp
// its coat is drawn in everywhere else, and the mood it is in now.
export interface FeedWho {
  readonly name: string;
  readonly hue: number;
  readonly mood: Mood;
}

export interface FeedCast {
  who(creature: string | null): FeedWho | undefined;
  reread(whoArrived?: readonly (string | null)[]): void;
}

export const castRereadAtMostEveryMs = 30_000;

export interface FeedCastSeams {
  creatures(): Promise<readonly CreatureSummary[] | ServedRefusal>;
  nameOf?(creature: string): string | undefined;
}

export function createFeedCast(seams: FeedCastSeams): FeedCast {
  const [cast, setCast] = createSignal<ReadonlyMap<string, FeedWho>>(new Map());
  let reading = false;
  let readAt = Number.NEGATIVE_INFINITY;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const strangerAmong = (arrived: readonly (string | null)[]): boolean =>
    arrived.some((creature) => creature !== null && !cast().has(creature));
  const reread = (whoArrived: readonly (string | null)[] = []): void => {
    const fresh = Date.now() - readAt < castRereadAtMostEveryMs;
    if (reading || (fresh && !strangerAmong(whoArrived))) return;
    reading = true;
    readAt = Date.now();
    void Promise.resolve()
      .then(() => seams.creatures())
      .then((listed) => {
        if (!disposed && Array.isArray(listed)) setCast(castOf(listed));
      })
      .catch(() => undefined)
      .finally(() => {
        reading = false;
      });
  };
  reread();
  return {
    who: (creature) => {
      if (creature === null) return undefined;
      const known = cast().get(creature);
      if (known !== undefined) return known;
      const name = seams.nameOf?.(creature) ?? creature;
      return { name, hue: coatOf(undefined, 0), mood: defaultMood };
    },
    reread,
  };
}

function castOf(listed: readonly CreatureSummary[]): ReadonlyMap<string, FeedWho> {
  const ranks = new Map(
    listed
      .map((creature) => creature.slug)
      .sort()
      .map((slug, rank) => [slug, rank] as const),
  );
  return new Map(
    listed.map((creature) => [
      creature.slug,
      {
        name: creature.name,
        hue: coatOf(creature, ranks.get(creature.slug) ?? 0),
        mood: creature.manner ?? creature.temperament ?? defaultMood,
      },
    ]),
  );
}
