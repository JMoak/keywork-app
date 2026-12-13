import { resolvePalette, withFixedColours } from "@keywork-app/habitat/render";
import { loadSkin, resolveSkinId, skinIds } from "@keywork-app/habitat/skins";
import { expect, it } from "vitest";
import { feedItem, inState, minute } from "../feed/testing.ts";
import { keyworkNight, themeVariables } from "../theme/index.ts";
import { mixOklab } from "../theme/oklab.ts";
import { nativeFeedFrame, nativeFeedScene } from "./native-feed.ts";

const night = themeVariables(keyworkNight);
const palette = {
  read: (name: string) => night[name] ?? "",
  mix: mixOklab,
  appearance: "dark",
} as const;
const portrait = (name: string) => ({ name, skin: "beaver", seed: 1, hue: 4 });

it("keeps a pending request above later completions and treats each title as plain text", () => {
  const question = inState(
    feedItem("q", 1, { title: "Town map\nplan 1 above\u0000" }),
    "needs-you",
    2,
  );
  const completed = inState(feedItem("a", 2, { title: "Desktop tests" }), "delivered", 4);
  const hidden = feedItem("gone", 5, { title: "Put away", putAwayAt: completed.stateAt });
  const frame = nativeFeedScene([completed, hidden, question], portrait, palette);
  expect(frame).toContain("Town map plan 1 above");
  expect(frame).not.toContain("\nplan ");
  expect(frame).not.toContain("Put away");
  expect(frame.indexOf("Needs you")).toBeLessThan(frame.indexOf("Desktop tests"));
  expect(frame).toContain("Delivered");
  expect(frame).toContain("×");
});

it("fits every coat and multibyte name within a single host frame", () => {
  const items = [1, 2, 3].map((i) => feedItem(String(i), i, { title: "🍊".repeat(240) }));
  for (const skin of skinIds()) {
    const frame = nativeFeedScene(items, () => ({ ...portrait("🍋".repeat(200)), skin }), palette);
    expect(new TextEncoder().encode(frame).length).toBeLessThanOrEqual(262144);
    const commands = frame.trimEnd().split("\n").slice(1);
    expect(commands.length).toBeLessThanOrEqual(8192);
    const bad = commands.filter(
      (line) => !/^(?:fill|text) \d+ \d+ \d+ \d+ #[a-f0-9]{6}( |$)/i.test(line),
    );
    expect(bad.slice(0, 2)).toEqual([]);
  }
});

it("keeps every state within the wire limit for all three visible portraits", () => {
  for (const skin of skinIds()) {
    for (const state of [
      "working",
      "needs-you",
      "delivered",
      "stopped",
      "replied",
      "earned",
    ] as const) {
      const items = [1, 2, 3].map((n) =>
        feedItem(String(n), n, { state, title: "🍊".repeat(120) }),
      );
      const { scene } = nativeFeedFrame(
        items,
        () => ({ ...portrait("🍋".repeat(120)), skin }),
        palette,
        "1",
        0,
      );
      expect(new TextEncoder().encode(scene).length).toBeLessThanOrEqual(262144);
      expect(scene.trimEnd().split("\n").length - 1).toBeLessThanOrEqual(8192);
    }
  }
});

function hits(scene: string, protocol: 2 | 3 = 2): number[] {
  const areas = [{ left: 524, top: 0, right: 560, bottom: 36 }];
  const tokens: number[] = [];
  for (const line of scene.split("\n").filter((line) => line.startsWith("hit "))) {
    expect(line).toMatch(
      protocol === 3
        ? /^hit \d+ \d+ [1-9]\d* [1-9]\d* (?:[1-9]|1[0-8])$/
        : /^hit \d+ \d+ [1-9]\d* [1-9]\d* (?:[1-9]|1[0-3])$/,
    );
    const [, x, y, width, height, token] = line.split(" ");
    const left = Number(x);
    const top = Number(y);
    const right = left + Number(width);
    const bottom = top + Number(height);
    expect(right).toBeLessThanOrEqual(560);
    expect(bottom).toBeLessThanOrEqual(360);
    expect(
      areas.some((a) => left < a.right && right > a.left && top < a.bottom && bottom > a.top),
    ).toBe(false);
    areas.push({ left, top, right, bottom });
    expect(tokens).not.toContain(Number(token));
    tokens.push(Number(token));
  }
  return tokens;
}

it("binds hits to visible rows only and keeps IDs and untrusted commands out of the wire", () => {
  const pending = feedItem("private-request", 1, {
    state: "needs-you",
    title: "Town map\nhit 0 0 1 1 6",
  });
  const delivery = feedItem("private-delivery", 3, {
    state: "delivered",
    title: "Desktop tests",
    set: {
      by: "engine",
      out: false,
      things: [{ kind: "diff", ref: "map", setting: null, title: null, standing: "planned" }],
    },
  });
  const hidden = feedItem("history", 9, { putAwayAt: delivery.at });
  const frame = nativeFeedFrame(
    [hidden, delivery, feedItem("working", 2), pending, feedItem("old", 1)],
    portrait,
    palette,
    delivery.id,
    3,
  );
  expect(frame.offset).toBe(0);
  expect([...frame.picks]).toEqual([
    [1, pending.id],
    [2, delivery.id],
    [3, "working"],
  ]);
  expect(hits(frame.scene)).toEqual([1, 2, 8, 11, 3, 9, 12, 5]);
  expect([...frame.tools]).toEqual([
    [8, { id: delivery.id, action: "quiet" }],
    [11, { id: delivery.id, action: "putAway" }],
    [9, { id: "working", action: "quiet" }],
    [12, { id: "working", action: "putAway" }],
  ]);
  expect(frame.scene).not.toContain("private-");
  expect(frame.scene).toContain("Review");
  expect(frame.scene).toContain("Open");
  expect(frame.scene).toContain("Enter  Open");
  expect(frame.scene).toContain("1–3 of 4");
});

it("follows selection across reordering and clamps to the last live page after removal", () => {
  const tasks = Array.from({ length: 7 }, (_, index) => feedItem(String(index), index));
  const page = nativeFeedFrame(tasks, portrait, palette, undefined, 3);
  expect([...page.picks.values()]).toEqual(["3", "2", "1"]);
  expect(hits(page.scene)).toEqual([1, 7, 10, 2, 8, 11, 3, 9, 12, 4, 5]);
  const waiting = feedItem("6", 7, { state: "needs-you" });
  const last = nativeFeedFrame([waiting, ...tasks.slice(0, 6)], portrait, palette, "0", 0);
  expect(last.offset).toBe(6);
  expect(last.scene).toContain("1 earlier request");
  expect(last.scene).toContain("7 of 7");
  expect(hits(last.scene)).toEqual([1, 7, 10, 4]);
  expect(last.picks.get(1)).toBe("0");
  const moved = nativeFeedFrame(
    [feedItem("0", 10), ...tasks.slice(1)],
    portrait,
    palette,
    "0",
    last.offset,
  );
  expect(moved.offset).toBe(0);
  expect(moved.picks.get(1)).toBe("0");
  const fewer = nativeFeedFrame(tasks.slice(1), portrait, palette, "0", last.offset);
  expect(fewer.offset).toBe(3);
  expect(hits(fewer.scene)).toEqual([1, 7, 10, 2, 8, 11, 3, 9, 12, 4]);
  expect(fewer.scene).not.toContain("Esc  Back");
  const empty = nativeFeedFrame([], portrait, palette, "0", 3);
  expect(empty.offset).toBe(0);
  expect(hits(empty.scene)).toEqual([]);
  expect(empty.scene).toContain("All quiet");
});

it("keeps Undo, live tools, History, paging and dismissal separate in the busiest scene", () => {
  const items = Array.from({ length: 8 }, (_, i) => feedItem(String(i), i));
  const earlier = feedItem("history", 10, { putAwayAt: minute(10) });
  const frame = nativeFeedFrame(
    items,
    portrait,
    palette,
    "3",
    0,
    { items: [earlier], open: false, focused: false },
    "3",
  );
  expect(hits(frame.scene)).toEqual([6, 1, 7, 10, 2, 13, 8, 11, 3, 9, 12, 4, 5]);
  expect(frame.tools.get(13)).toEqual({ id: "3", action: "undoTakeIn" });
});

it("moves the focus ring to History without losing the page underneath it", () => {
  const pending = feedItem("pending", 1, { state: "needs-you" });
  const saved = [feedItem("older", 2, { putAwayAt: pending.at })];
  const frame = nativeFeedFrame([pending], portrait, palette, pending.id, 0, {
    items: saved,
    open: false,
    focused: true,
  });
  expect([...frame.picks]).toEqual([[1, "pending"]]);
  expect(hits(frame.scene)).toEqual([6, 1]);
  expect(frame.scene).toContain("History · 1");
  expect(frame.scene).toContain("Enter  History");
  expect(frame.scene).toContain("Review");
  const selection = frame.scene
    .split("\n")
    .filter((line) => line.endsWith(palette.read("--kw-selection")));
  expect(selection).toHaveLength(1);
  expect(selection[0]).toMatch(/^fill \d+ [1-9] /);
});

it("keeps stored history order, separates active requests and lets the keeper inspect a result", () => {
  const pending = feedItem("active", 4, { state: "needs-you" });
  const saved = Array.from({ length: 60 }, (_, i) =>
    feedItem(`result-${i}`, 60 - i, {
      state: i === 55 ? "needs-you" : "delivered",
      putAwayAt: pending.at,
      set:
        i === 54
          ? {
              by: "engine",
              out: false,
              things: [
                { kind: "diff", ref: "design", setting: null, title: null, standing: "planned" },
              ],
            }
          : null,
    }),
  );
  const frame = nativeFeedFrame([pending], portrait, palette, "result-54", 0, {
    items: saved,
    open: true,
    focused: false,
  });
  expect(frame.offset).toBe(54);
  expect([...frame.picks.values()]).toEqual(["result-54", "result-55", "result-56"]);
  expect(hits(frame.scene)).toEqual([6, 1, 2, 3, 4, 5]);
  expect(frame.scene).toContain("55–57 of 60");
  expect(frame.scene).toContain("Back to feed");
  expect(frame.scene).toContain("1 active request");
  expect(frame.scene).toContain("Past request");
  expect(frame.scene).toContain("Enter  Open");
  expect(frame.scene).not.toContain("Review");
  expect(frame.scene).not.toContain("Needs you");
});

it("keeps the way back to the feed when history empties while it is open", () => {
  const frame = nativeFeedFrame([], portrait, palette, undefined, 12, {
    items: [],
    open: true,
    focused: true,
  });
  expect(hits(frame.scene)).toEqual([6]);
  expect(frame.scene).toContain("No history yet");
  expect(frame.scene).toContain("Enter  Back to feed");
  expect(frame.picks.size).toBe(0);
});

const explorer = { query: "", editing: false, total: 3 };

it("uses authored timing and exact indexed colours for every live portrait within the host budget", () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (const skin of skinIds()) {
    const loaded = loadSkin(resolveSkinId(skin, 1));
    if (!loaded.ok) throw Error(skin);
    const { width, height } = loaded.skin.cell;
    const colors = withFixedColours(resolvePalette(palette, { hueStop: 4 }), loaded.skin.fixed);
    for (const [state, clip] of [
      ["working", "work"],
      ["needs-you", "wait"],
      ["delivered", "celebrate"],
      ["replied", "wave"],
      ["stopped", "sit"],
      ["earned", "celebrate"],
    ] as const) {
      const rows = [1, 2, 3].map((n) => feedItem(String(n), n, { state, title: "🍊".repeat(240) }));
      const { scene } = nativeFeedFrame(
        rows,
        (name) => ({ ...portrait(name), skin }),
        palette,
        undefined,
        0,
        undefined,
        undefined,
        true,
        explorer,
      );
      const lines = scene.trimEnd().split("\n");
      expect(lines.length - 1).toBeLessThanOrEqual(8192);
      expect(new TextEncoder().encode(scene).length).toBeLessThanOrEqual(262144);
      const cards = lines.filter((s) => s.startsWith("sprite "));
      expect(cards, skin + state).toHaveLength(3);
      cards.forEach((line, i) => {
        const [, x, y, w, h, phase, spans, inks, data] = line.split(" ");
        expect(Number(w)).toBe(width);
        expect(Number(h)).toBe(height);
        expect(Number(x)).toBeGreaterThanOrEqual(18);
        expect(Number(x) + width).toBeLessThan(108);
        expect(Number(y)).toBeGreaterThanOrEqual(85 + 77 * i);
        expect(Number(y) + height).toBeLessThan(155 + 77 * i);
        expect(Number(phase)).toBeLessThanOrEqual(65535);
        const timing = spans?.split(",").map(Number) ?? [];
        expect(timing.length).toBeGreaterThan(1);
        expect(timing.length).toBeLessThanOrEqual(12);
        if (loaded.skin.rows[clip].frames > 1)
          expect(timing.slice(0, loaded.skin.rows[clip].frames)).toEqual(loaded.skin.rows[clip].ms);
        const palette = inks?.split(",") ?? [];
        expect(palette.length).toBeLessThanOrEqual(64);
        expect(data?.length).toBe(width * height * timing.length);
        const block = (at: number) =>
          data?.slice(at * width * height, (at + 1) * width * height) ?? "";
        expect(new Set(timing.map((_, i) => block(i))).size).toBeGreaterThan(1);
        const plate = night[state === "needs-you" ? "--kw-panel-lift" : "--kw-background"];
        const expected = [...loaded.sliced.frame(clip, 0).indices].map((index) =>
          index === 0 ? plate : colors[index],
        );
        expect([...block(0)].map((digit) => palette[alphabet.indexOf(digit)])).toEqual(expected);
      });
    }
  }
});

it("binds search, history, paging, every row and the temporary undo without any overlapping targets", () => {
  const tasks = Array.from({ length: 8 }, (_, i) => feedItem(String(i), i));
  const earlier = feedItem("older", 9, { putAwayAt: minute(9) });
  const frame = nativeFeedFrame(
    tasks,
    portrait,
    palette,
    "3",
    0,
    { items: [earlier], open: false, focused: false },
    "3",
    true,
    { query: "work\nhit 0 0 1 1 18", editing: true, total: 9 },
  );
  expect(hits(frame.scene, 3)).toEqual([14, 6, 15, 16, 1, 7, 10, 2, 13, 8, 11, 3, 9, 12, 4, 5]);
  expect(frame.scene).toContain("wheel 4 5");
  expect(frame.scene).toContain("8 of 9 found");
  expect(frame.scene).toContain("Esc  Clear");
  const none = nativeFeedFrame(
    [],
    portrait,
    palette,
    undefined,
    9,
    { items: [], open: true, focused: false },
    undefined,
    true,
    { query: "snow", editing: false, total: 1 },
  );
  expect(hits(none.scene, 3)).toEqual([14, 6, 15, 16]);
  expect(none.scene).toContain("No matching updates");
  expect(none.scene).not.toContain("wheel ");
});

it("keeps long delivery paths and counts readable across inspector pages with an explicit Open", () => {
  const item = feedItem("private-id", 1, {
    title: "Winter inventory",
    state: "delivered",
    line: { at: minute(1), since: minute(1), by: "creature", text: "The order is ready." },
    files: Array.from({ length: 12 }, (_, i) => ({
      path: `shelf/${"a".repeat(110)}${i}.csv`,
      added: i,
      deleted: 1,
    })),
    set: {
      out: false,
      by: "engine",
      things: [
        {
          kind: "thread",
          setting: "private-setting",
          title: "Ledger",
          ref: "private-id",
          standing: "ready",
        },
      ],
    },
  });
  const detail = (page: number) =>
    nativeFeedFrame([item], portrait, palette, item.id, 0, undefined, undefined, true, {
      ...explorer,
      detail: { item, page },
    });
  const first = detail(0);
  expect(first.scene).toContain("Winter inventory");
  expect(first.scene).toContain(" ×\n");
  expect(first.scene).toContain("The order is ready.");
  expect(first.scene).toContain("wheel 0 5");
  expect(hits(first.scene, 3)).toEqual([17, 14, 18, 5]);
  expect(first.picks.size).toBe(0);
  expect(first.tools.size).toBe(0);
  const count = first.detailPages ?? 0;
  expect(count).toBeGreaterThan(2);
  const last = detail(count + 100);
  expect(last.scene).toBe(detail(count - 1).scene);
  expect(hits(last.scene, 3)).toEqual([17, 14, 18, 4]);
  expect(last.scene).toContain("wheel 4 0");
  const pages = Array.from({ length: count }, (_, i) => detail(i).scene).join("\n");
  expect(pages).not.toContain("private-");
  expect(pages).toContain("Ledger");
  expect(pages).toContain("ready");
  expect(pages).toContain("+11  −1");
  const paths = pages
    .split("\n")
    .filter((line) => line.startsWith("text 36 "))
    .map((line) => line.split(" ").slice(8).join(" "))
    .join("");
  expect(paths).toBe(`${item.files.map((file) => file.path).join("")}Ledger`);
});

it("keeps engine-planned conversation windows out of the delivery summary", () => {
  const item = feedItem("delivery", 1, {
    state: "delivered",
    set: {
      out: false,
      by: "engine",
      things: [
        {
          kind: "thread",
          ref: "session-id",
          title: "Thread label",
          setting: null,
          standing: "planned",
        },
        { kind: "diff", ref: "field-note.md", title: null, setting: null, standing: "planned" },
      ],
    },
  });
  const { scene } = nativeFeedFrame(
    [item],
    portrait,
    palette,
    item.id,
    0,
    undefined,
    undefined,
    true,
    {
      ...explorer,
      detail: { item, page: 0 },
    },
  );
  expect(scene).not.toContain("planned");
  expect(scene).not.toContain("Thread label");
  expect(scene).toContain("1 result");
  expect(scene).toContain("field-note.md");
  expect(scene).toContain("ready");
  expect(scene).toContain("Enter  Open");
});

it("never offers to review an archived permission request even if it still carries a set", () => {
  const item = feedItem("log", 1, {
    state: "needs-you",
    putAwayAt: minute(2),
    set: {
      out: false,
      by: "engine",
      things: [
        { kind: "file", title: "Field note", ref: "field.md", setting: null, standing: "ready" },
      ],
    },
  });
  const { scene } = nativeFeedFrame(
    [],
    portrait,
    palette,
    item.id,
    0,
    { items: [item], open: true, focused: false },
    undefined,
    true,
    { ...explorer, detail: { item, page: 0 } },
  );
  expect(hits(scene, 3)).toEqual([17, 14]);
  expect(scene).toContain("Past request");
  expect(scene).not.toContain("Review");
  expect(scene).not.toContain("Enter  Open");
});
