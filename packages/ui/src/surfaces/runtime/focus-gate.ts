import type { Detach, Realm } from "./realm.ts";

// Chromium lets a focus asked for in a page of a window the console opened bring that window to
// the front of the screen, over whatever the keeper is working in. So a pane's page never takes
// the keyboard by itself: a focus asked for in it while its window does not hold the system's
// keyboard waits, and is given once the window holds it, which only his own act brings about (he
// goes to the pane, or opened the conversation in it). The console's own page is not held back.

export interface PanePage {
  readonly page: Document;
  holdsTheKeyboard?(): boolean;
}

export function gateFocusIn(realm: Realm): void {
  for (const kind of [realm.HTMLElement, realm.SVGElement]) {
    const prototype = kind?.prototype;
    if (prototype === undefined || gated.has(prototype)) continue;
    const given = prototype.focus;
    if (typeof given !== "function") continue;
    gated.add(prototype);
    originals.set(prototype, given);
    prototype.focus = function heldBack(this: HTMLElement | SVGElement, options?: FocusOptions) {
      const page = pages.get(this.ownerDocument);
      if (page === undefined || page.holdsTheKeyboard()) return given.call(this, options);
      page.waiting = { element: this, options };
    };
  }
}

export function admitPanePage({ page, holdsTheKeyboard }: PanePage): Detach {
  const realm = page.defaultView;
  if (realm === null) return () => undefined;
  gateFocusIn(realm as Realm);
  const admitted: Admitted = {
    holdsTheKeyboard: holdsTheKeyboard ?? (() => page.hasFocus()),
    waiting: undefined,
  };
  pages.set(page, admitted);
  const giveWhatWaited = (): void => {
    const waited = admitted.waiting;
    admitted.waiting = undefined;
    if (waited === undefined || !waited.element.isConnected) return;
    if (waited.element.ownerDocument !== page || !restsOnThePage(page)) return;
    focusOf(waited.element)?.call(waited.element, waited.options);
  };
  realm.addEventListener("focus", giveWhatWaited);
  return () => {
    realm.removeEventListener("focus", giveWhatWaited);
    if (pages.get(page) === admitted) pages.delete(page);
  };
}

export function waitingFocusIn(page: Document): Element | undefined {
  return pages.get(page)?.waiting?.element;
}

interface Waiting {
  readonly element: HTMLElement | SVGElement;
  readonly options: FocusOptions | undefined;
}

interface Admitted {
  readonly holdsTheKeyboard: () => boolean;
  waiting: Waiting | undefined;
}

type Focus = (this: HTMLElement | SVGElement, options?: FocusOptions) => void;

const gated = new WeakSet<object>();
const originals = new WeakMap<object, Focus>();
const pages = new WeakMap<Document, Admitted>();

function focusOf(element: HTMLElement | SVGElement): Focus | undefined {
  for (let prototype = Object.getPrototypeOf(element); prototype !== null; ) {
    const given = originals.get(prototype);
    if (given !== undefined) return given;
    prototype = Object.getPrototypeOf(prototype);
  }
  return undefined;
}

function restsOnThePage(page: Document): boolean {
  const focused = page.activeElement;
  return focused === null || focused === page.body;
}
