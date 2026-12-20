import {
  type BannerTier,
  type Decoration,
  type MonumentTier,
  monumentFor,
  type ToolTier,
} from "@keywork-app/habitat/block";
import {
  type Honour,
  type HonourKind,
  type SteadHonourKind,
  steadHonourKinds,
} from "@keywork-app/protocol";

export type Standing = "new" | "proven" | "decorated";

export type Tier = 0 | 1 | 2 | 3;

export const provenFrom = 3;
export const decoratedFrom = 7;

export interface WorldStanding {
  readonly decorations: Readonly<Record<string, Decoration>>;
  readonly tools: Readonly<Record<string, ToolTier>>;
  readonly medals: Readonly<Record<string, boolean>>;
  readonly monument: MonumentTier;
}

export function standingOf(held: number): Standing {
  return held >= decoratedFrom ? "decorated" : held >= provenFrom ? "proven" : "new";
}

export function highestTier(held: readonly Honour[], kind: HonourKind): Tier {
  const reached = Math.max(0, ...held.filter((each) => each.kind === kind).map(tierOf));
  return reached >= 3 ? 3 : reached === 2 ? 2 : reached === 1 ? 1 : 0;
}

export function decorationOf(held: readonly Honour[]): Decoration {
  const standing = standingOf(held.length);
  return {
    garland: standing !== "new",
    banner: banners[standing],
    star: standing === "decorated",
    ribbon: highestTier(held, "run"),
  };
}

export function worldStandingOf(honours: readonly Honour[]): WorldStanding {
  const held = Object.entries(byCreature(honours));
  return {
    decorations: Object.fromEntries(held.map(([slug, own]) => [slug, decorationOf(own)])),
    tools: Object.fromEntries(held.map(([slug, own]) => [slug, highestTier(own, "range")])),
    medals: Object.fromEntries(
      held.flatMap(([slug, own]) => (standingOf(own.length) === "decorated" ? [[slug, true]] : [])),
    ),
    monument: monumentFor(steadKindsIn(honours)),
  };
}

const banners: Readonly<Record<Standing, BannerTier>> = { new: 0, proven: 1, decorated: 2 };

function tierOf(honour: Honour): number {
  return honour.tier;
}

function byCreature(honours: readonly Honour[]): Record<string, Honour[]> {
  const held: Record<string, Honour[]> = {};
  for (const honour of honours) {
    if (honour.holder === null) continue;
    held[honour.holder] = [...(held[honour.holder] ?? []), honour];
  }
  return held;
}

function steadKindsIn(honours: readonly Honour[]): SteadHonourKind[] {
  return honours.flatMap((honour) =>
    honour.holder === null && isSteadKind(honour.kind) ? [honour.kind] : [],
  );
}

function isSteadKind(kind: HonourKind): kind is SteadHonourKind {
  return (steadHonourKinds as readonly string[]).includes(kind);
}
