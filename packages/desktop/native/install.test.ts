import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installPreview } from "./install.ts";

test("a failed preview swap restores the last build and preserves unrelated files", () => {
  const target = mkdtempSync(join(tmpdir(), "native-build-"));
  const current = join(target, "preview");
  const stage = join(target, "stage");
  const next = join(stage, "preview");
  try {
    mkdirSync(current);
    mkdirSync(next, { recursive: true });
    const programs = [
      "kw-pane-host.exe",
      "kw-panes-mover.exe",
      "stead-reader.exe",
      "Stead Native.exe",
    ];
    for (const name of programs) {
      writeFileSync(join(current, name), "old");
      writeFileSync(join(next, name), "new");
    }
    expect(() =>
      installPreview(stage, (from, to) => {
        if (from === next) throw new Error("locked");
        renameSync(from, to);
      }),
    ).toThrow("locked");
    for (const name of programs) expect(readFileSync(join(current, name), "utf8")).toBe("old");
    const extra = join(current, "notes.txt");
    writeFileSync(extra, "keep");
    expect(() => installPreview(stage)).toThrow("notes.txt");
    expect(readFileSync(extra, "utf8")).toBe("keep");
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});
