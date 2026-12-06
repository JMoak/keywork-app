import { steadProfile } from "@keywork-app/product";
import { describe, expect, it } from "vitest";
import { type ConsoleCloseFacts, whenAConsoleCloses } from "./closing.ts";
import { quitGate } from "./windows.ts";

const stead: ConsoleCloseFacts = {
  closing: steadProfile.closing,
  leaving: false,
  lastConsole: true,
  quitsWithTheLast: true,
};

describe("closing the console", () => {
  it("hides the last console under the stead, so the app goes on behind", () => {
    expect(whenAConsoleCloses(stead)).toBe("hides");
    expect(whenAConsoleCloses({ ...stead, quitsWithTheLast: false })).toBe("hides");
  });

  it("closes a console that is not the last one, as any window closes", () => {
    expect(whenAConsoleCloses({ ...stead, lastConsole: false })).toBe("closes");
  });

  it("quits with the last console where closing is switched back to closing", () => {
    const closes: ConsoleCloseFacts = { ...stead, closing: "closes" };
    expect(whenAConsoleCloses(closes)).toBe("quits");
    expect(whenAConsoleCloses({ ...closes, quitsWithTheLast: false })).toBe("closes");
  });

  it("lets every console close once a quit is under way", async () => {
    let leaving = false;
    let quit = 0;
    const gate = quitGate({
      mayQuit: async () => true,
      stopEverything: async () => {
        leaving = true;
      },
    });
    const prevented: string[] = [];
    gate({ preventDefault: () => prevented.push("first ask") }, () => {
      quit += 1;
    });
    expect(whenAConsoleCloses({ ...stead, leaving })).toBe("hides");
    await new Promise((settled) => setTimeout(settled, 0));
    expect(quit).toBe(1);
    expect(whenAConsoleCloses({ ...stead, leaving })).toBe("closes");
  });

  it("keeps the console when the keeper declines to stop the work in flight", async () => {
    let leaving = false;
    let quit = 0;
    const gate = quitGate({
      mayQuit: async () => false,
      stopEverything: async () => {
        leaving = true;
      },
    });
    gate({ preventDefault: () => undefined }, () => {
      quit += 1;
    });
    await new Promise((settled) => setTimeout(settled, 0));
    expect(quit).toBe(0);
    expect(whenAConsoleCloses({ ...stead, leaving })).toBe("hides");
  });
});
