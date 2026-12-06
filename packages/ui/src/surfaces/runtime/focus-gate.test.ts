import { afterEach, describe, expect, it } from "vitest";
import { admitPanePage, waitingFocusIn } from "./focus-gate.ts";
import { openChild } from "./testing.ts";

const leaving: Array<() => void> = [];

afterEach(() => {
  for (const leave of leaving.splice(0).reverse()) leave();
  document.body.replaceChildren();
});

// A pane's page in a window of its own, and whether that window holds the system's keyboard.
function aPanePage() {
  const child = openChild("kw-surface:focus");
  let holds = false;
  leaving.push(admitPanePage({ page: child.document, holdsTheKeyboard: () => holds }));
  leaving.push(() => child.close());
  const field = document.createElement("textarea");
  child.document.body.append(field);
  return {
    child,
    field,
    hisAct: (): void => {
      holds = true;
      child.dispatchEvent(new Event("focus"));
    },
  };
}

describe("a pane's page asking for the keyboard", () => {
  it("is held back while its window does not hold the keyboard, as when a pane is set out", () => {
    const pane = aPanePage();
    pane.field.focus();
    expect(pane.child.document.activeElement).not.toBe(pane.field);
    expect(waitingFocusIn(pane.child.document)).toBe(pane.field);
  });

  it("is given once his own act brings the keyboard to its window", () => {
    const pane = aPanePage();
    pane.field.focus();
    pane.hisAct();
    expect(pane.child.document.activeElement).toBe(pane.field);
    expect(waitingFocusIn(pane.child.document)).toBeUndefined();
  });

  it("is given at once in a window that already holds it, and never to what has left the page", () => {
    const pane = aPanePage();
    pane.field.focus();
    pane.field.remove();
    pane.hisAct();
    expect(pane.child.document.activeElement).toBe(pane.child.document.body);
    const again = document.createElement("input");
    pane.child.document.body.append(again);
    again.focus();
    expect(pane.child.document.activeElement).toBe(again);
  });

  it("leaves the console's own page alone", () => {
    aPanePage();
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    expect(document.activeElement).toBe(field);
  });
});
