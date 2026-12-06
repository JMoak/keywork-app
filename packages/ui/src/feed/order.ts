import type { FeedChange, FeedItem, FeedPage } from "@keywork-app/protocol";

export interface FeedHeld {
  readonly items: ReadonlyMap<string, FeedItem>;
  readonly folded: Readonly<Record<string, number>>;
  readonly seq: number;
}

export const nothingHeld: FeedHeld = { items: new Map(), folded: {}, seq: 0 };

// Needs you first, oldest change of state first; then the rest, newest change of state first.
export function feedOrder(items: Iterable<FeedItem>): FeedItem[] {
  const all = [...items];
  const needing = all.filter(needsHim).sort(oldestStateFirst);
  const rest = all.filter((item) => !needsHim(item)).sort(newestStateFirst);
  return [...needing, ...rest];
}

export function needsHim(item: FeedItem): boolean {
  return item.state === "needs-you" && item.putAwayAt === null;
}

// The engine ages a settled item into history twenty minutes after he has seen it; an item he
// has not seen stays. Needs you never ages.
export function onTheFeed(item: FeedItem): boolean {
  return item.putAwayAt === null;
}

export function newestFirst(items: Iterable<FeedItem>): FeedItem[] {
  return [...items].sort(newestStateFirst);
}

export function openable(item: FeedItem): boolean {
  return (item.set?.things.length ?? 0) > 0;
}

export function thingsOut(item: FeedItem): boolean {
  return item.set?.things.some((thing) => thing.standing === "out") === true;
}

export function placeKey(creature: string, directory: string): string {
  return `${creature}\n${sameFolder(directory)}`;
}

export function sameFolder(directory: string): string {
  return directory.replaceAll("\\", "/").replace(/\/+$/, "");
}

export function heldAfterPage(held: FeedHeld, page: FeedPage): FeedHeld {
  const items = new Map(held.items);
  for (const id of page.gone) items.delete(id);
  for (const item of page.items) keepNewer(items, item);
  return { items, folded: page.folded, seq: Math.max(held.seq, page.seq) };
}

// A whole read replaces what was held, keeping only what changed while it was under way.
export function heldAfterWholeRead(
  held: FeedHeld,
  pages: readonly FeedPage[],
  changedMeanwhile: ReadonlySet<string>,
): FeedHeld {
  const read = pages.reduce(heldAfterPage, nothingHeld);
  const items = new Map(read.items);
  for (const id of changedMeanwhile) {
    const item = held.items.get(id);
    if (item !== undefined) keepNewer(items, item);
  }
  return { items, folded: read.folded, seq: read.seq };
}

export function heldAfterChange(held: FeedHeld, { change, item }: FeedChange): FeedHeld {
  const seq = Math.max(held.seq, item.seq);
  if (change === "folded" || change === "dropped") {
    const items = new Map(held.items);
    items.delete(item.id);
    return { items, folded: foldedAfter(held.folded, change, item.creature ?? ""), seq };
  }
  const current = held.items.get(item.id);
  if (current !== undefined && current.seq >= item.seq) return { ...held, seq };
  return { ...held, items: new Map([...held.items, [item.id, item]]), seq };
}

function foldedAfter(
  folded: Readonly<Record<string, number>>,
  change: "folded" | "dropped",
  creature: string,
): Readonly<Record<string, number>> {
  if (change === "folded") return { ...folded, [creature]: (folded[creature] ?? 0) + 1 };
  const { [creature]: _dropped, ...rest } = folded;
  return rest;
}

function keepNewer(items: Map<string, FeedItem>, item: FeedItem): void {
  const current = items.get(item.id);
  if (current === undefined || current.seq < item.seq) items.set(item.id, item);
}

// Ties go by id, never by `seq`: `seq` rises with silent changes too, which would swap them.
function oldestStateFirst(one: FeedItem, other: FeedItem): number {
  return one.stateAt.localeCompare(other.stateAt) || byId(one, other);
}

function newestStateFirst(one: FeedItem, other: FeedItem): number {
  return other.stateAt.localeCompare(one.stateAt) || byId(one, other);
}

function byId(one: FeedItem, other: FeedItem): number {
  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}
