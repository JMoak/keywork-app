import { readFileSync } from "node:fs";
import { heldAfterChange, nothingHeld } from "../../packages/ui/src/feed/order.ts";
import { feedItem, inState } from "../../packages/ui/src/feed/testing.ts";
import { nativeFeedFrame, nativeFeedScene } from "../../packages/ui/src/small-stead/native-feed.ts";
import { mixOklab } from "../../packages/ui/src/theme/oklab.ts";

const css = readFileSync(
  new URL("../../packages/ui/src/theme/keywork-night.css", import.meta.url),
  "utf8",
);
const tokens = new Map(
  [...css.matchAll(/(--kw-[\w-]+): (#[\da-f]{6});/gi)].map((m) => [m[1], m[2]]),
);
function read(name: string) {
  const color = tokens.get(name);
  if (!color) throw new Error(`Missing color ${name}`);
  return color;
}

const rows = [
  {
    id: "notes",
    creature: "Pip",
    skin: "purl",
    title: "Release notes",
    text: "The draft is ready to read.",
    state: "delivered",
    hueStop: 2,
  },
  {
    id: "tests",
    creature: "Moss",
    skin: "beaver",
    title: "Desktop tests",
    text: "Checking that the windows reopen.",
    state: "working",
    hueStop: 5,
  },
  {
    id: "map",
    creature: "Osk",
    skin: "cairn",
    title: "Town map",
    text: "Can I save the new map to your project?",
    state: "needs-you",
    hueStop: 7,
  },
] as const;

type Item = ReturnType<typeof feedItem>;
function note(item: Item, text: string): Item {
  return { ...item, line: { text, by: "creature", at: item.stateAt, since: item.stateAt } };
}

const colors = { read, mix: mixOklab, appearance: "dark" } as const;
function portrait(slug: string) {
  const row = rows.find((entry) => entry.creature === slug);
  if (!row) throw new Error("Unknown portrait");
  return { name: slug, skin: row.skin, seed: 0, hue: row.hueStop };
}
let held = nothingHeld;
for (const [i, row] of rows.entries()) {
  const item = inState(
    feedItem(row.id, i + 1, {
      creature: row.creature,
      title: row.title,
      needs: row.state === "needs-you" ? { kind: "ask", callId: "demo", tool: "write" } : null,
    }),
    row.state,
    i + 1,
  );
  held = heldAfterChange(held, { change: "changed", item: note(item, row.text) });
}
export const first = nativeFeedScene([...held.items.values()], portrait, colors);
const tests = held.items.get("tests");
if (!tests) throw new Error("Missing tests fixture");
const complete = note(inState(tests, "delivered", 4), "All windows reopened.");
const delivered = heldAfterChange(held, { change: "changed", item: complete });
export const next = nativeFeedScene([...delivered.items.values()], portrait, colors);

export function interactiveScenes() {
  const older = feedItem("index", 0, { creature: "Pip", title: "Index the handbook" });
  const started = [...held.items.values(), older];
  const done: Item = {
    ...complete,
    set: {
      by: "engine",
      out: false,
      things: [{ kind: "diff", ref: "report", setting: null, title: null, standing: "planned" }],
    },
  };
  const finished = started.map((item) => (item.id === done.id ? done : item));
  const remaining = finished.filter((item) => item.id !== done.id);
  const filed = { ...done, putAwayAt: done.stateAt };
  const history = { items: [filed], open: false, focused: false };
  return [
    nativeFeedFrame(started, portrait, colors, undefined, 0),
    nativeFeedFrame(started, portrait, colors, done.id, 0),
    nativeFeedFrame(finished, portrait, colors, done.id, 0),
    nativeFeedFrame(finished, portrait, colors, older.id, 0),
    nativeFeedFrame(remaining, portrait, colors, "notes", 3, history),
    nativeFeedFrame(remaining, portrait, colors, filed.id, 0, { ...history, open: true }),
    nativeFeedFrame(remaining, portrait, colors, "notes", 0, history),
  ].map((frame) => frame.scene);
}
