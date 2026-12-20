import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { createInterface } from "node:readline";
import { bundledPaneHost, moverBinaryName, paneHostBinaryName } from "../../shared/sidecar.ts";
import type { PanelRect, PreviewPress } from "./channels.ts";
import { validFeedBounds } from "./placement.ts";

export interface FeedPreview {
  update(scene: unknown, revision?: number): void;
  close(): void;
}

export function nativeFeedMode(packaged: boolean, env: NodeJS.ProcessEnv) {
  const mode = packaged ? undefined : env.KEYWORK_PREVIEW_FEED?.trim();
  const workspace = !mode || mode === "4";
  const explorer = workspace || mode === "3";
  // The native feed opens only when asked for from the panel menu until it looks
  // as finished as the small panel's own feed. A development switch still opens it with the panel.
  const asked = mode === "4" || mode === "3" || mode === "1";
  return { workspace, explorer, previewOnShow: asked };
}

export function nativeFeedHost(
  platform: NodeJS.Platform,
  packaged: boolean,
  resources: string,
  env: NodeJS.ProcessEnv,
  arch: string = process.arch,
): string | undefined {
  if (platform !== "win32" || arch !== "x64") return undefined;
  const override = env.KEYWORK_PANE_HOST?.trim();
  const candidate = packaged ? bundledPaneHost(resources) : override;
  if (!candidate || !isAbsolute(candidate)) return undefined;
  const host = normalize(candidate);
  if (override && !samePath(override, host)) return undefined;
  const name = basename(host).toLowerCase();
  const released = name === "kw-pane-host-windows-x64.exe";
  if (!released && name !== paneHostBinaryName) return undefined;
  const mover = join(dirname(host), released ? "kw-panes-mover-windows-x64.exe" : moverBinaryName);
  const selected = env.KEYWORK_PANES_MOVER?.trim();
  if (selected && !samePath(selected, mover)) return undefined;
  return fileExists(host) && fileExists(mover) ? host : undefined;
}

function samePath(override: string, expected: string): boolean {
  return normalize(override).toLowerCase() === expected.toLowerCase();
}

function fileExists(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

interface Picture {
  readonly scene: string;
  readonly revision: number | undefined;
}

function offers(scene: string, token: number): boolean {
  return scene
    .split("\n")
    .some((line) => /^hit \d+ \d+ \d+ \d+ ([1-9]\d?)$/.exec(line)?.[1] === String(token));
}

export function previewFeed(
  host: string,
  ended: (failed: boolean) => void,
  pressed?: (press: PreviewPress) => void,
  reducedMotion = false,
  bounds?: PanelRect,
  explorer = false,
): FeedPreview {
  const protocol = !pressed ? 1 : explorer ? 3 : 2;
  const args = [`--protocol=${protocol}`];
  if (pressed && reducedMotion) args.push("--reduced-motion");
  if (pressed && bounds) {
    if (!validFeedBounds(bounds)) throw new RangeError("invalid native feed bounds");
    args.push(`--bounds=${bounds.x},${bounds.y},${bounds.width},${bounds.height}`);
  }
  const child = spawn(host, args, {
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout });
  let ready = false;
  let generation = 0;
  let pending = false;
  let blocked = false;
  let waiting: Picture | undefined;
  let last: Picture | undefined;
  let closing = false;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(failure: boolean) {
    if (closing) return;
    closing = true;
    failed = failure;
    clearTimeout(timer);
    timer = setTimeout(() => child.kill(), 1000);
    child.stdin.end();
  }
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(() => stop(true), 6000);
  }
  function flush() {
    if (!ready || pending || blocked || closing || waiting === undefined) return;
    const frame = waiting.scene;
    last = waiting;
    waiting = undefined;
    pending = true;
    generation += 1;
    watch();
    blocked = !child.stdin.write(
      `${["frame", generation, Buffer.byteLength(frame)].join(" ")}\n${frame}`,
    );
  }
  function receivePress(line: string) {
    const match = /^pressed ([1-9]\d{0,15}) ([1-9]\d?)$/.exec(line);
    if (!match) return stop(true);
    const at = Number(match[1]);
    const token = Number(match[2]);
    if (token > 64 || at > generation) return stop(true);
    if (at !== generation || pending || waiting || last?.revision === undefined) return;
    if (!offers(last.scene, token)) return stop(true);
    pressed?.({ revision: last.revision, token });
  }
  watch();
  child.on("error", () => stop(true));
  child.stdin.on("error", () => stop(true));
  child.stdin.on("drain", () => {
    if (closing) return;
    blocked = false;
    if (!pending) clearTimeout(timer);
    flush();
  });
  lines.on("error", () => stop(true));
  lines.on("close", () => stop(true));
  child.once("close", (code) => {
    const unexpected = !closing;
    closing = true;
    clearTimeout(timer);
    lines.close();
    ended(failed || unexpected || code !== 0);
  });
  lines.on("line", (line) => {
    if (closing) return;
    if (line === `ready ${protocol}` && !ready) {
      ready = true;
      flush();
    } else if (line === `presented ${generation}` && pending) {
      if (!blocked) clearTimeout(timer);
      pending = false;
      flush();
    } else if (ready && pressed && line.startsWith("pressed ")) receivePress(line);
    else if (ready && /^closed \d+$/.test(line)) stop(false);
    else if (!(pending && line.startsWith("facts "))) stop(true);
  });
  return {
    update(scene, revision) {
      if (closing) return;
      if (
        typeof scene !== "string" ||
        !scene.startsWith("scene-v1 560 360\n") ||
        Buffer.byteLength(scene) > 262144 ||
        (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1))
      )
        return stop(true);
      const latest = waiting ?? last;
      if (latest?.revision !== undefined) {
        if (revision === undefined) return stop(true);
        if (revision < latest.revision) return;
        if (revision === latest.revision && scene !== latest.scene) return stop(true);
      }
      waiting =
        scene === last?.scene && revision === last.revision ? undefined : { scene, revision };
      flush();
    },
    close: () => stop(false),
  };
}
