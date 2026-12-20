import { afterEach, describe, expect, it, vi } from "vitest";
import {
  encodedCommand,
  foregroundFeed,
  foregroundOf,
  handleOf,
  holdsForeground,
  notificationStates,
  parseProbeLine,
  parseWindowLine,
  perMonitorDpiAwareV2,
  powershellArguments,
  probeScript,
  windowsForegroundProbe,
} from "./foreground.ts";

describe("foregroundOf", () => {
  it("hides only for busy, Direct3D fullscreen and presentation", () => {
    expect(foregroundOf(notificationStates.busy)).toBe("busy");
    expect(foregroundOf(notificationStates.d3dFullScreen)).toBe("busy");
    expect(foregroundOf(notificationStates.presentationMode)).toBe("busy");
    expect(foregroundOf(notificationStates.acceptsNotifications)).toBe("free");
    expect(foregroundOf(notificationStates.quietTime)).toBe("free");
    expect(foregroundOf(0)).toBe("free");
  });
});

describe("the probe script", () => {
  it("prints notification changes and a foreground sample every five seconds", () => {
    const script = probeScript(5);
    expect(script).toContain("SHQueryUserNotificationState");
    expect(script).toContain("Start-Sleep -Seconds 5");
    expect(script).toContain("-ne $last");
    expect(script).toContain("\n  [Console]::Out.WriteLine($window)");
    expect(script).not.toContain("$lastWindow");
    const encoded = encodedCommand(script);
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe(script);
    expect(powershellArguments(script)).toEqual([
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      encoded,
    ]);
  });

  it("parses state lines and ignores noise", () => {
    expect(parseProbeLine(" 3\r")).toBe(3);
    expect(parseProbeLine("Add-Type warning")).toBeUndefined();
  });
});

describe("windowsForegroundProbe", () => {
  afterEach(() => vi.useRealTimers());

  it("forgets a dead probe's busy state and window until a replacement answers", () => {
    vi.useFakeTimers();
    const lines: ((line: string) => void)[] = [];
    const ends: ((reason: string) => void)[] = [];
    const log = vi.fn();
    const feed = foregroundFeed(
      () => ({
        onLine: (read) => lines.push(read),
        onClosed: (lost) => ends.push(lost),
        kill: vi.fn(),
      }),
      5,
      log,
    );
    const states: string[] = [];
    const handles: (string | undefined)[] = [];
    feed.probe.start((state) => states.push(state));
    feed.onChange(() => handles.push(feed.window()));
    lines[0]?.("3");
    lines[0]?.("window 777 0 0 1920 1080");
    ends[0]?.("access denied");
    ends[0]?.("closed");
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("access denied"));
    expect([feed.window(), feed.bounds(), feed.notificationState()]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(states).toEqual(["busy", "free"]);
    expect(handles.at(-1)).toBeUndefined();
    feed.noteForeground("4242");
    vi.runOnlyPendingTimers();
    lines[0]?.("window 5");
    expect(feed.window()).toBe("4242");
    lines[1]?.("window 777 0 0 1920 1080");
    expect(handles.at(-1)).toBe("777");
    ends[1]?.("lost");
    feed.stop();
    vi.runAllTimers();
    expect(lines).toHaveLength(2);
  });

  it("limits retries when starting the probe is blocked", () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const spawn = vi.fn(() => {
      throw new Error("blocked");
    });
    const feed = foregroundFeed(spawn, 5, log);
    vi.runAllTimers();
    expect(spawn).toHaveBeenCalledTimes(6);
    expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/retired.*blocked/));
    feed.stop();
  });

  it("spawns one process, reports transitions once, and kills it on stop", () => {
    let listener: ((line: string) => void) | undefined;
    let killed = 0;
    const spawned: string[] = [];
    const probe = windowsForegroundProbe((command, args) => {
      spawned.push(`${command} ${args[0]}`);
      return {
        onClosed: vi.fn(),
        onLine: (next) => {
          listener = next;
        },
        kill: () => {
          killed += 1;
        },
      };
    });
    const states: string[] = [];
    const stop = probe.start((state) => states.push(state));
    listener?.("5");
    listener?.("3");
    listener?.("2");
    listener?.("garbage");
    listener?.("5");
    stop();
    expect(spawned).toEqual(["powershell.exe -NoProfile"]);
    expect(states).toEqual(["free", "busy", "free"]);
    expect(killed).toBe(1);
  });
});

describe("the OS foreground window", () => {
  it("prints the foreground window's rectangle in physical pixels, per-monitor DPI aware", () => {
    const script = probeScript(5);
    expect(script).toContain("SetThreadDpiAwarenessContext");
    expect(script).toContain(`[IntPtr]::new(${perMonitorDpiAwareV2})`);
    expect(perMonitorDpiAwareV2).toBe(-4);
    expect(script).toContain("GetWindowRect($foreground, [ref]$bounds)");
    expect(script.indexOf("SetThreadDpiAwarenessContext($perMonitorAware)")).toBeLessThan(
      script.indexOf("GetWindowRect($foreground"),
    );
  });

  it("reads the rectangle beside the handle as left, top, right and bottom", () => {
    expect(parseWindowLine("window 1311054 -13 -13 3853 2077\r")).toEqual({
      handle: "1311054",
      bounds: { x: -13, y: -13, width: 3866, height: 2090 },
    });
    expect(parseWindowLine("window 77 -3840 0 0 2160")?.bounds).toEqual({
      x: -3840,
      y: 0,
      width: 3840,
      height: 2160,
    });
    for (const noRect of ["window 77 0 0 1920", "window 77 0 0 0 1080", "window 77 a b c d"]) {
      expect(parseWindowLine(noRect), noRect).toEqual({ handle: "77", bounds: undefined });
    }
    expect(parseWindowLine("window x 0 0 1920 1080")).toBeUndefined();
  });

  it("keeps the foreground's rectangle with its handle, and forgets it when the console takes focus", () => {
    let listener: ((line: string) => void) | undefined;
    const feed = foregroundFeed(() => ({
      onClosed: vi.fn(),
      onLine: (next) => {
        listener = next;
      },
      kill: () => undefined,
    }));
    expect(feed.bounds()).toBeUndefined();
    listener?.("window 777 0 0 1920 1080");
    expect(feed.bounds()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    listener?.("5");
    expect(feed.bounds()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    listener?.("window 777");
    expect(feed.bounds()).toBeUndefined();
    listener?.("window 777 1920 0 3840 1080");
    feed.noteForeground("4242");
    expect([feed.window(), feed.bounds()]).toEqual(["4242", undefined]);
    feed.stop();
  });

  it("feeds one process to every listener and remembers the foreground window", () => {
    let listener: ((line: string) => void) | undefined;
    let spawned = 0;
    let killed = 0;
    const feed = foregroundFeed(() => {
      spawned += 1;
      return {
        onClosed: vi.fn(),
        onLine: (next) => {
          listener = next;
        },
        kill: () => {
          killed += 1;
        },
      };
    });
    expect(feed.window()).toBeUndefined();
    listener?.("5");
    listener?.("window 777");
    const late: string[] = [];
    const stopLate = feed.probe.start((state) => late.push(state));
    listener?.("3");
    stopLate();
    listener?.("5");
    expect(late).toEqual(["free", "busy"]);
    expect(feed.window()).toBe("777");
    feed.stop();
    expect([spawned, killed]).toEqual([1, 1]);
  });

  it("keeps the raw notification state and tells a watcher about both kinds of change", () => {
    let listener: ((line: string) => void) | undefined;
    const feed = foregroundFeed(() => ({
      onClosed: vi.fn(),
      onLine: (next) => {
        listener = next;
      },
      kill: () => undefined,
    }));
    let heard = 0;
    const stop = feed.onChange(() => {
      heard += 1;
    });
    expect(feed.notificationState()).toBeUndefined();
    listener?.("4");
    listener?.("window 777");
    listener?.("window 777");
    expect(feed.notificationState()).toBe(4);
    stop();
    listener?.("2");
    expect([feed.notificationState(), heard]).toEqual([2, 2]);
    feed.stop();
  });

  it("takes a focus event as the foreground at once, until the next probe line says otherwise", () => {
    let listener: ((line: string) => void) | undefined;
    const feed = foregroundFeed(() => ({
      onClosed: vi.fn(),
      onLine: (next) => {
        listener = next;
      },
      kill: () => undefined,
    }));
    listener?.("window 777");
    const seen: (string | undefined)[] = [];
    feed.onChange(() => seen.push(feed.window()));
    feed.noteForeground("4242");
    expect(feed.window()).toBe("4242");
    listener?.("window 777");
    expect(seen).toEqual(["777"]);
    expect(feed.window()).toBe("777");
    feed.stop();
  });

  it("calls a covered console unfocused, and a shown one in front focused", () => {
    const console = { handle: "4242", visible: true, minimized: false };
    expect(holdsForeground("777", [console])).toBe(false);
    expect(holdsForeground("4242", [console])).toBe(true);
    expect(holdsForeground("4242", [{ ...console, minimized: true }])).toBe(false);
    expect(holdsForeground(undefined, [console])).toBeUndefined();
  });

  it("reads a native window handle the way GetForegroundWindow prints it", () => {
    const wide = Buffer.alloc(8);
    wide.writeBigUInt64LE(1311054n);
    expect(handleOf(wide)).toBe("1311054");
    const narrow = Buffer.alloc(4);
    narrow.writeUInt32LE(4242);
    expect(handleOf(narrow)).toBe("4242");
  });
});
