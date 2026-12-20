import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nativeFeedHost, nativeFeedMode, previewFeed } from "./native-feed.ts";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));

const files: string[] = [];
afterEach(() => {
  for (const dir of files.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
  spawn.mockReset();
});

function release() {
  const resources = mkdtempSync(join(tmpdir(), "feed-host-"));
  files.push(resources);
  const folder = join(resources, "sidecar");
  mkdirSync(folder);
  const file = (name: string) => {
    const path = join(folder, name);
    writeFileSync(path, "fixture");
    return path;
  };
  return { resources, file };
}

describe("native feed discovery", () => {
  it("offers the full native workspace on request by default and keeps development modes out of packaged builds", () => {
    const full = { workspace: true, explorer: true, previewOnShow: true };
    const asked = { ...full, previewOnShow: false };
    expect(nativeFeedMode(true, {})).toEqual(asked);
    expect(nativeFeedMode(false, {})).toEqual(asked);
    for (const mode of ["0", "1", "2", "3", "4"]) {
      expect(nativeFeedMode(true, { KEYWORK_PREVIEW_FEED: mode })).toEqual(asked);
    }
    expect(nativeFeedMode(false, { KEYWORK_PREVIEW_FEED: "4" })).toEqual(full);
    expect(nativeFeedMode(false, { KEYWORK_PREVIEW_FEED: "3" })).toEqual({
      ...full,
      workspace: false,
    });
    expect(nativeFeedMode(false, { KEYWORK_PREVIEW_FEED: "1" })).toEqual({
      workspace: false,
      explorer: false,
      previewOnShow: true,
    });
    expect(nativeFeedMode(false, { KEYWORK_PREVIEW_FEED: "0" }).previewOnShow).toBe(false);
  });

  it("requires packaged host and mover files together on Windows x64 and respects off", () => {
    const { resources, file } = release();
    const choose = (env: NodeJS.ProcessEnv = {}) =>
      nativeFeedHost("win32", true, resources, env, "x64");
    const host = file("kw-pane-host.exe");
    expect(choose()).toBeUndefined();
    file("kw-panes-mover.exe");
    expect(choose()).toBe(host);
    expect(choose({ KEYWORK_PANE_HOST: "off" })).toBeUndefined();
    expect(choose({ KEYWORK_PANES_MOVER: "off" })).toBeUndefined();
    expect(choose({ KEYWORK_PANE_HOST: file("kw-pane-host-windows-x64.exe") })).toBeUndefined();
    expect(nativeFeedHost("linux", true, resources, {}, "x64")).toBeUndefined();
    expect(nativeFeedHost("win32", true, resources, {}, "arm64")).toBeUndefined();
  });

  it("pairs released names in development and refuses mixed siblings, unrelated executables or relative paths", () => {
    const { resources, file } = release();
    const host = file("kw-pane-host-windows-x64.exe");
    const installed = file("kw-panes-mover.exe");
    const choose = (path: string, mover?: string) =>
      nativeFeedHost(
        "win32",
        false,
        resources,
        { KEYWORK_PANE_HOST: path, ...(mover && { KEYWORK_PANES_MOVER: mover }) },
        "x64",
      );
    expect(choose(host)).toBeUndefined();
    const mover = file("kw-panes-mover-windows-x64.exe");
    expect(choose(host, mover)).toBe(host);
    expect(choose(host, installed)).toBeUndefined();
    expect(choose(file("different.exe"))).toBeUndefined();
    expect(choose("kw-pane-host.exe")).toBeUndefined();
    expect(choose(file("kw-pane-host.exe"), installed)).toBe(
      join(resources, "sidecar", "kw-pane-host.exe"),
    );
  });
});

const frame = "scene-v1 560 360\ntext 2 2 20 20 token 14 400 ✓\n";
const newer = frame.replace("✓", "newer");
function open(
  pressed?: Parameters<typeof previewFeed>[2],
  reducedMotion = false,
  bounds?: Parameters<typeof previewFeed>[4],
  explorer = false,
) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const write = vi.spyOn(stdin, "write");
  const kill = vi.fn();
  const child = Object.assign(new EventEmitter(), { stdin, stdout, kill });
  spawn.mockReturnValue(child);
  const ended = vi.fn();
  const preview = previewFeed("host", ended, pressed, reducedMotion, bounds, explorer);
  const say = (line: string) => stdout.write(`${line}\n`);
  return { preview, say, child, write, ended };
}

describe("native feed child", () => {
  it("requires the moving host's protocol before sending a wheel frame and checks the reported hit", () => {
    const pressed = vi.fn();
    const { preview, say, write } = open(pressed, true, undefined, true);
    expect(spawn.mock.calls[0]?.[1]).toEqual(["--protocol=3", "--reduced-motion"]);
    preview.update(
      "scene-v1 560 360\nfill 0 0 560 360 #010203\nhit 450 318 78 31 5\nwheel 0 5\n",
      71,
    );
    expect(write).not.toHaveBeenCalled();
    say("ready 3");
    say("pressed 1 5");
    expect(pressed).not.toHaveBeenCalled();
    say("presented 1");
    say("pressed 1 5");
    expect(pressed).toHaveBeenCalledExactlyOnceWith({ revision: 71, token: 5 });
    preview.close();
  });
  it("passes signed screen coordinates after protocol 2 and its optional motion preference", () => {
    const bounds = { x: -1243, y: -14, width: 700, height: 450 };
    open(vi.fn(), true, bounds).preview.close();
    open(vi.fn(), false, bounds).preview.close();
    open(undefined, true, bounds).preview.close();
    expect(spawn.mock.calls.map((call) => call[1])).toEqual([
      ["--protocol=2", "--reduced-motion", "--bounds=-1243,-14,700,450"],
      ["--protocol=2", "--bounds=-1243,-14,700,450"],
      ["--protocol=1"],
    ]);
  });

  it("refuses invalid physical bounds before launching a host", () => {
    const bounds = { x: 0, y: 0, width: 700, height: 450 };
    for (const bad of [
      { x: -1000001 },
      { y: 10.25 },
      { width: 699 },
      { height: 451 },
      { width: 1134, height: 729 },
    ]) {
      expect(() => previewFeed("host", vi.fn(), vi.fn(), false, { ...bounds, ...bad })).toThrow(
        RangeError,
      );
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it("requests an immediate arrival when system animations are reduced", () => {
    const { preview } = open(vi.fn(), true);
    expect(spawn).toHaveBeenCalledWith(
      "host",
      ["--protocol=2", "--reduced-motion"],
      expect.anything(),
    );
    preview.close();
  });

  it("sends the newest complete UTF-8 scene once per acknowledgement and resumes only after drain", () => {
    const { preview, say, child, write, ended } = open();
    preview.update(newer);
    preview.update(frame);
    expect(write).not.toHaveBeenCalled();
    write.mockReturnValueOnce(false);
    say("ready 1");
    expect(write).toHaveBeenCalledWith(`frame 1 ${Buffer.byteLength(frame)}\n${frame}`);
    preview.update(`${frame}obsolete`);
    preview.update(newer);
    say("facts frames=11 late=0");
    say("presented 1");
    expect(write).toHaveBeenCalledTimes(1);
    child.stdin.emit("drain");
    expect(write).toHaveBeenLastCalledWith(`frame 2 ${Buffer.byteLength(newer)}\n${newer}`);
    preview.update(frame);
    preview.update(newer);
    say("presented 2");
    vi.advanceTimersByTime(8000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(child.kill).not.toHaveBeenCalled();
    say("closed 2");
    expect(child.stdin.writableEnded).toBe(true);
    child.emit("close", 0);
    expect(ended).toHaveBeenCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("relays presses for the latest acknowledged revision even when two rows look identical", () => {
    const pressed = vi.fn();
    const { preview, say, child, write } = open(pressed);
    const picture = `${frame}hit 8 60 544 90 64\n`;
    expect(spawn).toHaveBeenCalledWith("host", ["--protocol=2"], expect.anything());
    say("ready 2");
    write.mockReturnValueOnce(false);
    preview.update(picture, 3);
    say("pressed 1 64");
    say("presented 1");
    preview.update(picture, 4);
    preview.update(picture, 5);
    preview.update(picture, 4);
    say("pressed 1 64");
    child.stdin.emit("drain");
    say("pressed 1 64");
    say("pressed 2 64");
    say("presented 2");
    preview.update(picture, 5);
    expect(write).toHaveBeenCalledTimes(2);
    say("pressed 1 64");
    expect(pressed).not.toHaveBeenCalled();
    say("pressed 2 64");
    preview.close();
    say("pressed 2 64");
    expect(pressed).toHaveBeenCalledExactlyOnceWith({ revision: 5, token: 64 });
    child.emit("close", 0);
  });

  it.each([
    "ready 1",
    "pressed 01 1",
    "pressed 1 01",
    "pressed 1 65",
    "pressed 1 2",
    "pressed 2 1",
    "pressed 1 1 once",
  ])("fails closed on an incompatible or unoffered reply (%s)", (reply) => {
    const pressed = vi.fn();
    const { preview, say, child, ended } = open(pressed);
    preview.update(`${frame}hit 8 60 544 90 1\n`, 6);
    if (!reply.startsWith("ready")) {
      say("ready 2");
      say("presented 1");
    }
    say(reply);
    expect(child.stdin.writableEnded).toBe(true);
    say("pressed 1 1");
    child.emit("close", 0);
    expect(ended).toHaveBeenCalledExactlyOnceWith(true);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("does not assign a press to a legacy frame or reuse a revision for different content", () => {
    const pressed = vi.fn();
    const { preview, say, child, ended } = open(pressed);
    say("ready 2");
    preview.update(frame);
    say("presented 1");
    say("pressed 1 1");
    expect(pressed).not.toHaveBeenCalled();
    expect(child.stdin.writableEnded).toBe(false);
    preview.update(frame, 1);
    preview.update(newer, 1);
    expect(child.stdin.writableEnded).toBe(true);
    child.emit("close", 0);
    expect(ended).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(["greeting", "presentation", "drain"])(
    "ends a stalled %s and reaps an unresponsive process",
    (phase) => {
      const { preview, say, child, ended, write } = open();
      if (phase !== "greeting") {
        say("ready 1");
        if (phase === "drain") write.mockReturnValueOnce(false);
        preview.update(frame);
        if (phase === "drain") say("presented 1");
      }
      vi.advanceTimersByTime(6000);
      expect(child.stdin.writableEnded).toBe(true);
      vi.advanceTimersByTime(1000);
      expect(child.kill).toHaveBeenCalledOnce();
      child.emit("close", null);
      expect(ended).toHaveBeenCalledWith(true);
    },
  );

  it.each(["error", "stdin", "stdout", "unexpected exit", "wrong generation", "invalid"])(
    "closes once on %s and ignores stale updates",
    (fault) => {
      const { preview, say, child, ended, write } = open();
      say("ready 1");
      preview.update(frame);
      if (fault === "error") child.emit("error", new Error("start failed"));
      if (fault === "stdin" || fault === "stdout")
        child[fault].emit("error", new Error("broken pipe"));
      if (fault === "wrong generation") say("presented 2");
      if (fault === "invalid") preview.update(frame + "x".repeat(262144));
      if (fault !== "unexpected exit") expect(child.stdin.writableEnded).toBe(true);
      child.emit("close", 0);
      preview.update(newer);
      preview.close();
      vi.advanceTimersByTime(8000);
      expect(write).toHaveBeenCalledOnce();
      expect(ended).toHaveBeenCalledExactlyOnceWith(true);
      expect(child.kill).not.toHaveBeenCalled();
    },
  );

  it("cancels queued work and the kill timer on an orderly close", () => {
    const { preview, say, child, ended, write } = open();
    preview.update(frame);
    preview.close();
    say("ready 1");
    child.emit("close", 0);
    vi.advanceTimersByTime(8000);
    expect(write).not.toHaveBeenCalled();
    expect(ended).toHaveBeenCalledExactlyOnceWith(false);
    expect(child.kill).not.toHaveBeenCalled();
  });
});
