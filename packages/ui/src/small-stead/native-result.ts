import type { PaletteSource } from "@keywork-app/habitat/render";
import type { FeedItem, FileSlice } from "@keywork-app/protocol";
import { stateWords } from "../feed/look.ts";
import { openable, thingsOut } from "../feed/order.ts";
import { sizeText } from "../panes/file/range.ts";
import { feedPicture } from "./native-feed.ts";
import { detailLines } from "./native-feed-detail.ts";
import type { NativeResult } from "./native-result-reader.ts";

export { type NativeResult, type ResultReader, readNativeResult } from "./native-result-reader.ts";

type Picture = ReturnType<typeof feedPicture>;
const rowsPerPage = 9;

export function nativeResultFrame(
  item: FeedItem,
  colors: PaletteSource,
  result: NativeResult | undefined,
  requested = 0,
): { scene: string; pages: number } {
  const picture = feedPicture(colors, true);
  const { text, mid, ink, dim, fill, edge } = picture;
  const reading = result?.reading;
  const file = typeof reading === "object" ? reading : undefined;
  const rows = file && fileRows(file);
  const lines = result && !reading ? detailLines(item) : [];
  const pages = Math.max(1, Math.ceil((rows?.length ?? lines.length) / rowsPerPage));
  const page = Number.isSafeInteger(requested) ? Math.max(0, Math.min(requested, pages - 1)) : 0;
  const start = page * rowsPerPage;
  const accent = colors.read("--kw-accent");
  const count = result?.files.length ?? 0;
  const path = result?.files[result.file];
  const canOpen = (item.state === "delivered" || item.state === "replied") && openable(item);
  const action = canOpen ? (thingsOut(item) ? "Toggle" : "Open in app") : undefined;
  toolbar(picture, result, action);
  fill(1, 48, 558, 39, colors.read("--kw-panel-lift"));
  fill(1, 48, 4, 39, accent);
  if (path) {
    text(20, 53, 360, 16, 600, ink, shortened(path));
    text(
      391,
      55,
      154,
      13,
      400,
      mid,
      file ? `${sizeText(file.bytes)}   ·   Read only` : "Read only",
    );
  } else {
    text(20, 53, 350, 16, 600, ink, result ? "Result summary" : "Loading result…");
    text(419, 55, 124, 14, 600, mid, stateWords[item.state]);
  }
  if (rows) {
    fill(1, 87, 57, 228, colors.read("--kw-panel"));
    fill(58, 87, 1, 228, edge);
    if (!rows.length) text(76, 107, 449, 15, 400, mid, "Empty file");
    for (const [i, row] of rows.slice(start, start + rowsPerPage).entries()) {
      const y = 93 + i * 24;
      text(14, y, 42, 13, 400, dim, row.number === undefined ? "↳" : String(row.number));
      const x = 73 + row.indent;
      const heading = /^#{1,6} /.test(row.body) && path?.toLowerCase().endsWith(".md");
      text(x, y, 545 - x, 14, heading ? 600 : 400, heading ? accent : ink, row.body);
    }
  } else if (typeof reading === "string") {
    text(24, 125, 515, 18, 600, ink, refusal[reading]);
    text(24, 163, 515, 15, 400, mid, item.title);
    if (item.line?.text) text(24, 192, 515, 15, 400, mid, item.line.text);
  } else {
    for (const [i, line] of lines.slice(start, start + rowsPerPage).entries()) {
      const y = 93 + i * 24;
      const title = line.kind === "title";
      text(
        23,
        y,
        line.aside ? 375 : 514,
        title ? 17 : 15,
        title ? 600 : 400,
        title ? ink : mid,
        line.text,
      );
      if (line.aside) text(412, y, 126, 14, 600, accent, line.aside);
    }
  }
  const hint =
    file && file.to < file.bytes
      ? `First ${sizeText(file.to)}`
      : count > 1
        ? "← →  Files"
        : file
          ? "Workspace file"
          : action
            ? thingsOut(item)
              ? "Enter  Toggle"
              : "Enter  Open"
            : "";
  footer(picture, page, pages, hint);
  return { scene: picture.scene(), pages };
}

const refusal = {
  unavailable: "Could not load a preview",
  "outside-scope": "File unavailable in this workspace",
  missing: "File no longer available",
  binary: "Binary file · No text preview",
  "too-large": "File too large to preview",
};

function toolbar(
  picture: Picture,
  result: NativeResult | undefined,
  action: string | undefined,
): void {
  const { fill, text, hit, ink, mid, ground, colors } = picture;
  const accent = colors.read("--kw-accent");
  text(21, 9, 80, 17, 600, accent, "‹  Back");
  hit(9, 4, 89, 40, 17);
  if (result && result.files.length > 1) {
    if (result.file > 0) {
      text(112, 8, 23, 20, 600, accent, "‹");
      hit(99, 4, 36, 40, 19);
    }
    text(
      139,
      11,
      105,
      14,
      600,
      ink,
      ["File", result.file + 1, "of", result.files.length].join(" "),
    );
    if (result.file + 1 < result.files.length) {
      text(257, 8, 23, 20, 600, accent, "›");
      hit(245, 4, 38, 40, 20);
    }
  } else text(115, 11, 170, 14, 400, mid, result?.files.length ? "File preview" : "Result");
  if (result && (result.files.length || result.reading === "unavailable")) {
    fill(294, 7, 97, 34, colors.read("--kw-panel-lift"));
    text(316, 11, 72, 14, 600, accent, "Refresh");
    hit(291, 5, 102, 38, 21);
  }
  if (action) {
    fill(399, 7, 117, 34, accent);
    text(414, 11, 98, 14, 600, ground, action);
    hit(396, 5, 123, 38, 18);
  }
  text(535, 4, 22, 20, 400, mid, "×");
}

function footer(picture: Picture, page: number, pages: number, hint: string): void {
  const { fill, text, hit, mid, edge, colors } = picture;
  const accent = colors.read("--kw-accent");
  fill(1, 315, 558, 1, edge);
  text(20, 325, 222, 14, 400, mid, ["Esc  Back", hint].filter(Boolean).join("    ·    "));
  if (pages === 1) return;
  text(249, 325, 104, 14, 400, mid, [page + 1, "/", pages].join(" "));
  const prev = page > 0;
  const next = page + 1 < pages;
  if (prev) {
    text(376, 325, 90, 14, 600, accent, "‹  Previous");
    hit(365, 317, 96, 41, 4);
  }
  if (next) {
    text(480, 325, 62, 14, 600, accent, "Next  ›");
    hit(465, 317, 86, 41, 5);
  }
  picture.wheel(prev ? 4 : 0, next ? 5 : 0);
}

interface Row {
  number: number | undefined;
  indent: number;
  body: string;
}

const prepared = new WeakMap<FileSlice, readonly Row[]>();

function fileRows(file: FileSlice): readonly Row[] {
  const prior = prepared.get(file);
  if (prior) return prior;
  const rows: Row[] = [];
  const lines = file.text.split(/\r\n?|\n|\p{Zl}|\p{Zp}/u);
  if (!lines.at(-1)) lines.pop();
  for (const [i, line] of lines.entries()) {
    let number: number | undefined = i + 1;
    let indent = 0;
    let body = "";
    let width = 0;
    for (const char of line.replaceAll("\t", "    ").replace(/[\p{Cc}\p{Cf}]/gu, "�")) {
      const advance = glyphWidth(char);
      if (width + advance > 448) {
        rows.push({ number, indent, body });
        number = undefined;
        width = 0;
        indent = 0;
        body = "";
      }
      width += advance;
      if (!body && char.trim() === "") indent += advance;
      else body += char;
    }
    rows.push({ number, indent, body });
  }
  prepared.set(file, rows);
  return rows;
}

function glyphWidth(char: string): number {
  if (" .,:;!'iIl|".includes(char)) return 5;
  if (/[a-z0-9_]/.test(char) && !"mw".includes(char)) return 9;
  if (/[A-Z]/.test(char) && !"MW".includes(char)) return 12;
  return 17;
}

function shortened(path: string): string {
  const title = [...path];
  const width = title.reduce((sum, char) => sum + glyphWidth(char), 0);
  if (width < 285) return path;
  let budget = 266;
  let tail = "";
  for (const char of title.reverse()) {
    budget -= glyphWidth(char);
    if (budget < 0) break;
    tail = char + tail;
  }
  return `…${tail}`;
}
