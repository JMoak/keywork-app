import { describe, expect, it } from "vitest";
import { companionChannels } from "./channels.ts";
import { startCompanion, wordsStandForMs } from "./companion.ts";
import { fakePorts } from "./testing.ts";

async function floating() {
  const ports = fakePorts({ prefs: { enabled: true } });
  const companion = await startCompanion(ports);
  const window = ports.windows.created[0];
  if (window === undefined) throw new Error("no companion window");
  return { ports, companion, window, pet: ports.petSender() };
}

describe("talking from the companion", () => {
  it("takes the keyboard from his other work for the length of the line, with room for it, and gives it back", async () => {
    const { ports, companion, window, pet } = await floating();
    const atRest = window.getBounds().height;

    ports.ipc.emit(companionChannels.talk, pet);
    expect(window.focused).toBe(true);
    expect(window.getBounds().height).toBeGreaterThan(atRest);
    expect(window.sent.at(-1)).toEqual([companionChannels.talkOpened, undefined]);

    ports.ipc.emit(companionChannels.talkClosed, pet);
    expect(window.calls.slice(-2)).toEqual(["blur", "setFocusable:false"]);
    ports.clock.advance(wordsStandForMs);
    await companion.settle();
    expect(window.getBounds().height).toBe(atRest);
  });

  it("leaves the keyboard with the companion when it already had it, and hands his words to the console", async () => {
    const { ports, window, pet } = await floating();
    window.focus();

    ports.ipc.emit(companionChannels.talk, pet);
    ports.ipc.emit(companionChannels.say, pet, "did the tests pass?");

    expect(window.focused).toBe(true);
    expect(ports.console.sent.at(-1)).toEqual([
      companionChannels.sayRequested,
      "did the tests pass?",
    ]);
  });

  it("tells the console of a press on the creature, and opens the line only at the console's word", async () => {
    const { ports, window, pet } = await floating();

    ports.ipc.emit(companionChannels.pressCreature, pet);
    expect(ports.console.sent.at(-1)).toEqual([
      companionChannels.creaturePressed,
      { from: window.getBounds() },
    ]);
    expect(window.focused).toBe(false);

    ports.ipc.emit(companionChannels.talkLine, { id: 999 });
    expect(window.focused).toBe(false);
    ports.ipc.emit(companionChannels.talkLine, ports.console.sender);
    expect(window.focused).toBe(true);
  });
});
