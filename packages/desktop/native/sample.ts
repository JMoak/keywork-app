import type { FeedItem, FileSlice } from "@keywork-app/protocol";
import { feedOrder } from "../../ui/src/feed/order.ts";
import type { Snapshot } from "./source.ts";

export function sampleSnapshot(revision: number): Snapshot {
  const stage = (revision - 1) % 3;
  const directory = "C:/Stead sample";
  const at = "2026-12-16T18:30:00.000Z";
  const invitation =
    [
      "Join the garden team this Friday.\nDoors open at 6:30 pm. The talk starts at 7 pm.\nPlease reserve a free seat before you come.",
      "Meet the garden team on Friday.\nDoors open at 6:30 pm and the talk starts at 7 pm.",
      "Meet the garden team on Friday.\nDoors open at 6:30 pm and the talk starts at 7 pm.\nA free reservation is required.",
    ][stage] ?? "";
  const notes = [
    "# Garden evening",
    "",
    "Copy checks",
    "",
    "1. Doors open at 6:30 pm.",
    "2. The talk starts at 7 pm.",
    "3. Each guest must reserve a free seat.",
    "",
    "Compare the invitation with these three details.",
    "",
    "No email has been sent.",
  ].join("\n");
  const files = new Map([
    ["invitation.md", invitation],
    ["brief.md", notes],
  ]);
  function entry(
    id: string,
    creature: string,
    title: string,
    body: string,
    paths: string[],
  ): FeedItem {
    return {
      id,
      creature,
      title,
      seq: revision,
      about: { kind: "thread" },
      state: "delivered",
      line: { at, since: at, by: "creature", text: body },
      needs: null,
      held: false,
      stale: false,
      tier: "log",
      session: null,
      project: null,
      directory,
      delivery: null,
      files: paths.map((path) => ({
        path,
        added: files.get(path)?.split("\n").length ?? 0,
        deleted: 0,
      })),
      set: null,
      at,
      stateAt: at,
      changedAt: at,
      settledAt: at,
      seenAt: null,
      openedAt: null,
      quietedAt: null,
      putAwayAt: null,
      aged: false,
    };
  }
  return {
    items: feedOrder([
      entry(
        "a",
        "Pip",
        `Garden invitation   ·   ${stage + 1} of 3`,
        "Check the door time, talk time and free reservation rule. Open the invitation to review this version.",
        ["invitation.md", "brief.md"],
      ),
      entry("b", "Moss", "Event requirements", notes, ["brief.md"]),
      entry(
        "c",
        "Osk",
        "Keyboard checks",
        "Escape closes the preview. The unsent draft stays in the editor. The cursor returns to the selected result.",
        [],
      ),
    ]),
    reader: {
      workspace: directory,
      client: {
        async session() {
          return undefined;
        },
        async file(path) {
          const text = files.get(path);
          if (text === undefined) return "missing";
          const bytes = Buffer.byteLength(text);
          return {
            path,
            text,
            bytes,
            from: 0,
            to: bytes,
            truncated: false,
            encoding: "utf-8",
          } satisfies FileSlice;
        },
      },
    },
  };
}
