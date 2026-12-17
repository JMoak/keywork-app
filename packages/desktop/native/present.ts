import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pin from "../../../scripts/vignette.json" with { type: "json" };
import { detailLines } from "../../ui/src/small-stead/native-feed-detail.ts";
import { nativeResultFrame, readNativeResult } from "../../ui/src/small-stead/native-result.ts";
import { mixOklab } from "../../ui/src/theme/oklab.ts";
import { keyworkNight } from "../../ui/src/theme/themes.ts";
import { themeVariables } from "../../ui/src/theme/variables.ts";
import { type FeedPreview, previewFeed } from "../src/main/small-stead/native-feed.ts";
import { nativeFeedBounds } from "../src/main/small-stead/placement.ts";
import type { Snapshot } from "./source.ts";

const night = themeVariables(keyworkNight);
const colors = {
  read: (name: string) => night[name] ?? "",
  mix: mixOklab,
  appearance: "dark",
} as const;

export function verifiedPair(directory: string) {
  for (const name of ["pane-host", "panes-mover"] as const) {
    const file = join(directory, `kw-${name}.exe`);
    if (
      createHash("sha256").update(readFileSync(file)).digest("hex") !==
      pin.sha256[`kw-${name}-windows-x64.exe` as keyof typeof pin.sha256]
    ) {
      throw new Error("Vignette pair does not match the SDK");
    }
  }
  return join(directory, "kw-pane-host.exe");
}

interface ResultView {
  read(count: number, text: string): void;
  hint(text: string): void;
  back(): void;
}

export function presenter(directory: string) {
  let host: FeedPreview | undefined;
  let version = 0;
  let epoch = 0;
  let command: ((token: number | "cycle") => void) | undefined;

  function close() {
    epoch++;
    command = undefined;
    const previous = host;
    host = undefined;
    previous?.close();
  }

  function open(snapshot: Snapshot, index: number, geometry: number[], view: ResultView) {
    close();
    const item = snapshot.items[index];
    if (!item || index >= 500) return;
    const [x = 0, y = 0, width = 0, height = 0, ax = 0, ay = 0, aw = 0, ah = 0, dpi = 96] =
      geometry;
    let bounds =
      geometry.length === 9 && geometry.every(Number.isSafeInteger)
        ? nativeFeedBounds(
            { x, y, width, height },
            { x: ax, y: ay, width: aw, height: ah },
            dpi / 96,
          )
        : undefined;
    const selected = item;
    let file = 0;
    let page = 0;
    async function load() {
      const request = ++epoch;
      const current = () => request === epoch;
      command = undefined;
      const result = await readNativeResult(selected, snapshot.reader, file, current);
      if (!current()) return;
      file = result.file;
      const body = result.reading;
      if (typeof body === "object") {
        const heading = [
          body.path,
          `File ${file + 1} of ${result.files.length}`,
          body.truncated ? "First 64 KiB" : "",
        ]
          .filter(Boolean)
          .join("   ·   ");
        view.read(result.files.length, `${heading}\n\n${body.text}`);
      } else if (body) {
        view.read(result.files.length, `File preview unavailable (${body}).`);
      } else {
        const summary = detailLines(selected)
          .map((line) => [line.text, line.aside].filter(Boolean).join("   ·   "))
          .join("\n");
        view.read(0, summary || "No result text.");
      }
      const hint = result.files.length > 1 ? "   ·   Ctrl+PgUp / PgDn switches files" : "";
      command = (token) => {
        if (!current()) return;
        if (token === 17) {
          close();
          view.back();
          return;
        }
        if (token === 4 || token === 5) {
          page += token === 4 ? -1 : 1;
          draw();
          return;
        }
        if (token === "cycle" || token === 19 || token === 20 || token === 21) {
          if (token !== 21) {
            const proposed =
              token === "cycle" && file + 1 === result.files.length
                ? 0
                : file + (token === 19 ? -1 : 1);
            if (proposed < 0 || proposed >= result.files.length) return;
            file = proposed;
            page = 0;
          }
          startLoad();
        }
      };
      if (!bounds) {
        view.hint(`Reading here   ·   Esc goes back${hint}`);
        return;
      }
      if (!host) {
        const binary = verifiedPair(directory);
        const started = previewFeed(
          binary,
          (failed) => {
            if (host !== started) return;
            host = undefined;
            bounds = undefined;
            view.hint(
              failed
                ? "Preview unavailable. Use the reader in this window."
                : "Reading here   ·   Esc goes back",
            );
          },
          (press) => {
            if (host === started && press.revision === version) command?.(press.token);
          },
          true,
          bounds,
          true,
        );
        host = started;
      }
      function draw() {
        if (!current() || !host) return;
        const picture = nativeResultFrame({ ...selected, set: null }, colors, result, page);
        page = Math.max(0, Math.min(picture.pages - 1, page));
        host.update(picture.scene, ++version);
      }
      draw();
      view.hint(`Esc closes the preview${hint}`);
    }
    function startLoad() {
      const operation = load();
      const at = epoch;
      void operation.catch(() => {
        if (epoch === at) failed();
      });
    }
    function failed() {
      bounds = undefined;
      const previous = host;
      host = undefined;
      previous?.close();
      view.hint("Preview unavailable. Use the reader in this window.");
    }
    startLoad();
  }
  return {
    open,
    close,
    press: (token: number) => command?.(token),
    cycle: () => command?.("cycle"),
  };
}
