import type { PoseName } from "@keywork-app/habitat";
import { createRenderer, type PaletteSource, resolvePalette } from "@keywork-app/habitat/render";
import { loadSkin, resolveSkinId } from "@keywork-app/habitat/skins";
import type { FeedItem, FeedState } from "@keywork-app/protocol";
import { feedOrder, needsHim, onTheFeed, openable, thingsOut } from "../feed/order.ts";

import { detailLines, linesPerDetail, resultThings } from "./native-feed-detail.ts";
import { nativeSprite } from "./native-sprite.ts";

interface Portrait {
  name: string;
  skin: string | undefined;
  seed: number | undefined;
  hue: number;
}

const states: Record<FeedState, readonly [string, string]> = {
  "needs-you": ["!   Needs you", "--kw-ramp-8"],
  working: ["···   Working", "--kw-ramp-3"],
  delivered: ["✓   Delivered", "--kw-success"],
  replied: ["↳   Replied", "--kw-accent"],
  earned: ["★   Earned", "--kw-success"],
  stopped: ["■   Stopped", "--kw-error"],
};

const portraits: Record<FeedState, PoseName> = {
  "needs-you": "wait",
  working: "work",
  delivered: "celebrate",
  replied: "wave",
  earned: "celebrate",
  stopped: "sit",
};

interface RowTool {
  readonly id: string;
  readonly action: "quiet" | "unquiet" | "putAway" | "undoTakeIn";
}

export function hasResult(item: FeedItem): boolean {
  return item.state === "delivered" || item.state === "replied";
}

export interface NativeExplorer {
  readonly workspace?: boolean;
  readonly town?: boolean;
  readonly query: string;
  readonly editing: boolean;
  readonly total: number;
  readonly detail?: { readonly item: FeedItem; readonly page: number } | undefined;
}

export const feedSearchToken = 15;
export const feedClearToken = 16;
export const feedBackToken = 17;
export const feedOpenToken = 18;
export const feedTownToken = 24;

interface NativeFeedFrame {
  readonly detailPages?: number;
  readonly tools: ReadonlyMap<number, RowTool>;
  readonly scene: string;
  readonly picks: ReadonlyMap<number, string>;
  readonly offset: number;
}

interface NativeFeedHistory {
  readonly items: readonly FeedItem[];
  readonly open: boolean;
  readonly focused: boolean;
}

export const nativeFeedPageSize = 3;
export const feedCommandsToken = 14;

export function nativeFeedFrame(
  items: readonly FeedItem[],
  portrait: (slug: string) => Portrait,
  colors: PaletteSource,
  selected: string | undefined,
  offset: number,
  history?: NativeFeedHistory,
  undoable?: string,
  commands = false,
  explorer?: NativeExplorer,
): NativeFeedFrame {
  const fold = history?.open || history?.items.length ? history : undefined;
  const rows = fold?.open ? fold.items : feedOrder(items.filter(onTheFeed));
  const cursor = fold?.focused ? -1 : rows.findIndex((row) => row.id === selected);
  const start = pageStart(rows.length, cursor < 0 ? offset : cursor);
  const page = rows.slice(start, start + nativeFeedPageSize);
  const picks = new Map<number, string>();
  const tools = new Map<number, RowTool>();
  const picture = feedPicture(colors, explorer !== undefined);
  const end = start + page.length;
  const requests = (fold?.open ? items : rows.slice(0, start)).filter(needsHim).length;
  if (explorer?.detail) {
    const { item, page } = explorer.detail;
    const detailPages = inspect(picture, item, page, portrait, commands);
    return { scene: picture.scene(), picks, tools, offset: start, detailPages };
  }
  const count = explorer?.query
    ? `${rows.length} of ${explorer.total} found`
    : countOf(start, end, rows.length);
  drawHeader(picture, count, requests, fold, commands, explorer?.town);
  if (explorer) searchStrip(picture, explorer);
  if (page.length === 0) {
    if (explorer?.query) noMatches(picture);
    else quiet(picture, fold?.open);
  }
  page.forEach((item, index) => {
    const y = explorer ? 83 + 77 * index : 51 + 87 * index;
    const token = index + 1;
    const archived = fold?.open === true;
    const controls = !archived && !needsHim(item);
    const undo = controls && undoable === item.id;
    const width = undo ? 278 : controls ? 360 : 532;
    drawRow(
      picture,
      item,
      portrait,
      y,
      start + index === cursor,
      archived,
      width,
      explorer?.workspace && hasResult(item),
    );
    picture.hit(14, y, width, explorer ? 73 : 83, token);
    if (controls) drawTools(picture, tools, item, index, y, undo);
    picks.set(token, item.id);
  });
  if (page.length || fold?.focused || explorer) {
    const hint = explorer
      ? exploreKeys(explorer, rows[cursor], fold, undoable)
      : keysFor(rows[cursor], fold, undoable);
    drawFooter(picture, hint, start > 0, end < rows.length);
  }
  return { scene: picture.scene(), picks, tools, offset: start };
}

function searchStrip(picture: FeedPicture, explorer: NativeExplorer): void {
  const { fill, text, hit, colors, mid, ink, edge } = picture;
  const accent = colors.read("--kw-accent");
  const width = explorer.query ? 454 : 532;
  const tone = explorer.editing ? accent : mid;
  fill(14, 45, width, 33, colors.read("--kw-panel"));
  fill(14, 76, width, 2, explorer.editing ? accent : edge);
  fill(26, 54, 9, 2, tone);
  fill(24, 56, 2, 7, tone);
  fill(35, 56, 2, 7, tone);
  fill(26, 63, 9, 2, tone);
  fill(35, 64, 3, 3, tone);
  fill(37, 66, 3, 3, tone);
  const value = [...explorer.query];
  const shown = value.length > 36 ? `…${value.slice(-35).join("")}` : explorer.query;
  text(
    50,
    49,
    width - 110,
    15,
    400,
    explorer.query ? ink : mid,
    shown || "Find a creature, task or file",
  );
  text(width - 58, 50, 66, 13, 600, tone, explorer.editing ? "Editing" : "Ctrl+F");
  hit(14, 45, width, 33, feedSearchToken);
  if (explorer.query) {
    text(486, 49, 58, 15, 600, accent, "Clear");
    hit(470, 45, 76, 33, feedClearToken);
  }
}

function noMatches({ text, ink, mid }: FeedPicture): void {
  text(34, 145, 490, 21, 600, ink, "No matching updates");
  text(34, 181, 490, 16, 400, mid, "Try a shorter name or clear the search.");
}

function inspect(
  picture: FeedPicture,
  item: FeedItem,
  requested: number,
  portrait: (slug: string) => Portrait,
  commands: boolean,
): number {
  const { text, fill, hit, colors, ink, mid, face } = picture;
  const accent = colors.read("--kw-accent");
  const plate = colors.read("--kw-panel-lift");
  const archive = item.putAwayAt !== null;
  const pastAsk = archive && item.state === "needs-you";
  const canOpen = !pastAsk && openable(item);
  const results = resultThings(item);
  const lines = detailLines(item, results);
  const pages = Math.max(1, Math.ceil(lines.length / linesPerDetail));
  const page = Math.max(0, Math.min(pages - 1, Math.trunc(requested)));
  text(24, 9, 104, 18, 600, accent, "‹  Back");
  hit(14, 5, 108, 38, feedBackToken);
  text(535, 4, 22, 20, 400, mid, "×");
  if (commands) drawCommands(picture);
  text(259, 12, 128, 14, 400, mid, pages > 1 ? `Page ${page + 1} of ${pages}` : "Details");
  if (canOpen) {
    fill(397, 7, 119, 35, accent);
    text(414, 12, 96, 15, 600, picture.ground, actionOf(item, true, archive));
    hit(397, 7, 119, 35, feedOpenToken);
  }
  fill(14, 49, 532, 74, plate);
  const who = item.creature === null ? undefined : portrait(item.creature);
  const [word, tone] = states[item.state];
  face(who, 86, plate, archive || item.stale ? "idle" : portraits[item.state]);
  text(109, 55, 276, 20, 600, ink, who?.name ?? "Activity");
  text(398, 58, 140, 15, 600, pastAsk ? mid : colors.read(tone), pastAsk ? "Past request" : word);
  const summary = [
    archive ? "History" : undefined,
    item.about.kind,
    item.files.length
      ? `${item.files.length} ${item.files.length === 1 ? "file" : "files"}`
      : undefined,
    results.length ? `${results.length} ${results.length === 1 ? "result" : "results"}` : undefined,
  ];
  text(109, 87, 423, 14, 400, mid, summary.filter(Boolean).join("   ·   "));
  lines.slice(page * linesPerDetail, (page + 1) * linesPerDetail).forEach((line, at) => {
    const y = 129 + 26 * at;
    const result = line.kind === "file" || line.kind === "thing";
    const title = line.kind === "title";
    if (result && line.aside) fill(25, y + 5, 3, 16, accent);
    text(
      result ? 36 : 25,
      y,
      line.aside ? 375 : 508,
      title ? 18 : 15,
      title ? 600 : 400,
      line.kind === "status" ? accent : line.kind === "body" ? mid : ink,
      line.text,
    );
    if (line.aside) text(419, y, 116, 14, 600, accent, line.aside);
  });
  drawFooter(
    picture,
    [
      "Esc  Back",
      pages > 1 ? "↑ ↓  Read" : undefined,
      canOpen
        ? needsHim(item)
          ? "Enter  Review"
          : thingsOut(item)
            ? "Enter  Toggle"
            : "Enter  Open"
        : undefined,
    ]
      .filter(Boolean)
      .join("    "),
    page > 0,
    page + 1 < pages,
  );
  return pages;
}

function exploreKeys(
  explorer: NativeExplorer,
  current: FeedItem | undefined,
  fold: NativeFeedHistory | undefined,
  undoable?: string,
): string {
  if (explorer.editing) return "Enter  Show results    Esc  Clear";
  if (fold?.focused) return keysFor(undefined, fold, undefined);
  if (!current)
    return explorer.town
      ? "F6  Feed    ↑ ↓  Move    /  Find    Alt+T  Town"
      : "F6  Focus feed    ↑ ↓  Move    /  Find";
  const hint = [explorer.workspace && hasResult(current) ? "Enter  Preview" : "Enter  Inspect"];
  if (!fold?.open && !needsHim(current)) {
    hint.push(current.quietedAt ? "Q  Unquiet" : "Q  Quiet", "X  Put away");
    if (undoable === current.id) hint.push("U  Undo");
  }
  return hint.join("    ");
}

function drawCommands({ fill, text, hit, colors }: FeedPicture): void {
  fill(132, 8, 104, 34, colors.read("--kw-panel-lift"));
  text(143, 12, 89, 15, 600, colors.read("--kw-accent"), "Commands");
  hit(130, 6, 108, 38, feedCommandsToken);
}

function drawHeader(
  picture: FeedPicture,
  count: string,
  requests: number,
  fold: NativeFeedHistory | undefined,
  commands: boolean,
  town = false,
): void {
  const { text, fill, colors, hit, ink, mid, dim } = picture;
  text(24, 7, 102, 23, 600, ink, fold?.open ? "History" : "The feed");
  if (commands) drawCommands(picture);
  if (town) {
    fill(242, 8, 70, 34, colors.read("--kw-panel-lift"));
    text(257, 12, 54, 15, 600, colors.read("--kw-accent"), "Town");
    hit(240, 6, 74, 38, feedTownToken);
    const digits = fold ? count.replace(/ updates?$| found$/u, "").replace(" of ", "/") : count;
    text(321, requests ? 1 : 12, fold ? 74 : 198, fold ? 13 : 14, 400, dim, digits);
    if (requests > 0)
      text(
        321,
        21,
        fold ? 74 : 198,
        13,
        600,
        colors.read(states["needs-you"][1]),
        fold ? `!  ${requests}` : `${requests} earlier ${requests === 1 ? "request" : "requests"}`,
      );
  } else if (requests > 0) {
    const kind = fold?.open ? "active" : "earlier";
    const label = `${requests} ${kind} ${requests === 1 ? "request" : "requests"}`;
    text(
      commands ? 244 : 136,
      commands ? 21 : 12,
      151,
      14,
      600,
      colors.read(states["needs-you"][1]),
      label,
    );
  }
  if (!town) {
    if (commands && requests > 0) text(244, 1, 151, 14, 400, dim, count);
    else text(fold ? 268 : 390, 12, fold ? 124 : 130, 14, 400, dim, count);
  }
  text(535, 4, 22, 20, 400, mid, "×");
  if (!fold) return;

  const label = fold.open ? "Back to feed" : `History · ${fold.items.length}`;
  if (fold.focused) fill(397, 6, 120, 38, colors.read("--kw-border-focus"));
  fill(399, 8, 116, 34, colors.read(fold.focused ? "--kw-selection" : "--kw-panel-lift"));
  text(412, 12, 100, 15, 600, colors.read("--kw-accent"), label);
  hit(397, 6, 120, 38, 6);
}

function countOf(start: number, end: number, total: number): string {
  if (total <= nativeFeedPageSize) return total === 1 ? "1 update" : `${total} updates`;
  if (start + 1 === end) return `${end} of ${total}`;
  return `${start + 1}–${end} of ${total}`;
}

function pageStart(count: number, index: number): number {
  const row = Number.isFinite(index) ? Math.max(0, Math.min(index, count - 1)) : 0;
  return Math.floor(row / nativeFeedPageSize) * nativeFeedPageSize;
}

type FeedPicture = ReturnType<typeof feedPicture>;

function drawRow(
  picture: FeedPicture,
  item: FeedItem,
  portrait: (slug: string) => Portrait,
  y: number,
  selected: boolean,
  archived: boolean,
  width: number,
  result = false,
): void {
  const { fill, text, colors, ink, mid, ground, edge } = picture;
  const [word, token] =
    archived && item.state === "needs-you"
      ? (["Past request", "--kw-text-dim"] as const)
      : states[item.state];
  const tone = colors.read(token);
  const attention = !archived && needsHim(item);
  const base = attention ? colors.read("--kw-panel-lift") : ground;
  const plate = selected ? colors.read("--kw-selection") : base;
  const height = picture.explorer ? 73 : 83;
  if (selected) {
    fill(14, y, 532, height, colors.read("--kw-border-focus"));
    fill(16, y + 2, 528, height - 4, plate);
  } else if (attention) {
    fill(14, y, 532, height, plate);
  } else if (y > (picture.explorer ? 83 : 51)) fill(26, y - 2, 508, 1, edge);
  if (attention) fill(14, y, 4, height, tone);

  const who = item.creature === null ? undefined : portrait(item.creature);
  const quieted = !archived && !attention && item.quietedAt !== null;
  const clip = archived || item.stale ? "idle" : portraits[item.state];
  picture.face(who, y + Math.floor(height / 2), plate, clip);
  const top = picture.explorer ? y - 5 : y;
  const hasTools = !attention && !archived;
  const action = result
    ? "Preview  ›"
    : picture.explorer
      ? "Inspect  ›"
      : actionOf(item, selected, archived);
  const at = width + 14 - 84;
  text(108, top + 10, hasTools ? at - 118 : 282, 18, 600, ink, item.title);
  text(405, top + 12, 130, 15, 600, tone, word);
  const detail = detailOf(item, who);
  const space = hasTools || !action ? width - 102 : at - 118;
  text(108, top + 43, space, 15, 400, mid, quieted ? `Quiet   ·   ${detail}` : detail);
  text(at, top + (hasTools ? 12 : 43), 80, 15, 600, colors.read("--kw-accent"), action);
}

function drawTools(
  picture: FeedPicture,
  tools: Map<number, RowTool>,
  item: FeedItem,
  index: number,
  y: number,
  undo: boolean,
): void {
  const { colors, hit, text, fill } = picture;
  const button = (
    x: number,
    width: number,
    token: number,
    action: RowTool["action"],
    label: string,
  ): void => {
    const top = y + (picture.explorer ? 32 : 37);
    fill(x, top, width, 37, colors.read("--kw-panel-lift"));
    const inset = Math.max(8, Math.floor((width - label.length * 8) / 2));
    text(x + inset, top + 6, width - inset - 4, 14, 600, colors.read("--kw-text"), label);
    hit(x, top, width, 37, token);
    tools.set(token, { id: item.id, action });
  };
  if (undo) button(296, 77, 13, "undoTakeIn", "U  Undo");
  if (item.quietedAt === null) button(377, 81, 7 + index, "quiet", "Quiet");
  else button(377, 81, 7 + index, "unquiet", "Unquiet");
  button(462, 78, 10 + index, "putAway", "Put away");
}

function actionOf(item: FeedItem, selected: boolean, archived: boolean): string {
  if (item.state === "needs-you") return archived ? "" : "Review  ›";
  if (thingsOut(item)) return "Toggle  ›";
  if (openable(item)) return "Open  ›";
  if (archived) return "";
  return selected ? "Selected" : "Select  ›";
}

function keysFor(
  current: FeedItem | undefined,
  fold: NativeFeedHistory | undefined,
  undoable: string | undefined,
): string {
  if (fold?.focused) {
    const enter = fold.open ? "Back to feed" : "History";
    return `J / K  Move     Enter  ${enter}     Esc  Back`;
  }
  if (!current) return "F6  Focus feed    ↑ ↓  Move    PgUp / PgDn  Page";
  const keys = ["J / K  Move"];
  if (needsHim(current) && !fold?.open) keys.push("Review in panel");
  else {
    if (current.state !== "needs-you" && openable(current))
      keys.push(thingsOut(current) ? "Enter  Toggle" : "Enter  Open");
    if (!fold?.open) {
      keys.push(current.quietedAt === null ? "Q  Quiet" : "Q  Unquiet");
      keys.push("X  Put away");
      if (current.id === undoable) keys.push("U  Undo");
    }
  }
  return [...keys, "Esc  Back"].join("   ");
}

function drawFooter(picture: FeedPicture, hint: string, previous: boolean, next: boolean): void {
  const { fill, text, colors, edge, mid, hit } = picture;
  const accent = colors.read("--kw-accent");
  fill(1, 315, 558, 1, edge);
  const room = previous ? 337 : next ? 432 : 510;
  const compact = previous && hint.length > 48;
  text(
    25,
    325,
    room,
    compact ? 13 : 14,
    400,
    mid,
    compact ? hint.replace("J / K  Move", "J / K") : hint,
  );
  if (previous) {
    text(376, 325, 90, 14, 600, accent, "‹  Previous");
    hit(365, 317, 96, 41, 4);
  }
  if (next) {
    text(480, 325, 62, 14, 600, accent, "Next  ›");
    hit(465, 317, 86, 41, 5);
  }
  if (picture.explorer && (previous || next)) picture.wheel(previous ? 4 : 0, next ? 5 : 0);
}

export function nativeFeedScene(
  items: readonly FeedItem[],
  portrait: (slug: string) => Portrait,
  colors: PaletteSource,
): string {
  const rows = feedOrder(items.filter(onTheFeed));
  const picture = feedPicture(colors);
  const { fill, text, mid, dim, ink, ground, edge } = picture;
  text(25, 14, 245, 24, 600, ink, "The feed");
  text(
    404,
    18,
    112,
    15,
    400,
    dim,
    rows.length === 1 ? "1 update" : `${String(rows.length)} updates`,
  );
  text(535, 4, 22, 20, 400, mid, "×");
  if (rows.length === 0) quiet(picture);
  rows.slice(0, 3).forEach((item, index) => {
    const y = 61 + 94 * index;
    const [word, token] = states[item.state];
    const attention = item.state === "needs-you";
    const plate = attention ? colors.read("--kw-panel-lift") : ground;
    if (attention) {
      fill(14, y, 532, 90, plate);
      fill(14, y, 3, 90, colors.read(token));
    } else if (index > 0 && rows[index - 1]?.state !== "needs-you") {
      fill(27, y - 2, 506, 1, edge);
    }
    const who = item.creature === null ? undefined : portrait(item.creature);
    picture.face(who, y + 43, plate);
    text(108, y + 12, 279, 18, 600, ink, item.title);
    text(108, y + 44, 415, 15, 400, mid, detailOf(item, who));
    text(404, y + 14, 130, 15, 600, colors.read(token), word);
  });
  return picture.scene();
}

function quiet({ text, ink, mid }: FeedPicture, archived = false): void {
  if (archived) {
    text(34, 138, 490, 22, 600, ink, "No history yet");
    text(34, 180, 490, 16, 400, mid, "Tasks you put away will appear here.");
    return;
  }
  text(34, 138, 490, 22, 600, ink, "All quiet");
  text(34, 180, 490, 16, 400, mid, "Updates from your creatures will appear here.");
}

function detailOf(item: FeedItem, who: Portrait | undefined): string {
  return [who?.name, item.stale ? "Last update" : undefined, item.line?.text]
    .filter(Boolean)
    .join("   ·   ");
}

export function feedPicture(colors: PaletteSource, explorer = false) {
  const lines = ["scene-v1 560 360"];
  const ink = colors.read("--kw-text");
  const mid = colors.read("--kw-text-mid");
  const dim = colors.read("--kw-text-dim");
  const ground = colors.read("--kw-background");
  const edge = colors.read("--kw-border");
  const fill = (x: number, y: number, w: number, h: number, tone: string): void => {
    lines.push(["fill", x, y, w, h, tone].join(" "));
  };
  const text = (
    x: number,
    y: number,
    w: number,
    size: number,
    weight: number,
    tone: string,
    words: string,
  ): void => {
    const clean = [...words.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").trim()]
      .slice(0, 120)
      .join("");
    if (clean) lines.push(["text", x, y, w, size + 10, tone, size, weight, clean].join(" "));
  };
  fill(0, 0, 560, 360, edge);
  fill(1, 1, 558, 358, ground);
  const hit = (x: number, y: number, w: number, h: number, token: number): void => {
    lines.push(["hit", x, y, w, h, token].join(" "));
  };
  const face = (
    who: Portrait | undefined,
    y: number,
    plate: string,
    clip: PoseName = "idle",
  ): void => {
    if (who) {
      const loaded = loadSkin(resolveSkinId(who.skin, who.seed ?? 0));
      if (loaded.ok) {
        const palette = resolvePalette(colors, { hueStop: who.hue });
        if (explorer) {
          const { width, height } = loaded.skin.cell;
          const sprite = nativeSprite(
            loaded,
            clip,
            palette,
            plate,
            60 - Math.floor(width / 2),
            y - Math.floor(height / 2),
            who.seed ?? who.hue,
          );
          if (sprite) {
            lines.push(sprite);
            return;
          }
        }
        const figure = createRenderer(loaded.skin)({ clip, frame: 0, facing: "right" }, palette, {
          scale: 1,
        });
        figure.paint(
          {
            fillStyle: plate,
            fillRect(x, y, w, h) {
              fill(x, y, w, h, this.fillStyle);
            },
            clearRect(x, y, w, h) {
              fill(x, y, w, h, plate);
            },
          },
          60 - Math.floor(figure.width / 2),
          y - Math.floor(figure.height / 2),
        );
      }
    } else text(39, y - 21, 55, 25, 600, colors.read("--kw-accent"), "⌂");
  };
  return {
    explorer,
    sprite: (command: string) => lines.push(command),
    wheel: (up: number, down: number) => lines.push(`wheel ${up} ${down}`),
    colors,
    ink,
    mid,
    dim,
    ground,
    edge,
    fill,
    text,
    face,
    hit,
    scene: () => `${lines.join("\n")}\n`,
  };
}
