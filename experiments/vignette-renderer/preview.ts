import { ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { PassThrough, type Readable } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";
import {
  nativeFeedHost,
  previewFeed,
} from "../../packages/desktop/src/main/small-stead/native-feed.ts";
import { first, interactiveScenes, next } from "./scene.ts";

const log: string[] = [];

function hash(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function hostIn(directory: string, pin: string) {
  const manifest = readFileSync(join(directory, "SHA256SUMS"));
  if (hash(manifest) !== pin) throw new Error("Untrusted bundle manifest");
  const files = ["kw-pane-host.exe", "kw-panes-mover.exe"];
  const sums = files.map((file) => `${hash(readFileSync(join(directory, file)))}  ${file}\n`);
  if (sums.join("") !== manifest.toString("utf8")) throw new Error("Bundle contents changed");
  return join(directory, "kw-pane-host.exe");
}

function repliesFrom(input: Readable, presenter = false) {
  const replies = createInterface({ input })[Symbol.asyncIterator]();
  const read = async () => {
    for (;;) {
      const line = await replies.next();
      if (line.done) throw new Error("Host disconnected");
      if (presenter && line.value.startsWith("pressed ")) continue;
      log.push(line.value);
      return line.value;
    }
  };
  const expect = async (expected: string) => {
    const line = await read();
    if (line !== expected) throw new Error(`Expected ${expected}`);
  };
  const arrived = async (reducedMotion: boolean) => {
    const facts = await read();
    if (!/^facts frames=[1-9]\d* /.test(facts)) throw new Error("Missing mover response");
    if (reducedMotion && !/^facts frames=1 .*\brefreshes=0\b/.test(facts))
      throw new Error("Expected one direct reveal without a motion sequence");
  };
  return { expect, arrived };
}

async function replay(host: string, check: boolean, interactive: boolean, reducedMotion: boolean) {
  const protocol = interactive ? 2 : 1;
  const args = [`--protocol=${protocol}`];
  if (reducedMotion) args.push("--reduced-motion");
  const child = spawn(host, args, {
    windowsHide: true,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  const { expect, arrived } = repliesFrom(child.stdout);
  const watchdog = setTimeout(() => child.kill(), 12000);
  const send = (generation: number, scene: string) => {
    const header = ["frame", generation, Buffer.byteLength(scene)].join(" ");
    child.stdin.write(`${header}\n${scene}`);
  };
  try {
    const pictures = interactive ? interactiveScenes() : [first, next];
    const start = pictures.at(0);
    const finish = pictures.at(-1);
    if (!start || !finish) throw new Error("Missing preview frames");
    await expect(`ready ${protocol}`);
    send(1, start);
    await arrived(reducedMotion);
    await expect("presented 1");
    if (check) {
      send(1, finish);
      await expect("rejected 1 stale");
      send(2, interactive ? `${start}hit 524 0 36 36 16\n` : "scene-v1 560 360\nplan 1 above\n");
      await expect("rejected 2 invalid");
    } else await pause(1600);
    send(2, finish);
    await expect("presented 2");
    if (!check) await pause(1600);
    child.stdin.end();
    await expect("closed 2");
    const [code] = await closed;
    if (code !== 0) throw new Error("Host failed on close");
  } finally {
    clearTimeout(watchdog);
    if (child.exitCode === null) child.kill();
    await closed;
  }
}

async function present(host: string, check: boolean, reducedMotion: boolean) {
  const verified = nativeFeedHost(process.platform, false, "", { KEYWORK_PANE_HOST: host });
  if (verified !== host) throw new Error("Unsupported preview host");
  const output = new PassThrough();
  const { expect, arrived } = repliesFrom(output, true);
  let finish: (failed: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  const spawns = channel("child_process");
  const observe = (message: unknown) => {
    if (!message || typeof message !== "object" || !("process" in message)) return;
    const child = message.process;
    if (!(child instanceof ChildProcess)) return;
    child.once("spawn", () => {
      if (child.spawnfile === host) child.stdout?.pipe(output);
    });
  };
  const start = () => {
    spawns.subscribe(observe);
    try {
      return previewFeed(
        host,
        (failed) => {
          finish(failed);
          output.end();
        },
        ({ revision, token }) => log.push(`press revision ${revision} token ${token}`),
        reducedMotion,
      );
    } finally {
      spawns.unsubscribe(observe);
    }
  };
  const preview = start();
  const watchdog = setTimeout(() => preview.close(), 12000);
  try {
    const scenes = interactiveScenes();
    await expect("ready 2");
    for (const [index, scene] of scenes.entries()) {
      preview.update(scene, index + 1);
      if (index === 0) await arrived(reducedMotion);
      await expect(`presented ${index + 1}`);
      if (!check) await pause(950);
    }
    preview.close();
    await expect(`closed ${scenes.length}`);
    if (await finished) throw new Error("Presenter failed");
    log.push("Presenter closed cleanly");
  } finally {
    clearTimeout(watchdog);
    preview.close();
    await finished;
  }
}

try {
  const [folder, pin, ...options] = process.argv.slice(2);
  if (!folder || !pin)
    throw new Error("Expected an extracted preview directory and manifest SHA-256");
  const flags = new Set(["--check", "--protocol=2", "--reduced-motion"]);
  if (options.some((flag) => !flags.has(flag)))
    throw new Error("Expected --check, --protocol=2 or --reduced-motion");
  const host = hostIn(resolve(folder), pin);
  const check = options.includes("--check");
  const interactive = options.includes("--protocol=2");
  const reducedMotion = options.includes("--reduced-motion");
  if (reducedMotion && !interactive) throw new Error("Reduced motion requires protocol 2");
  if (interactive && process.versions.bun) throw new Error("Use Node 24 for presenter diagnostics");
  if (!interactive || check) await replay(host, check, interactive, reducedMotion);
  if (interactive) await present(host, check, reducedMotion);
} catch (error) {
  log.push(String(error));
  process.exitCode = 1;
} finally {
  const report = `${log.join("\n")}\n`;
  writeFileSync(new URL("./report.txt", import.meta.url), report);
  console.log(report);
}
