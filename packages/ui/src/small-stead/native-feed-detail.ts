import type { FeedItem } from "@keywork-app/protocol";
import { waitsReady } from "../feed/look.ts";

interface DetailLine {
  readonly text: string;
  readonly kind: "title" | "body" | "file" | "thing" | "status";
  readonly aside?: string | undefined;
}

export const linesPerDetail = 7;

export function resultThings(item: FeedItem) {
  return item.set?.things.filter((thing) => thing.standing === "out" || waitsReady(thing)) ?? [];
}

export function detailLines(item: FeedItem, things = resultThings(item)): DetailLine[] {
  const lines: DetailLine[] = [];
  const add = (kind: DetailLine["kind"], value: string, aside?: string): void => {
    const width = kind === "title" ? 26 : kind === "file" || kind === "thing" ? 23 : 31;
    for (const part of wrap(value, width)) {
      lines.push({ kind, text: part, aside });
      aside = undefined;
    }
  };
  add("title", item.title);
  if (item.line?.text && item.line.text !== item.title) add("body", item.line.text);
  if (item.stale) add("status", "No recent update");
  if (item.quietedAt && !item.putAwayAt && item.state !== "needs-you")
    add("status", "Quiet until it needs you");
  for (const file of item.files) add("file", file.path, `+${file.added}  −${file.deleted}`);
  for (const thing of things) {
    const path = thing.kind === "file" || thing.kind === "diff" ? thing.ref : "";
    const title = thing.title?.trim() || path || thing.kind;
    add("thing", title, thing.standing === "out" ? "open" : "ready");
    if (path && path !== title && !item.files.some((file) => file.path === path)) add("body", path);
  }
  return lines;
}

function wrap(value: string, width: number): string[] {
  const lines: string[] = [];
  const chars: string[] = [];
  let units = 0;
  for (const char of value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").trim()) {
    const space = charWidth(char);
    if (units + space > width || chars.length === 100) {
      const gap = chars.lastIndexOf(" ");
      const end = gap > chars.length / 2 ? gap + 1 : chars.length;
      lines.push(chars.splice(0, end).join("").trim());
      units = chars.reduce((sum, c) => sum + charWidth(c), 0);
    }
    chars.push(char);
    units += space;
  }
  if (chars.length) lines.push(chars.join("").trim());
  return lines.filter(Boolean);
}

function charWidth(char: string): number {
  if (" .:,;/'ilI|!".includes(char)) return 0.34;
  if (/[a-z0-9_-]/.test(char) && !"wm".includes(char)) return 0.61;
  if (/[A-Z]/.test(char) && !"MW".includes(char)) return 0.8;
  return 1.15;
}
