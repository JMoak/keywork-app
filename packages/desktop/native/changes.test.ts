import { expect, test } from "bun:test";
import { changeFrame, changesFrame, countsOf, hunkRows } from "./changes.ts";
import { invitationFiles } from "./sample-work.ts";

const text = (lines: number, change?: (line: number) => string | undefined) =>
  Array.from({ length: lines }, (_, i) => change?.(i + 1) ?? `line ${i + 1}`).join("\n");

test("a changed file's lines carry their own numbers on each side, with a gap between hunks", () => {
  const rows = hunkRows({
    path: "a.md",
    before: text(40),
    after: text(40, (line) =>
      line === 3 ? "changed\there" : line === 30 ? "new\nand more" : undefined,
    ),
    truncated: false,
  });
  const gaps = rows.flatMap((row, i) => (row.kind === "@" ? [i] : []));
  expect(gaps).toHaveLength(1);
  expect(rows[0]?.kind).toBe(" ");
  const at = (kind: string) =>
    rows.filter((row) => row.kind === kind).map((row) => [row.old, row.new, row.text]);
  expect(at("-")).toEqual([
    [3, 0, "line 3"],
    [30, 0, "line 30"],
  ]);
  expect(at("+")).toEqual([
    [0, 3, "changed    here"],
    [0, 30, "new"],
    [0, 31, "and more"],
  ]);
  // After the second hunk the two sides have drifted one line apart.
  const kept = rows.at(-1);
  expect(kept && kept.new - kept.old).toBe(1);
  expect(countsOf(rows)).toEqual({ added: 3, deleted: 2 });
});

test("a file with no lines to show says why", () => {
  const file = { path: "a", before: null, after: null, truncated: false };
  const words = (more: object) => hunkRows({ ...file, ...more } as never).map(({ text }) => text);
  expect(words({ note: "binary" })).toEqual(["Not a text file, so there are no lines to show."]);
  expect(words({ note: "unreadable" })).toEqual(["This file could not be read."]);
  expect(words({ before: "a\n", after: "a\n" })).toEqual(["No lines changed."]);
  expect(words({ before: "a\n", after: "b\n", truncated: true }).at(-1)).toBe(
    "The file is too long to show whole.",
  );
  const long = hunkRows({ ...file, before: "", after: text(7_000) } as never);
  expect(long).toHaveLength(6_001);
  expect(long.at(-1)?.text).toBe("Only the first 6,000 lines are shown.");
});

test("the sums at the head are the sums of the files, and a path cannot forge a line", () => {
  const files = invitationFiles.map((file) => ({ path: file.path, ...countsOf(hunkRows(file)) }));
  expect(files.map(({ added, deleted }) => [added, deleted])).toEqual([
    [18, 4],
    [8, 3],
  ]);
  expect(changesFrame(3, 1, files)).toBe(
    "changes\t3\t1\t26\t7\t2\tsrc/invitation.tsx\t18\t4\t\tsrc/times.ts\t8\t3\t",
  );
  expect(changesFrame(3, 2, [])).toBe("changes\t3\t2\t0\t0\t0");
  const forged = changesFrame(1, 1, [
    { path: "a\tb\nchanges", added: 1, deleted: 0, note: "x\ty" },
  ]);
  expect(forged.split("\t")).toHaveLength(10);
  expect(forged).not.toContain("\n");
  const many = Array.from({ length: 500 }, (_, i) => ({ path: `${i}`, added: 1, deleted: 1 }));
  // The sums still speak for every file, though only the first four hundred are listed.
  expect(changesFrame(1, 1, many).split("\t").slice(3, 6)).toEqual(["500", "500", "400"]);
  const rows = hunkRows({ path: "a", before: "", after: "one\ttwo\n", truncated: false });
  expect(changeFrame(1, 2, 0, rows)).toBe("change\t1\t2\t0\t1\t+\t0\t1\tone    two");
});
