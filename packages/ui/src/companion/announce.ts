import { stateWords } from "../small-stead/companion-item.ts";
import type { CompanionItem, CompanionSnapshot } from "./port.ts";
import { bubbleShown } from "./snapshot.ts";

export interface Announcement {
  text: string;
  priority: "polite" | "assertive";
}

export function accessibleName(snapshot: CompanionSnapshot): string {
  const threads =
    snapshot.activeThreads === 1 ? "1 active thread" : `${snapshot.activeThreads} active threads`;
  return `${snapshot.creature.name}, ${snapshot.stateLabel}, ${threads}`;
}

export interface Announcer {
  next(snapshot: CompanionSnapshot): Announcement | undefined;
}

export function announcer(): Announcer {
  let previous: CompanionSnapshot | undefined;
  const announced = new Set<string>();
  return {
    next: (snapshot) => {
      const before = previous;
      previous = snapshot;
      const taking = tookTheSpotByNeed(before, snapshot);
      if (taking !== undefined) {
        const key = `need:${whoOf(snapshot)}:${taking.id}`;
        if (announced.has(key)) return undefined;
        announced.add(key);
        announced.add(porchKeyOf(snapshot));
        return { text: needsYouWords(snapshot.creature.name, taking), priority: "assertive" };
      }
      if (
        before?.state === snapshot.state &&
        before.stateLabel === snapshot.stateLabel &&
        before.needsYou?.callId === snapshot.needsYou?.callId &&
        choreKeyOf(before) === choreKeyOf(snapshot)
      ) {
        return undefined;
      }
      switch (snapshot.state) {
        case "porch": {
          const key = porchKeyOf(snapshot);
          if (announced.has(key)) return undefined;
          announced.add(key);
          return { text: needsYouText(snapshot), priority: "assertive" };
        }
        case "back":
        case "blocked":
          return { text: accessibleName(snapshot), priority: "polite" };
        default:
          return undefined;
      }
    },
  };
}

// The spot changed hands to a creature whose own item needs him: he hears its name and what it
// needs. A change he made himself, or one that relays another's item, says nothing here.
function tookTheSpotByNeed(
  before: CompanionSnapshot | undefined,
  snapshot: CompanionSnapshot,
): CompanionItem | undefined {
  const item = snapshot.item ?? undefined;
  if (before === undefined || whoOf(before) === whoOf(snapshot)) return undefined;
  return item?.needsYou === true && item.creature === snapshot.creature.slug ? item : undefined;
}

export function needsYouWords(name: string, item: CompanionItem): string {
  const about = item.title === name ? undefined : item.title.replace(`${name} · `, "");
  const said = item.line === stateWords["needs-you"] ? undefined : item.line;
  const what = [about, said].filter((part) => part !== undefined).join(", ");
  return what === "" ? `${name} needs you` : `${name} needs you: ${what}`;
}

function whoOf(snapshot: CompanionSnapshot): string {
  return snapshot.creature.slug ?? snapshot.creature.name;
}

function porchKeyOf(snapshot: CompanionSnapshot): string {
  return `porch:${snapshot.threadId ?? ""}:${snapshot.needsYou?.callId ?? ""}:${choreKeyOf(snapshot)}`;
}

function needsYouText(snapshot: CompanionSnapshot): string {
  const bubble = bubbleShown(snapshot);
  const detail = bubble === undefined ? "" : `: ${bubble.title}, ${bubble.line}`;
  return `${accessibleName(snapshot)}${detail}`;
}

function choreKeyOf(snapshot: CompanionSnapshot): string {
  const held = snapshot.heldChore;
  return held === undefined ? "" : `${held.creature}/${held.routineId}`;
}
