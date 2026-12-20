import { createHash } from "node:crypto";
import type { FeedItem, FeedState, FileSlice } from "@keywork-app/protocol";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { feedOrder } from "../../ui/src/feed/order.ts";
import type { Snapshot } from "./source.ts";
import type { ChatLine } from "./talk.ts";
import type { Contact } from "./town.ts";

export const busySample = process.env.STEAD_NATIVE_BUSY === "1";

export function sampleSnapshot(revision: number, busy = busySample): Snapshot {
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
  const quiet: Snapshot = {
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
  if (!busy) return quiet;
  const template = quiet.items[0];
  if (!template) throw new Error("Missing sample invitation");
  return { ...quiet, items: busyItems(template) };
}

const names = [
  "Wren of the Winter Garden",
  "Moss Under the Old Oak",
  "Pip",
  "Osk",
  "Clover",
  "Juniper",
  "Ash",
  "Lark",
  "Finch",
  "Marigold",
  "Ivy",
  "Foxglove",
  "Briar",
  "Sorrel",
  "Rowan",
  "Rosemary from the Greenhouse",
];
const plots = ["North path", "Orchard", "Fern house", "Courtyard"];
export const sampleCommand =
  "bun test " +
  Array.from({ length: 12 }, (_, i) => `garden/paths/reservations-${i + 1}.test.ts`).join(" ");

export function busyCast(): Contact[] {
  return names.map((name, index) => {
    const conversation = `offline-garden-${index}`;
    const slug = `garden-${index}`;
    const history: ChatLine[] = [];
    for (let i = 0; i < (index === 0 ? 64 : 1); i++) {
      history.push(
        { role: "user", text: `How many places are left for the walk on plot ${i + 1}?` },
        {
          role: "assistant",
          text: `There are ${5 + (i % 9)} places left. I checked the bookings against the list at the gate.`,
        },
      );
    }
    return {
      name,
      conversation,
      slug,
      skin: index % creatureIds.length,
      seed: index,
      key: createHash("sha256").update(conversation).digest("hex"),
      example: {
        body: history.at(-1)?.text ?? "",
        history,
        answer: "The garden walk starts at seven. Everyone needs a free reservation.",
      },
    };
  });
}

function busyItems(base: FeedItem) {
  const states: FeedState[] = [
    "working",
    "delivered",
    "replied",
    "stopped",
    "earned",
    "delivered",
    "replied",
    "delivered",
    "delivered",
  ];
  const lines: Record<FeedState, string> = {
    "needs-you": `asks to run ${sampleCommand}`,
    working: "Checking the booking list.",
    delivered: "The garden invitation is ready.",
    replied: "The last walk leaves at seven.",
    stopped: "The booking list could not be opened.",
    earned: "First garden walk.",
  };
  const items = Array.from({ length: 145 }, (_, i): FeedItem => {
    const state = i === 0 ? "needs-you" : (states[(i - 1) % states.length] ?? "delivered");
    const settled = state !== "needs-you" && state !== "working";
    const at = new Date(Date.parse(base.at) - 60000 * i).toISOString();
    return {
      ...base,
      id: `garden-day-${i}`,
      seq: 145 - i,
      creature: names[i % names.length] ?? null,
      state,
      at,
      changedAt: at,
      stateAt: at,
      settledAt: settled ? at : null,
      line: { at, since: at, by: "creature", text: lines[state] },
      title:
        i === 0 ? "Check the garden paths" : [plots[i % 4], `walk ${i}`, lines[state]].join(" · "),
      needs: i === 0 ? { kind: "ask", callId: "garden-check", tool: "bash" } : null,
      tier: i === 0 ? "interrupt" : "log",
      stale: state === "working" && i < 25,
      files: state === "delivered" ? base.files : [],
    };
  });
  return feedOrder(items);
}
