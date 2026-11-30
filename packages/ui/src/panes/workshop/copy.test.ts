import { describe, expect, it } from "vitest";
import {
  costWord,
  filesLines,
  limitationLines,
  movedLine,
  moveQuestion,
  moveToward,
  raisedWord,
  refusalEntryLine,
} from "./copy.ts";
import { refusalWords } from "./sealing.ts";
import { bareHostLimitation, unconfinedLimitation } from "./testing.ts";

describe("the workshop's words", () => {
  it("says what the engine names as missing in the keeper's words, then why it is not sealed", () => {
    expect(limitationLines([bareHostLimitation, unconfinedLimitation], "not sealed: why")).toEqual([
      "its commands run directly on this computer and can reach any address",
      "nothing holds its commands to its own folder",
      "not sealed: why",
    ]);
    expect(
      limitationLines(
        [
          "the microVM rests about 30 seconds after its last command and wakes for the next one; nothing left running inside survives a rest",
        ],
        undefined,
      ),
    ).toEqual([
      "it rests when its turn is done, about 30 seconds after its last command, and wakes for the next; nothing left running inside outlasts a rest",
    ]);
    expect(limitationLines(["a limitation the app has no words for"], undefined)).toEqual([
      "a limitation the app has no words for",
    ]);
  });

  it("says what a sealed workshop holds of the folder from access and code, never the node's builder sentence, and the seal's own refusals plainly", () => {
    const sealed = { substrate: "sbx" as const, workdir: "/home/agent/workspace", filesChord: "f" };
    const reach = (
      access: "shared" | "working-copy",
      unshared?: { code: "share-home" | "share-state"; words: string },
    ) => ({
      access,
      path: "C:\\work\\app",
      returns:
        "the node's sentence for builders: the airlock and pushed branches are not built yet",
      unshared: unshared ?? null,
    });
    expect(filesLines({ ...sealed, reach: reach("shared"), browsing: false })).toEqual([
      "C:\\work\\app",
      "shared in place: it works on the files in app, and nothing else on this computer is in its reach",
      "f opens it in your file browser",
    ]);
    expect(
      filesLines({
        ...sealed,
        reach: reach("working-copy", { code: "share-state", words: "the engine's words" }),
        browsing: false,
      }),
    ).toEqual([
      "/home/agent/workspace inside the sealed workshop",
      "it starts empty, on a disk of its own",
      "f lists what is in it",
    ]);
    expect(movedLine("kit", reach("shared"))).toBe(
      "kit works in a sealed workshop now, on the same files in app; nothing else on this computer is in its reach",
    );
    expect(movedLine("kit", reach("working-copy", { code: "share-home", words: "x" }))).toBe(
      "kit works in a sealed workshop now · it starts empty: your home folder is never shared with a workshop",
    );
    const from = (path: string) => ({ access: "direct" as const, path, returns: "in place" });
    expect(moveQuestion("kit", moveToward(from("C:\\work\\app")))).toBe(
      "move kit into a sealed workshop? it goes on working on the files in app, and nothing else on this computer stays in its reach",
    );
    expect(moveQuestion("kit", moveToward(from("C:\\Users\\k\\.keywork\\home")))).toBe(
      "move kit into a sealed workshop? it starts on a disk of its own, with nothing of this computer shared in until you give it a project; kit's files here stay where they are",
    );
    expect(moveToward(from("C:\\"))).toEqual({ kind: "empty", code: "share-root" });
    expect(
      limitationLines(
        [
          "the workspace C:\\work\\app is shared in place: the creature can change or delete anything in it and read every file in it, .env files included; .git, .stead stay read-only to it",
        ],
        undefined,
      ),
    ).toEqual([
      "it can change or delete anything in app and read every file there, .env files too · its .git is read-only to it: it cannot commit; its changes are yours to commit · .stead stays read-only to it",
    ]);
    expect(
      refusalWords({
        code: "sbx-selfcheck-failed",
        installed: "0.55.0",
        qualified: "0.54.1",
        check: "POST refused",
        error:
          "sbx 0.55.0 is newer than 0.54.1 and failed this machine's check of the seal (POST refused)",
      }),
    ).toBe(
      "Docker Sandboxes 0.55.0 failed this computer's check of its seal (POST refused) · 0.54.1 is known to pass it",
    );
    expect(
      refusalWords({ code: "agent-open", error: "the keeper's SSH agent could not be closed" }),
    ).toBe(
      "the SSH keys on this computer could still be reached from inside its workshop, so it is not called sealed and did not start",
    );
    expect(refusalWords({ code: "unhealthy", health: "unresponsive", error: "x" })).toBe(
      "its workshop does not answer, even after it was stopped and woken again",
    );
    expect(
      refusalEntryLine("11:50", "sbx", {
        at: "2026-11-05T11:50:00.000Z",
        operation: "seal",
        refused: "forbidden",
        error:
          "removed a rule Stead did not write: allow api.example.com:443, added through an sbx approval outside Stead's gate",
      }),
    ).toBe(
      "11:50 · put right · a network rule added outside this app was taken away: allow api.example.com:443",
    );
  });

  it("prices in USD with two decimals and never rounds a cost to nothing", () => {
    expect(costWord(undefined)).toBe("unknown");
    expect(costWord(0)).toBe("0.00 USD");
    expect(costWord(4_000_000)).toBe("under 0.01 USD");
    expect(costWord(420_000_000)).toBe("0.42 USD");
  });

  it("dates the raising in the house's own clock", () => {
    expect(raisedWord("2026-11-05T09:00:00.000Z", 0)).toBe("2026-11-05 09:00");
    expect(raisedWord("2026-11-05T23:30:00.000Z", 60)).toBe("2026-11-06 00:30");
    expect(raisedWord("not a date", 0)).toBe("an unknown time");
  });
});
