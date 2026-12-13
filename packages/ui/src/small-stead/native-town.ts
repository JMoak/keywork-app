import { clipFor, creatureReading, type PoseName } from "@keywork-app/habitat";
import { residentsOf } from "@keywork-app/habitat/block";
import { type PaletteSource, resolvePalette } from "@keywork-app/habitat/render";
import { loadSkin, resolveSkinId } from "@keywork-app/habitat/skins";
import type { FeedItem } from "@keywork-app/protocol";
import { feedOrder, onTheFeed } from "../feed/order.ts";
import { feedPicture } from "./native-feed.ts";
import { nativeSprite } from "./native-sprite.ts";
import { townMap } from "./native-town-map.ts";
import type { PanelTownProps } from "./town.ts";

type Picture = ReturnType<typeof feedPicture>;

interface Activity {
  label: string;
  pose: PoseName;
  token: string;
}

export function nativeTownFrame(
  town: PanelTownProps,
  live: readonly FeedItem[],
  portrait: (slug: string) => { hue: number },
  colors: PaletteSource,
  requestedPage: number,
  selected?: string,
  commands = true,
  quarter = 0,
) {
  const picture = feedPicture(colors, true);
  const residents = residentsOf(town.world, town.kit, town.order);
  const pages = Math.max(1, Math.ceil(residents.length / 3));
  const page = Math.max(0, Math.min(pages - 1, Math.trunc(requestedPage) || 0));
  const shown = residents.slice(3 * page, 3 * page + 3);
  const focused = shown.find(({ slug }) => slug === selected)?.slug ?? shown[0]?.slug;
  const picks = new Map<number, string>();
  const activityPicks = new Map<number, FeedItem>();
  const items = feedOrder(live.filter(onTheFeed));
  const now = Date.now();
  header(picture, commands, residents.length);
  townMap(picture, town, quarter, now);
  shown.forEach(({ slug }, index) => {
    const creature = town.world.creatures[slug];
    if (!creature) return;
    const updates = items.filter((item) => item.creature === slug);
    const state = activity(town, slug, updates, now);
    const y = 47 + index * 88;
    const plate = focused === slug ? colors.read("--kw-selection") : picture.ground;
    if (focused === slug) {
      picture.fill(322, y, 226, 84, colors.read("--kw-border-focus"));
      picture.fill(324, y + 2, 222, 80, plate);
    }
    const loaded = loadSkin(resolveSkinId(creature.skin, creature.seed ?? 0));
    const hue = portrait(slug).hue;
    if (loaded.ok) {
      const { width, height } = loaded.skin.cell;
      const sprite = nativeSprite(
        loaded,
        state.pose,
        resolvePalette(colors, { hueStop: hue }),
        plate,
        370 - Math.floor(width / 2),
        y + 42 - Math.floor(height / 2),
        creature.seed ?? hue,
      );
      if (sprite) picture.sprite(sprite);
    }
    picture.text(418, y + 6, 114, 18, 600, picture.ink, creature.name);
    picture.text(418, y + 32, 120, 14, 600, colors.read(state.token), state.label);
    picture.text(
      418,
      y + 53,
      120,
      13,
      400,
      picture.mid,
      updates.length === 1 ? "1 update  ›" : `${updates.length} updates  ›`,
    );
    picture.hit(322, y, 226, 84, index + 1);
    picks.set(index + 1, slug);
    if (shown.length === 1) recent(picture, updates, activityPicks);
  });
  if (shown.length === 0) {
    picture.text(330, 126, 212, 18, 600, picture.ink, "No creatures yet");
    picture.text(330, 160, 214, 14, 400, picture.mid, "Hatch one in the console.");
  }
  footer(picture, page, pages);
  return { scene: picture.scene(), page, pages, picks, activityPicks };
}

function activity(
  town: PanelTownProps,
  slug: string,
  updates: readonly FeedItem[],
  now: number,
): Activity {
  const reading = creatureReading(town.world, slug, now);
  if (reading.state === "porch" || updates.some((item) => item.state === "needs-you"))
    return { label: "Needs you", pose: "wait", token: "--kw-ramp-8" };
  if (reading.state === "paused") return { label: "Paused", pose: "sit", token: "--kw-text-mid" };
  if (
    reading.state === "working" ||
    updates.some((item) => item.state === "working" && !item.stale)
  )
    return {
      label: "Working",
      pose: reading.state === "working" ? clipFor(reading) : "work",
      token: "--kw-ramp-3",
    };
  if (reading.state === "blocked" || updates[0]?.state === "stopped")
    return { label: "Stopped", pose: "sit", token: "--kw-error" };
  if (updates[0]?.state === "delivered")
    return { label: "Delivered", pose: "celebrate", token: "--kw-success" };
  if (updates[0]?.state === "replied")
    return { label: "Replied", pose: "wave", token: "--kw-accent" };
  return { label: "At home", pose: "idle", token: "--kw-text-mid" };
}

function header(
  { fill, text, ink, mid, hit, colors }: Picture,
  commands: boolean,
  count: number,
): void {
  const accent = colors.read("--kw-accent");
  text(21, 8, 75, 17, 600, accent, "‹  Feed");
  hit(10, 4, 86, 39, 17);
  if (commands) {
    fill(102, 7, 110, 34, colors.read("--kw-panel-lift"));
    text(116, 11, 94, 15, 600, accent, "Commands");
    hit(102, 7, 110, 34, 14);
  }
  text(229, 7, 110, 19, 600, ink, "Town");
  text(331, 10, 170, 15, 400, mid, count === 1 ? "1 creature" : `${count} creatures`);
  text(535, 4, 22, 20, 400, mid, "×");
}

function recent(
  { fill, text, hit, edge, ink, mid, colors }: Picture,
  updates: readonly FeedItem[],
  picks: Map<number, FeedItem>,
): void {
  fill(328, 148, 211, 1, edge);
  text(333, 161, 210, 14, 400, mid, "Recent activity");
  if (!updates.length) text(333, 194, 210, 16, 400, ink, "All quiet");
  updates.slice(0, 3).forEach((item, i) => {
    const token = 25 + i;
    const y = 192 + i * 37;
    const accent = colors.read("--kw-accent");
    text(333, y + 1, 19, 13, 600, accent, String(i + 1));
    text(355, y, 162, 15, 400, ink, item.title);
    text(525, y, 17, 15, 600, accent, "›");
    hit(323, y - 4, 224, 35, token);
    picks.set(token, item);
  });
}

function footer(
  { text, fill, hit, edge, colors, mid, wheel }: Picture,
  page: number,
  pages: number,
): void {
  const accent = colors.read("--kw-accent");
  fill(1, 315, 558, 1, edge);
  const plate = colors.read("--kw-panel-lift");
  fill(14, 321, 49, 33, plate);
  fill(143, 321, 49, 33, plate);
  text(29, 322, 30, 18, 600, accent, "↶");
  text(157, 322, 30, 18, 600, accent, "↷");
  text(74, 325, 67, 14, 400, mid, "Rotate");
  hit(14, 320, 49, 35, 22);
  hit(143, 320, 49, 35, 23);
  text(205, 325, 228, 14, 400, mid, "↑ ↓  Pick    Enter  View    Esc  Feed");
  if (pages === 1) return;
  if (page > 0) {
    text(447, 319, 20, 21, 600, accent, "‹");
    hit(435, 317, 34, 40, 4);
  }
  text(470, 325, 42, 14, 400, mid, `${page + 1}/${pages}`);
  if (page + 1 < pages) {
    text(526, 319, 20, 21, 600, accent, "›");
    hit(514, 317, 34, 40, 5);
  }
  wheel(page > 0 ? 4 : 0, page + 1 < pages ? 5 : 0);
}
