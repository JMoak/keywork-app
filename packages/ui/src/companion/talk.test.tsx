import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { CompanionPage } from "./companion-page.tsx";
import type { CompanionPort, CompanionSnapshot } from "./port.ts";
import { frontDoorPortUnused, quietPageHost } from "./testing.ts";

const wren: CompanionSnapshot = {
  creature: { name: "Wren", slug: "wren", hueStop: 1 },
  state: "idle",
  stateLabel: "idle",
  activeThreads: 0,
  finishedUnseen: 0,
  threadId: "conversation-wren",
  tool: undefined,
  needsYou: undefined,
};

function mount(snapshot: CompanionSnapshot) {
  const calls: Array<[string, unknown]> = [];
  const record =
    (name: string) =>
    (payload?: unknown): void =>
      void calls.push([name, payload]);
  let show: ((snapshot: CompanionSnapshot) => void) | undefined;
  let openTheLine: (() => void) | undefined;
  const port: CompanionPort = {
    ...frontDoorPortUnused,
    onSnapshot: (listener) => {
      show = listener;
      return () => undefined;
    },
    onConditions: () => () => undefined,
    ready: () => undefined,
    setInteractive: () => undefined,
    sendMask: () => undefined,
    drag: () => undefined,
    dragEnd: () => undefined,
    nudge: () => undefined,
    home: () => undefined,
    openMenu: record("openMenu"),
    open: record("open"),
    answer: record("answer"),
    reportWakeups: () => undefined,
    pressCreature: record("pressCreature"),
    talk: record("talk"),
    onTalk: (listener) => {
      openTheLine = listener;
      return () => undefined;
    },
    talkClosed: record("talkClosed"),
    say: record("say"),
  };
  const view = render(() => <CompanionPage port={port} host={quietPageHost()} />);
  show?.(snapshot);
  const stage = view.container.querySelector(".kw-companion");
  if (!(stage instanceof HTMLElement)) throw new Error("no stage");
  const press = (): void => {
    fireEvent.pointerDown(stage, { button: 0, clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(stage, { button: 0, pointerId: 1 });
  };
  const named = (name: string) => calls.filter(([called]) => called === name);
  return { view, stage, press, named, openTheLine: () => openTheLine?.() };
}

afterEach(cleanup);

describe("talking to the companion's creature", () => {
  it("a press asks the console what is ready where the feed drives it, and opens the console as before where it does not", () => {
    const fed = mount({ ...wren, item: null });
    fed.press();
    expect(fed.named("pressCreature")).toHaveLength(1);
    expect(fed.named("open")).toEqual([]);
    cleanup();

    const unfed = mount(wren);
    unfed.press();
    expect(unfed.named("pressCreature")).toEqual([]);
    expect(unfed.named("open")).toEqual([["open", "conversation-wren"]]);
  });

  it("the line opens only when asked for; Enter sends what he typed and his words stand where the answer will; Escape closes it", () => {
    const { view, stage, named, openTheLine } = mount({ ...wren, item: null });
    expect(view.queryByRole("textbox")).toBeNull();

    fireEvent.keyDown(stage, { key: "t" });
    expect(named("talk")).toHaveLength(1);
    expect(view.queryByRole("textbox")).toBeNull();

    openTheLine();
    const line = view.getByRole("textbox", { name: "say to Wren" });
    fireEvent.input(line, { target: { value: "did the tests pass?" } });
    fireEvent.keyDown(line, { key: "y" });
    fireEvent.keyDown(line, { key: "Enter" });
    expect(named("say")).toEqual([["say", "did the tests pass?"]]);
    expect(named("answer")).toEqual([]);
    expect(view.queryByRole("textbox")).toBeNull();
    expect(view.getByText("Wren · did the tests pass?")).toBeTruthy();

    openTheLine();
    fireEvent.keyDown(view.getByRole("textbox"), { key: "Escape" });
    expect(view.queryByRole("textbox")).toBeNull();
    expect(named("talkClosed")).toHaveLength(1);
  });
});
