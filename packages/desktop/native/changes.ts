// What a job changed: its files with their counts, and the changed hunks of the one he chose. The
// product's own `unifiedPatch` decides the lines; this only numbers them for the window.
import type { ChangedFile } from "@keywork-app/protocol";
import { unifiedPatch } from "../../ui/src/panes/diff/patch.ts";
import { clean } from "./source.ts";

export interface ChangedRow {
  readonly path: string;
  readonly added: number;
  readonly deleted: number;
  readonly note?: string | undefined;
}

/** A line of a hunk: kept, added, removed, a gap between hunks, or words about the file. */
export interface HunkRow {
  readonly kind: " " | "+" | "-" | "@" | "!";
  readonly old: number;
  readonly new: number;
  readonly text: string;
}

const fileLimit = 400;
const rowLimit = 6_000;
const columnLimit = 2_000;

/** `asked` when these are what a request would change, and nothing is on the disk yet. */
export function changesFrame(
  turn: number,
  revision: number,
  files: readonly ChangedRow[],
  asked = false,
) {
  const sum = (count: (file: ChangedRow) => number) =>
    files.reduce((total, file) => total + count(file), 0);
  const shown = files.slice(0, fileLimit);
  return [
    "changes",
    turn,
    revision,
    sum((file) => file.added),
    sum((file) => file.deleted),
    shown.length,
    ...shown.flatMap((file) => [
      clean(file.path, 1_000),
      file.added,
      file.deleted,
      clean(file.note ?? "", 60),
    ]),
    ...(asked ? [1] : []),
  ].join("\t");
}

export function changeFrame(
  turn: number,
  revision: number,
  index: number,
  rows: readonly HunkRow[],
) {
  return [
    "change",
    turn,
    revision,
    index,
    rows.length,
    ...rows.flatMap((row) => [row.kind, row.old, row.new, row.text]),
  ].join("\t");
}

export function hunkRows(file: ChangedFile): HunkRow[] {
  const say = (text: string): HunkRow => ({ kind: "!", old: 0, new: 0, text });
  if (file.note === "binary") return [say("Not a text file, so there are no lines to show.")];
  if (file.note === "unreadable") return [say("This file could not be read.")];
  const patch = unifiedPatch(file).split("\n");
  const rows: HunkRow[] = [];
  let before = 0;
  let after = 0;
  for (const line of patch.slice(2)) {
    if (rows.length >= rowLimit) {
      rows.push(say(`Only the first ${rowLimit.toLocaleString("en-GB")} lines are shown.`));
      return rows;
    }
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (head) {
      // Between two hunks the window leaves a gap; the first one needs none.
      if (rows.length) rows.push({ kind: "@", old: 0, new: 0, text: "" });
      before = Number(head[1]);
      after = Number(head[2]);
      continue;
    }
    const text = clean(line.slice(1).replace(/\r$/, "").replaceAll("\t", "    "), columnLimit);
    if (line.startsWith("-")) rows.push({ kind: "-", old: before++, new: 0, text });
    else if (line.startsWith("+")) rows.push({ kind: "+", old: 0, new: after++, text });
    else rows.push({ kind: " ", old: before++, new: after++, text });
  }
  if (!rows.length) rows.push(say("No lines changed."));
  if (file.truncated) rows.push(say("The file is too long to show whole."));
  return rows;
}

export function countsOf(rows: readonly HunkRow[]) {
  return {
    added: rows.filter((row) => row.kind === "+").length,
    deleted: rows.filter((row) => row.kind === "-").length,
  };
}
