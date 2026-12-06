import type { Stance } from "../shared/channels.ts";

export type { Stance, SteadStands } from "../shared/channels.ts";

export interface OwnWindowFacts {
  readonly handle: string;
  readonly visible: boolean;
  readonly minimized: boolean;
}

// What the stance is read from. Handles name native windows. `focused` is this app's focused
// window as Electron knows it; `foreground` is the system's foreground window, known only where a
// detector watches it and then possibly a few seconds old.
export interface StanceFacts {
  readonly consoles: readonly OwnWindowFacts[];
  readonly panes: readonly string[];
  readonly focused: string | undefined;
  readonly foreground: string | undefined;
}

export interface StanceRelay {
  now(): Stance;
  changed(): void;
  onChange(listener: (stance: Stance) => void): () => void;
}

export const unseenStance: Stance = { stands: "behind", consoleShown: false };

// The stead is in front while a console is shown and the keeper is in it or in one of its panes
// outside. Both the app's focus and, where it is watched, the system's foreground must say so:
// focus moves at once, and the foreground catches a window that took focus without coming to the
// front.
export function stanceOf(facts: StanceFacts): Stance {
  const shown = facts.consoles.filter((console) => console.visible && !console.minimized);
  const theStead = new Set([...shown.map((console) => console.handle), ...facts.panes]);
  const isTheStead = (handle: string | undefined): boolean =>
    handle !== undefined && theStead.has(handle);
  const inFront =
    shown.length > 0 &&
    isTheStead(facts.focused) &&
    (facts.foreground === undefined || isTheStead(facts.foreground));
  return { stands: inFront ? "in-front" : "behind", consoleShown: shown.length > 0 };
}

export function stanceRelay(read: () => StanceFacts): StanceRelay {
  const listeners = new Set<(stance: Stance) => void>();
  let held = stanceOf(read());
  return {
    now: () => held,
    changed: () => {
      const next = stanceOf(read());
      if (sameStance(next, held)) return;
      held = next;
      for (const listener of [...listeners]) listener(next);
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function sameStance(one: Stance, other: Stance): boolean {
  return one.stands === other.stands && one.consoleShown === other.consoleShown;
}
